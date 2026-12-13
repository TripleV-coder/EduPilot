import { describe, it, expect } from "vitest";
import { computePayslip, defaultPayrollRates, itsFor, journalTotals, payrollJournalLines, payrollRatesSchema, payslipProblem, storedPayslipSchema } from "@/lib/payroll/benin";

/**
 * Paie béninoise : chaque attendu est calculé à la main (voir les commentaires).
 * Valeurs par défaut d'une école privée : CNSS 3,6 % / 6,4 % + 9 % + 1 %,
 * VPS 2 %, ITS par tranches, ORTB 1 000 F en mars et 3 000 F en juin.
 */
const PRIVATE = defaultPayrollRates("PRIVATE");

describe("ITS tranche par tranche", () => {
    it("barème mensuel 0 / 10 / 15 / 19 / 30 %", () => {
        expect(itsFor(60_000, PRIVATE.itsBrackets)).toBe(0);
        // 90 000 × 10 % = 9 000
        expect(itsFor(150_000, PRIVATE.itsBrackets)).toBe(9_000);
        // 9 000 + 100 000 × 15 % + 100 000 × 19 % = 43 000
        expect(itsFor(350_000, PRIVATE.itsBrackets)).toBe(43_000);
        // 9 000 + 15 000 + 47 500 + 100 000 × 30 % = 101 500
        expect(itsFor(600_000, PRIVATE.itsBrackets)).toBe(101_500);
    });
});

describe("bulletin complet", () => {
    const slip = computePayslip(
        { baseSalary: 300_000, allowances: [{ label: "Transport", amount: 50_000 }], deductions: [{ label: "Avance", amount: 10_000 }], period: "2026-06" },
        PRIVATE,
    );

    it("retenues salariales, net et charges patronales", () => {
        expect(slip.gross).toBe(350_000);
        expect(slip.cnssEmployee).toBe(12_600); // 3,6 %
        expect(slip.itsBase).toBe(350_000);
        expect(slip.its).toBe(43_000);
        expect(slip.ortb).toBe(3_000); // juin
        expect(slip.net).toBe(281_400); // 350 000 − 12 600 − 43 000 − 3 000 − 10 000
        expect(slip.employer).toEqual({ pension: 22_400, familyAllowance: 31_500, occupationalRisk: 3_500, vps: 7_000, total: 64_400 });
        expect(slip.employerCost).toBe(414_400);
    });

    it("le détail stocké se relit par le schéma complet ; un détail tronqué est refusé", () => {
        expect(storedPayslipSchema.safeParse(slip).success).toBe(true);
        const { employer, ...rest } = slip;
        expect(storedPayslipSchema.safeParse({ ...rest, employer: { vps: employer.vps } }).success).toBe(false);
    });

    it("écriture comptable équilibrée", () => {
        const lines = payrollJournalLines(slip, "Salaire 2026-06");
        const debit = lines.filter((l) => l.side === "DEBIT").reduce((a, l) => a + l.amount, 0);
        const credit = lines.filter((l) => l.side === "CREDIT").reduce((a, l) => a + l.amount, 0);
        expect(debit).toBe(414_400);
        expect(credit).toBe(debit);
        expect(lines.find((l) => l.account === "social")?.amount).toBe(70_000); // 12 600 + 57 400
        expect(lines.find((l) => l.account === "taxes")?.amount).toBe(53_000); // 43 000 + 3 000 + 7 000
    });
});

describe("ORTB, base ITS, plafond, VPS", () => {
    it("ORTB de juin non due sous 60 000 F de base ; celle de mars toujours due", () => {
        const june = computePayslip({ baseSalary: 55_500, allowances: [], deductions: [], period: "2026-06" }, PRIVATE);
        expect(june.itsBase).toBe(55_000); // arrondi au millier inférieur
        expect(june.its).toBe(0);
        expect(june.ortb).toBe(0);
        const march = computePayslip({ baseSalary: 55_500, allowances: [], deductions: [], period: "2026-03" }, PRIVATE);
        expect(march.ortb).toBe(1_000);
        const april = computePayslip({ baseSalary: 300_000, allowances: [], deductions: [], period: "2026-04" }, PRIVATE);
        expect(april.ortb).toBe(0);
    });

    it("réglage « déduire la CNSS salariale » de la base ITS", () => {
        const gross = { baseSalary: 200_000, allowances: [], deductions: [], period: "2026-04" };
        // base brute 200 000 : 9 000 + 50 000 × 15 % = 16 500
        expect(computePayslip(gross, PRIVATE).its).toBe(16_500);
        // 200 000 − 7 200 = 192 800 → 192 000 : 9 000 + 42 000 × 15 % = 15 300
        const deducted = computePayslip(gross, { ...PRIVATE, itsBaseDeductsCnss: true });
        expect(deducted.itsBase).toBe(192_000);
        expect(deducted.its).toBe(15_300);
    });

    it("plafond CNSS appliqué aux deux parts, pas à l'ITS", () => {
        const slip = computePayslip({ baseSalary: 350_000, allowances: [], deductions: [], period: "2026-04" }, { ...PRIVATE, cnssMonthlyCeiling: 100_000 });
        expect(slip.cnssBase).toBe(100_000);
        expect(slip.cnssEmployee).toBe(3_600);
        expect(slip.employer.pension).toBe(6_400);
        expect(slip.itsBase).toBe(350_000);
    });

    it("VPS à 2 % pour une école privée, 4 % sinon", () => {
        expect(defaultPayrollRates("PRIVATE").vpsRate).toBe(2);
        expect(defaultPayrollRates("PUBLIC").vpsRate).toBe(4);
    });

    it("retenues au-delà du disponible : net négatif signalé (jamais ramené à 0 en silence)", () => {
        const slip = computePayslip({ baseSalary: 50_000, allowances: [], deductions: [{ label: "Avance", amount: 80_000 }], period: "2026-04" }, PRIVATE);
        expect(slip.available).toBe(48_200); // 50 000 − 1 800 (CNSS), ITS nul
        expect(slip.net).toBe(-31_800);
        expect(payslipProblem(slip)).toMatch(/dépassent le salaire disponible/);
    });

    it("une fiche correcte n'a pas de problème et son écriture est équilibrée", () => {
        const slip = computePayslip({ baseSalary: 50_000, allowances: [], deductions: [{ label: "Avance", amount: 48_200 }], period: "2026-04" }, PRIVATE);
        expect(slip.net).toBe(0);
        expect(payslipProblem(slip)).toBeNull();
        const totals = journalTotals(payrollJournalLines(slip, "x"));
        expect(totals.debit).toBe(totals.credit);
    });
});

describe("validation des taux", () => {
    it("accepte les valeurs par défaut", () => {
        expect(payrollRatesSchema.safeParse(PRIVATE).success).toBe(true);
    });

    it("refuse des tranches non croissantes ou une dernière tranche plafonnée", () => {
        const bad1 = { ...PRIVATE, itsBrackets: [{ upTo: 100_000, rate: 0 }, { upTo: 50_000, rate: 10 }, { upTo: null, rate: 30 }] };
        const bad2 = { ...PRIVATE, itsBrackets: [{ upTo: 100_000, rate: 0 }, { upTo: 200_000, rate: 10 }] };
        expect(payrollRatesSchema.safeParse(bad1).success).toBe(false);
        expect(payrollRatesSchema.safeParse(bad2).success).toBe(false);
    });

    it("refuse un taux au-delà de 100 %", () => {
        expect(payrollRatesSchema.safeParse({ ...PRIVATE, vpsRate: 120 }).success).toBe(false);
    });
});
