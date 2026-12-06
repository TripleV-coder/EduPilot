import { describe, expect, it } from "vitest";
import { CANONICAL_PLANS, subscriptionBlocksWrites, trialEndsAtFrom, TRIAL_DAYS } from "@/lib/billing/canonical-plans";

describe("grille publique", () => {
    it("publie trois plans, Fiabilité mis en avant, Groupe sur devis", () => {
        expect(CANONICAL_PLANS.map((p) => p.code)).toEqual(["ESSENTIEL", "FIABILITE", "GROUPE"]);
        expect(CANONICAL_PLANS.find((p) => p.code === "FIABILITE")?.isFeatured).toBe(true);
        expect(CANONICAL_PLANS.find((p) => p.code === "ESSENTIEL")?.priceYearly).toBe(250_000);
        expect(CANONICAL_PLANS.find((p) => p.code === "FIABILITE")?.priceYearly).toBe(400_000);
        expect(CANONICAL_PLANS.find((p) => p.code === "GROUPE")?.priceOnRequest).toBe(true);
    });

    it("l'essai dure 30 jours et bloque les écritures après expiration", () => {
        const start = new Date("2026-11-01T00:00:00.000Z");
        const end = trialEndsAtFrom(start);
        expect(end.getTime() - start.getTime()).toBe(TRIAL_DAYS * 24 * 60 * 60 * 1000);
        expect(subscriptionBlocksWrites("ACTIVE", end, new Date("2027-01-01"))).toBe(false);
        expect(subscriptionBlocksWrites("TRIAL", end, new Date("2026-11-15"))).toBe(false);
        expect(subscriptionBlocksWrites("TRIAL", end, new Date("2026-12-15"))).toBe(true);
        expect(subscriptionBlocksWrites("CANCELED", null)).toBe(true);
        expect(subscriptionBlocksWrites("TRIAL", null)).toBe(false);
    });
});
