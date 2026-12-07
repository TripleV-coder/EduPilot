import { describe, it, expect } from "vitest";
import { applySubscriptionAction, trialDaysLeft } from "@/lib/billing/subscription-actions";

const now = new Date("2026-12-09T10:00:00Z");
const trial = { subscriptionStatus: "TRIAL", trialEndsAt: new Date("2026-12-20T00:00:00Z"), subscriptionPeriodEndsAt: null };

describe("abonnement d'une école (0a)", () => {
    it("active une école avec son offre et sa fin de période", () => {
        const r = applySubscriptionAction(trial, { action: "activate", planId: "p1", periodEndsAt: "2027-12-09T00:00:00.000Z", reason: "Virement reçu" }, now);
        expect(r).toEqual({ ok: true, update: { subscriptionStatus: "ACTIVE", planId: "p1", subscriptionPeriodEndsAt: new Date("2027-12-09T00:00:00.000Z") } });
    });

    it("refuse une fin de période passée", () => {
        const r = applySubscriptionAction(trial, { action: "activate", planId: "p1", periodEndsAt: "2026-01-01T00:00:00.000Z", reason: "Virement reçu" }, now);
        expect(r.ok).toBe(false);
    });

    it("prolonge l'essai seulement vers une date plus tardive, jamais pour une école abonnée", () => {
        expect(applySubscriptionAction(trial, { action: "extend_trial", trialEndsAt: "2027-01-10T00:00:00.000Z", reason: "Rentrée décalée" }, now).ok).toBe(true);
        expect(applySubscriptionAction(trial, { action: "extend_trial", trialEndsAt: "2026-12-15T00:00:00.000Z", reason: "x".repeat(3) }, now).ok).toBe(false);
        expect(applySubscriptionAction({ ...trial, subscriptionStatus: "ACTIVE" }, { action: "extend_trial", trialEndsAt: "2027-01-10T00:00:00.000Z", reason: "abc" }, now).ok).toBe(false);
    });

    it("suspend puis réactive vers l'état qui court encore", () => {
        expect(applySubscriptionAction(trial, { action: "suspend", reason: "Demande de l'école" }, now)).toEqual({ ok: true, update: { subscriptionStatus: "CANCELED" } });
        const suspended = { ...trial, subscriptionStatus: "CANCELED" };
        expect(applySubscriptionAction(suspended, { action: "reactivate", reason: "Reprise" }, now)).toEqual({ ok: true, update: { subscriptionStatus: "TRIAL" } });
        const paid = { ...suspended, subscriptionPeriodEndsAt: new Date("2027-06-01T00:00:00Z") };
        expect(applySubscriptionAction(paid, { action: "reactivate", reason: "Reprise" }, now)).toEqual({ ok: true, update: { subscriptionStatus: "ACTIVE" } });
        const expired = { ...suspended, trialEndsAt: new Date("2026-11-01T00:00:00Z") };
        expect(applySubscriptionAction(expired, { action: "reactivate", reason: "Reprise" }, now).ok).toBe(false);
    });

    it("jours restants d'essai pour le bandeau de la direction", () => {
        expect(trialDaysLeft("TRIAL", new Date("2026-12-14T10:00:00Z"), now)).toBe(5);
        expect(trialDaysLeft("ACTIVE", new Date("2026-12-14T10:00:00Z"), now)).toBeNull();
        expect(trialDaysLeft("TRIAL", new Date("2026-12-01T10:00:00Z"), now)).toBe(0);
    });
});
