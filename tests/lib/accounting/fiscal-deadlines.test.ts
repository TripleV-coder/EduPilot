import { describe, it, expect } from "vitest";
import { nextOccurrence, ruleFromOption, upcomingDeadlines, fiscalDeadlineInputSchema } from "@/lib/accounting/fiscal-deadlines";

/** Échéances fiscales saisies par l'école : prochaine date, tri, lecture prudente. */
const d = (iso: string) => new Date(`${iso}T10:00:00Z`);
const day = (date: Date) => date.toISOString().slice(0, 10);

describe("nextOccurrence", () => {
    it("mensuelle : ce mois si le jour n'est pas passé, aujourd'hui compris", () => {
        expect(day(nextOccurrence({ day: 10, month: null }, d("2026-12-06")))).toBe("2026-12-10");
        expect(day(nextOccurrence({ day: 6, month: null }, d("2026-12-06")))).toBe("2026-12-06");
    });

    it("mensuelle : le mois suivant si le jour est passé, y compris en changeant d'année", () => {
        expect(day(nextOccurrence({ day: 5, month: null }, d("2026-12-06")))).toBe("2027-01-05");
    });

    it("annuelle : cette année ou l'an prochain", () => {
        expect(day(nextOccurrence({ day: 30, month: 4 }, d("2026-03-01")))).toBe("2026-04-30");
        expect(day(nextOccurrence({ day: 30, month: 4 }, d("2026-12-06")))).toBe("2027-04-30");
    });

    it("jour 31 ramené au dernier jour du mois (février, mois de 30 jours)", () => {
        expect(day(nextOccurrence({ day: 31, month: null }, d("2027-02-01")))).toBe("2027-02-28");
        expect(day(nextOccurrence({ day: 31, month: 2 }, d("2028-01-01")))).toBe("2028-02-29");
        expect(day(nextOccurrence({ day: 31, month: null }, d("2026-11-15")))).toBe("2026-11-30");
    });
});

describe("upcomingDeadlines", () => {
    it("trie de la plus proche à la plus lointaine avec le nombre de jours restants", () => {
        const list = upcomingDeadlines(
            [
                { id: "a", label: "Annuelle", day: 30, month: 4 },
                { id: "m", label: "Mensuelle", day: 10, month: null },
            ],
            d("2026-12-06"),
        );
        expect(list.map((x) => [x.id, x.dueDate, x.daysLeft])).toEqual([
            ["m", "2026-12-10", 4],
            ["a", "2027-04-30", 145],
        ]);
    });
});

describe("lecture et saisie", () => {
    it("ignore une option dont la métadonnée est invalide (jamais devinée)", () => {
        expect(ruleFromOption({ id: "x", label: "X", metadata: { day: 40, month: null } })).toBeNull();
        expect(ruleFromOption({ id: "x", label: "X", metadata: null })).toBeNull();
        expect(ruleFromOption({ id: "x", label: "X", metadata: { day: 15, month: 3 } })).toEqual({ id: "x", label: "X", day: 15, month: 3 });
    });

    it("refuse un jour ou un mois hors bornes et un libellé vide", () => {
        expect(fiscalDeadlineInputSchema.safeParse({ label: "ITS", day: 0, month: null }).success).toBe(false);
        expect(fiscalDeadlineInputSchema.safeParse({ label: "ITS", day: 10, month: 13 }).success).toBe(false);
        expect(fiscalDeadlineInputSchema.safeParse({ label: "  ", day: 10, month: null }).success).toBe(false);
        expect(fiscalDeadlineInputSchema.safeParse({ label: "ITS", day: 10, month: null }).success).toBe(true);
    });
});
