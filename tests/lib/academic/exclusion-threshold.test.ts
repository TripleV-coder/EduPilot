import { describe, it, expect } from "vitest";
import { DEFAULT_GRADING_SETTINGS, exclusionThresholdFor, gradingSettingsSchema, resolveGradingSettings } from "@/lib/academic/grading-rules";

/** Seuil d'exclusion proposée par cycle (arrêté 012/MESTFP), réglable par l'école. */
describe("seuil d'exclusion proposée", () => {
    it("défauts : 6,50 au collège, 7,50 au lycée, rien au primaire", () => {
        expect(exclusionThresholdFor(DEFAULT_GRADING_SETTINGS, "SECONDARY_COLLEGE")).toBe(6.5);
        expect(exclusionThresholdFor(DEFAULT_GRADING_SETTINGS, "SECONDARY_LYCEE")).toBe(7.5);
        expect(exclusionThresholdFor(DEFAULT_GRADING_SETTINGS, "PRIMARY")).toBeNull();
        expect(exclusionThresholdFor(DEFAULT_GRADING_SETTINGS, null)).toBeNull();
    });

    it("un réglage enregistré avant ce champ reçoit les défauts ; un réglage invalide aussi", () => {
        expect(resolveGradingSettings({}).exclusionThresholds).toEqual({ college: 6.5, lycee: 7.5 });
        expect(resolveGradingSettings({ exclusionThresholds: { college: 30, lycee: 7 } }).exclusionThresholds).toEqual({ college: 6.5, lycee: 7.5 });
        expect(resolveGradingSettings({ exclusionThresholds: { college: 5, lycee: null } }).exclusionThresholds).toEqual({ college: 5, lycee: null });
    });

    it("l'enregistrement refuse un seuil hors de 0 à 20", () => {
        const bad = { ...DEFAULT_GRADING_SETTINGS, exclusionThresholds: { college: -1, lycee: 7.5 } };
        expect(gradingSettingsSchema.safeParse(bad).success).toBe(false);
        expect(gradingSettingsSchema.safeParse(DEFAULT_GRADING_SETTINGS).success).toBe(true);
    });
});
