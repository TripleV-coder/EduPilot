import prisma from "@/lib/prisma";
import { trialDaysLeft } from "@/lib/billing/subscription-actions";
import { runWithDbContext } from "@/lib/db/db-context";
import { dbContextForSession } from "@/lib/db/session-db-context";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import type { Session } from "next-auth";

const DIRECTION = new Set(["SCHOOL_ADMIN", "DIRECTOR", "NETWORK_ADMIN"]);

/**
 * Bandeau de la direction, 7 jours avant la fin de l'essai gratuit et après
 * (0a). Rendu côté serveur (aucun écart d'hydratation). Le personnel n'est
 * bloqué qu'après la date ; les familles ne le sont jamais.
 */
export async function TrialEndingBanner({ session }: { session: Session | null }) {
    const role = session?.user?.role;
    if (!session?.user || !role || !DIRECTION.has(role)) return null;
    const schoolId = getActiveSchoolId(session);
    if (!schoolId) return null;
    let school: { subscriptionStatus: string | null; trialEndsAt: Date | null } | null = null;
    try {
        school = await runWithDbContext(dbContextForSession(session), () =>
            prisma.school.findUnique({ where: { id: schoolId }, select: { subscriptionStatus: true, trialEndsAt: true } }),
        );
    } catch {
        return null;
    }
    const days = trialDaysLeft(school?.subscriptionStatus, school?.trialEndsAt);
    if (days === null || days > 7) return null;
    const end = school?.trialEndsAt?.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Porto-Novo" });
    return (
        <div
            role="status"
            className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
            {days === 0
                ? `L'essai gratuit est terminé depuis le ${end} : le personnel ne peut plus enregistrer. Contactez EduPilot pour activer l'abonnement.`
                : `L'essai gratuit se termine le ${end} (dans ${days} jour${days > 1 ? "s" : ""}). Contactez EduPilot pour activer l'abonnement.`}
        </div>
    );
}
