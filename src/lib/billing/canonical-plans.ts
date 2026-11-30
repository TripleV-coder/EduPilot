/**
 * Grille tarifaire publique (BIZ-01, 2026-11-30).
 *
 * Repères marché Afrique de l'Ouest (FCFA / élève / an) : Novacole 200–600,
 * GestEcole 500, Elima 1 000–1 500, Discolaire 1 500–3 000, 1ECOLE 2 000.
 * EduPilot ne s'aligne pas sur 500 F : abonnement annuel par tranche
 * d'effectif, justifié par l'encaissement fiable (stratégie produit §4).
 *
 * Ordre de grandeur pour ~300–500 élèves : 250 000 à 400 000 F / an.
 */
import prisma from "@/lib/prisma";

export const TRIAL_DAYS = 30;

export type CanonicalPlanSeed = {
    code: string;
    name: string;
    description: string;
    maxStudents: number;
    maxTeachers: number;
    maxStorageGB: number;
    features: string[];
    priceMonthly: number;
    priceYearly: number;
    isFeatured: boolean;
    priceOnRequest: boolean;
};

export const CANONICAL_PLANS: readonly CanonicalPlanSeed[] = [
    {
        code: "ESSENTIEL",
        name: "Essentiel",
        description: "Écoles jusqu'à 200 élèves : notes, appel, scolarité et parents.",
        maxStudents: 200,
        maxTeachers: 40,
        maxStorageGB: 10,
        features: [
            "Notes, bulletins et moyennes béninoises",
            "Appel et suivi des absences",
            "Frais, encaissements et reçus vérifiables",
            "Paiement Mobile Money sur le compte de l'école",
            "Essai gratuit de 30 jours",
        ],
        priceMonthly: 25_000,
        priceYearly: 250_000,
        isFeatured: false,
        priceOnRequest: false,
    },
    {
        code: "FIABILITE",
        name: "Fiabilité",
        description: "Écoles jusqu'à 500 élèves : tout Essentiel, plus le cœur financier et hors ligne.",
        maxStudents: 500,
        maxTeachers: 100,
        maxStorageGB: 25,
        features: [
            "Tout Essentiel",
            "Paiement de plusieurs enfants en une fois",
            "Comptabilité automatique des encaissements",
            "Appel et notes hors ligne",
            "Support prioritaire pendant l'année scolaire",
        ],
        priceMonthly: 40_000,
        priceYearly: 400_000,
        isFeatured: true,
        priceOnRequest: false,
    },
    {
        code: "GROUPE",
        name: "Groupe",
        description: "Réseaux multi-sites et établissements de plus de 500 élèves.",
        maxStudents: 5_000,
        maxTeachers: 500,
        maxStorageGB: 100,
        features: [
            "Tout Fiabilité",
            "Vue réseau (chef d'organisation)",
            "Plusieurs établissements isolés",
            "Accompagnement à la reprise des données",
            "Tarif sur mesure selon l'effectif",
        ],
        priceMonthly: 0,
        priceYearly: 0,
        isFeatured: false,
        priceOnRequest: true,
    },
] as const;

/** Crée ou met à jour les trois plans publics (idempotent). */
export async function ensureCanonicalPlans(): Promise<number> {
    let touched = 0;
    for (const plan of CANONICAL_PLANS) {
        const existing = await prisma.subscriptionPlan.findUnique({ where: { code: plan.code } });
        if (existing) {
            await prisma.subscriptionPlan.update({
                where: { code: plan.code },
                data: {
                    name: plan.name,
                    description: plan.description,
                    maxStudents: plan.maxStudents,
                    maxTeachers: plan.maxTeachers,
                    maxStorageGB: plan.maxStorageGB,
                    features: [...plan.features],
                    priceMonthly: plan.priceMonthly,
                    priceYearly: plan.priceYearly,
                    isFeatured: plan.isFeatured,
                    priceOnRequest: plan.priceOnRequest,
                    isActive: true,
                },
            });
        } else {
            await prisma.subscriptionPlan.create({
                data: {
                    code: plan.code,
                    name: plan.name,
                    description: plan.description,
                    maxStudents: plan.maxStudents,
                    maxTeachers: plan.maxTeachers,
                    maxStorageGB: plan.maxStorageGB,
                    features: [...plan.features],
                    priceMonthly: plan.priceMonthly,
                    priceYearly: plan.priceYearly,
                    isFeatured: plan.isFeatured,
                    priceOnRequest: plan.priceOnRequest,
                    isActive: true,
                },
            });
        }
        touched += 1;
    }
    return touched;
}

export function trialEndsAtFrom(start: Date = new Date()): Date {
    return new Date(start.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}

/** Écritures interdites si l'essai est dépassé et le statut n'est pas ACTIVE. */
export function subscriptionBlocksWrites(status: string | null | undefined, trialEndsAt: Date | null | undefined, now = new Date()): boolean {
    if (status === "ACTIVE") return false;
    if (status === "CANCELED" || status === "PAST_DUE") return true;
    if (status === "TRIAL" || !status) {
        return Boolean(trialEndsAt && trialEndsAt.getTime() < now.getTime());
    }
    return false;
}
