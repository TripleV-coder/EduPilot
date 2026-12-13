import { z } from "zod";

/**
 * Cycle de vie de l'abonnement d'une école, piloté par la console root (0a).
 * Aucune règle de prix ni de relance ici (grille fixée, DECISIONS §6) : le
 * SUPER_ADMIN constate un paiement ou une décision et change l'état, motif à
 * l'appui ; chaque changement est journalisé.
 */
export const subscriptionActionSchema = z.discriminatedUnion("action", [
    z.object({
        action: z.literal("activate"),
        planId: z.string().min(1, "Choisissez l'offre."),
        periodEndsAt: z.string().datetime(),
        reason: z.string().trim().min(3).max(300),
    }),
    z.object({
        action: z.literal("extend_trial"),
        trialEndsAt: z.string().datetime(),
        reason: z.string().trim().min(3).max(300),
    }),
    z.object({ action: z.literal("suspend"), reason: z.string().trim().min(3).max(300) }),
    z.object({ action: z.literal("reactivate"), reason: z.string().trim().min(3).max(300) }),
]);

export type SubscriptionAction = z.infer<typeof subscriptionActionSchema>;

type CurrentState = { subscriptionStatus: string | null; trialEndsAt: Date | null; subscriptionPeriodEndsAt: Date | null };

export type SubscriptionUpdate = {
    subscriptionStatus: "TRIAL" | "ACTIVE" | "CANCELED";
    planId?: string;
    trialEndsAt?: Date;
    subscriptionPeriodEndsAt?: Date | null;
};

/** Nouvel état, ou un refus expliqué. `now` est injectable pour les tests. */
export function applySubscriptionAction(
    current: CurrentState,
    input: SubscriptionAction,
    now = new Date(),
): { ok: true; update: SubscriptionUpdate } | { ok: false; error: string } {
    switch (input.action) {
        case "activate": {
            const end = new Date(input.periodEndsAt);
            if (end.getTime() <= now.getTime()) return { ok: false, error: "La fin de période doit être dans le futur." };
            return { ok: true, update: { subscriptionStatus: "ACTIVE", planId: input.planId, subscriptionPeriodEndsAt: end } };
        }
        case "extend_trial": {
            if (current.subscriptionStatus === "ACTIVE") {
                return { ok: false, error: "L'école est déjà abonnée : il n'y a pas d'essai à prolonger." };
            }
            const end = new Date(input.trialEndsAt);
            if (end.getTime() <= now.getTime()) return { ok: false, error: "La nouvelle fin d'essai doit être dans le futur." };
            if (current.trialEndsAt && end.getTime() <= current.trialEndsAt.getTime()) {
                return { ok: false, error: "La nouvelle fin d'essai doit suivre la fin actuelle." };
            }
            return { ok: true, update: { subscriptionStatus: "TRIAL", trialEndsAt: end } };
        }
        case "suspend": {
            if (current.subscriptionStatus === "CANCELED") return { ok: false, error: "L'abonnement est déjà suspendu." };
            return { ok: true, update: { subscriptionStatus: "CANCELED" } };
        }
        case "reactivate": {
            if (current.subscriptionStatus !== "CANCELED" && current.subscriptionStatus !== "PAST_DUE") {
                return { ok: false, error: "Seul un abonnement suspendu se réactive." };
            }
            // Revient à l'état payé si une période court encore, sinon à l'essai (s'il court encore).
            if (current.subscriptionPeriodEndsAt && current.subscriptionPeriodEndsAt.getTime() > now.getTime()) {
                return { ok: true, update: { subscriptionStatus: "ACTIVE" } };
            }
            if (current.trialEndsAt && current.trialEndsAt.getTime() > now.getTime()) {
                return { ok: true, update: { subscriptionStatus: "TRIAL" } };
            }
            return { ok: false, error: "Aucune période en cours : activez l'abonnement ou prolongez l'essai." };
        }
    }
}

/** Jours restants avant la fin de l'essai (bandeau direction, 7 jours avant). */
export function trialDaysLeft(status: string | null | undefined, trialEndsAt: Date | null | undefined, now = new Date()): number | null {
    if (status !== "TRIAL" && status) return null;
    if (!trialEndsAt) return null;
    const ms = trialEndsAt.getTime() - now.getTime();
    if (ms < 0) return 0;
    return Math.ceil(ms / 86_400_000);
}
