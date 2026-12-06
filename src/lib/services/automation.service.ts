import prisma from "@/lib/prisma";
import { DEFAULT_SCHOOL_PARAMETERS } from "@/lib/schools/school-parameters";
import { getSchoolParameters } from "@/lib/schools/school-parameters-store";
import { syncAllStudentsForSchool } from "@/lib/services/analytics-sync";
import { createBulkNotifications } from "@/lib/services/notification.service";
import { runInstallmentReminders } from "@/lib/finance/reminders";
import { reconcileStalePayments, type ReconcileReport } from "@/lib/finance/online-payments";
import { verifyOnSchoolAccount } from "@/lib/payments/school-accounts";
import { requeueUnissuedInvoices } from "@/lib/finance/emecef/service";
import { logger } from "@/lib/utils/logger";
import { purgeExpiredRevokedSessions } from "@/lib/auth/session-revocation";
import { purgeOldErrors } from "@/lib/monitoring/error-journal";

export class AutomationService {
    /**
     * Run all daily maintenance tasks
     */
    async runDailyMaintenance() {
        logger.info("🚀 Starting daily maintenance tasks...");
        const results = {
            analyticsSync: { processed: 0, errors: 0 },
            absenteeismAlerts: 0,
            financeAlerts: 0,
            financeReminders: { swept: 0, notified: 0, UPCOMING: 0, DUE: 0, OVERDUE: 0, CRITICAL: 0 },
            onlinePayments: { examined: 0, confirmed: 0, cancelled: 0, stillPending: 0, alerted: 0, mismatched: 0, failed: 0, blocked: 0, rejected: 0 } as ReconcileReport,
        };

        try {
            // 0. Paiements en ligne sans réponse depuis 24 h : interrogation du
            // fournisseur, sinon « expiré, à rapprocher ». Isolé : un fournisseur
            // en panne ne bloque pas le reste de la maintenance.
            results.onlinePayments = await this.reconcileOnlinePayments();

            // 0b. Factures normalisées e-MECeF restées « à émettre » : relancées
            await requeueUnissuedInvoices().catch((error) =>
                logger.error("Relance des factures normalisées impossible", error as Error),
            );

            // 1. Sync Analytics
            results.analyticsSync = await this.syncAllSchoolsAnalytics();

            // 2. Check Absenteeism
            results.absenteeismAlerts = await this.checkAbsenteeismAlerts();

            // 3. Balayage des échéances + relances étagées aux parents.
            // `financeReminders` porte le détail par étape ; `financeAlerts`
            // conserve son ancienne sémantique (alertes de retard critique
            // > 30 j) pour ne pas casser les consommateurs existants.
            const finance = await this.runFinanceReminders();
            results.financeReminders = finance;
            results.financeAlerts = finance.CRITICAL;

            // 4. Sessions fermées dont le jeton a expiré : la liste ne grossit pas
            await purgeExpiredRevokedSessions().catch((error) =>
                logger.error("Purge des sessions fermées impossible", error as Error),
            );

            // 5. Journal des erreurs : 30 jours conservés
            await purgeOldErrors().catch((error) =>
                logger.error("Purge du journal des erreurs impossible", error as Error),
            );

            logger.info("✨ Daily maintenance complete!", results);
            return { success: true, ...results };
        } catch (error) {
            logger.error("❌ Error during daily maintenance:", error as Error);
            return { success: false, error: (error as Error).message };
        }
    }

    /** Réconciliation des paiements en ligne restés en attente plus de 24 h. */
    async reconcileOnlinePayments(): Promise<ReconcileReport> {
        try {
            // Compte de l'école du paiement (S7). Paiement historique sans compte
            // (ancienne configuration globale, retirée le 2026-11-08) : plus
            // interrogeable — il expire et passe « à rapprocher » à la main.
            return await reconcileStalePayments(async (_provider, transactionId, paymentAccountId) => {
                if (!paymentAccountId) throw new Error("paiement historique sans compte d'école : à rapprocher manuellement");
                return verifyOnSchoolAccount(paymentAccountId, transactionId);
            });
        } catch (error) {
            logger.error("Réconciliation des paiements en ligne en échec", error as Error);
            return { examined: 0, confirmed: 0, cancelled: 0, stillPending: 0, alerted: 0, mismatched: 0, failed: 0, blocked: 0, rejected: 0 };
        }
    }

    /**
     * Sync all students analytics for all schools for the current year
     */
    async syncAllSchoolsAnalytics() {
        const schools = await prisma.school.findMany({
            where: { isActive: true },
            select: { id: true, name: true }
        });

        let totalProcessed = 0;
        let totalErrors = 0;

        for (const school of schools) {
            const currentYear = await prisma.academicYear.findFirst({
                where: { schoolId: school.id, isCurrent: true },
                select: { id: true }
            });

            if (!currentYear) continue;

            try {
                const result = await syncAllStudentsForSchool(school.id, currentYear.id);
                totalProcessed += result.processed;
                totalErrors += result.errors;
            } catch (err) {
                totalErrors++;
                logger.error(`Error syncing school ${school.name}:`, err as Error);
            }
        }

        return { processed: totalProcessed, errors: totalErrors };
    }

    /**
     * Detect classes with high absenteeism in the last 7 days
     *
     * Audit N8 : un groupBy par classe puis une lecture des administrateurs par
     * classe en alerte. Désormais : une requête pour les classes, une pour les
     * présences de toutes les classes, une pour les administrateurs concernés.
     */
    async checkAbsenteeismAlerts() {
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

        const classes = await prisma.class.findMany({
            where: { deletedAt: null, enrollments: { some: { status: "ACTIVE" } } },
            select: { id: true, name: true, schoolId: true },
        });
        if (classes.length === 0) return 0;

        const counts = await prisma.attendance.groupBy({
            by: ["classId", "status"],
            where: {
                classId: { in: classes.map((cls) => cls.id) },
                date: { gte: sevenDaysAgo },
            },
            _count: { _all: true },
        });

        const perClass = new Map<string, { total: number; absent: number }>();
        for (const row of counts) {
            if (!row.classId) continue;
            const tally = perClass.get(row.classId) ?? { total: 0, absent: 0 };
            tally.total += row._count._all;
            if (row.status === "ABSENT") tally.absent += row._count._all;
            perClass.set(row.classId, tally);
        }

        // Seuil d'alerte réglé par chaque école (paramètres « Suivi des élèves »)
        const alertThreshold = new Map<string, number>();
        for (const schoolId of new Set(classes.map((cls) => cls.schoolId))) {
            alertThreshold.set(schoolId, (await getSchoolParameters(schoolId)).followUp.classAbsenceAlert);
        }
        const flagged = classes.flatMap((cls) => {
            const tally = perClass.get(cls.id);
            if (!tally || tally.total === 0) return [];
            const rate = (tally.absent / tally.total) * 100;
            return rate > (alertThreshold.get(cls.schoolId) ?? DEFAULT_SCHOOL_PARAMETERS.followUp.classAbsenceAlert) ? [{ cls, rate }] : [];
        });
        if (flagged.length === 0) return 0;

        // Notify Director and School Admin
        const admins = await prisma.user.findMany({
            where: {
                schoolId: { in: [...new Set(flagged.map(({ cls }) => cls.schoolId))] },
                role: { in: ["DIRECTOR", "SCHOOL_ADMIN"] },
                isActive: true,
            },
            select: { id: true, schoolId: true },
        });

        let alertsSent = 0;
        for (const { cls, rate } of flagged) {
            const userIds = admins.filter((admin) => admin.schoolId === cls.schoolId).map((admin) => admin.id);
            if (userIds.length === 0) continue;

            await createBulkNotifications({
                userIds,
                type: "WARNING",
                title: "Alerte Absentéisme",
                message: `La classe ${cls.name} présente un taux d'absence élevé de ${rate.toFixed(1)}% sur les 7 derniers jours.`,
                link: `/dashboard/analytics?classId=${cls.id}`
            });
            alertsSent++;
        }

        return alertsSent;
    }

    /**
     * Balaie les échéances échues (PENDING → OVERDUE) et envoie les relances
     * étagées aux parents (à venir / aujourd'hui / en retard / critique).
     * Voir `src/lib/finance/reminders.ts` pour la logique et l'idempotence.
     */
    async runFinanceReminders() {
        return runInstallmentReminders();
    }
}

export const automationService = new AutomationService();
