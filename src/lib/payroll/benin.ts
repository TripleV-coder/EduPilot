import { z } from "zod";

/**
 * Paie béninoise (décisions du 2026-12-03 et du 2026-12-06).
 *
 * Calcul pur, sans base de données : utilisé par le serveur (fiche enregistrée)
 * et par l'écran (aperçu). Tous les taux sont réglés par l'établissement ; les
 * valeurs par défaut sont les valeurs béninoises relevées le 2026-12-06 et
 * restent À CONFIRMER par un comptable (docs/conformite/TEXTES_BENIN_2026-12-06.md §2).
 *
 * Montants en francs CFA entiers. Pourcentages exprimés en % (3.6 = 3,6 %).
 */

const rate = z.number().min(0).max(100);
const fcfa = z.number().int().min(0);

export const payrollRatesSchema = z
    .object({
        /** CNSS — part salariale (pension), retenue sur le salaire. */
        cnssEmployeeRate: rate,
        /** CNSS — part patronale pension. */
        cnssEmployerPensionRate: rate,
        /** CNSS — prestations familiales (employeur). */
        familyAllowanceRate: rate,
        /** CNSS — risques professionnels (employeur, 1 à 4 % selon l'activité). */
        occupationalRiskRate: rate,
        /** Plafond mensuel de l'assiette CNSS ; null = aucun plafond. */
        cnssMonthlyCeiling: fcfa.nullable(),
        /** Versement patronal sur salaires : 4 %, 2 % pour l'enseignement privé. */
        vpsRate: rate,
        /** Barème mensuel ITS, tranches croissantes ; la dernière n'a pas de plafond. */
        itsBrackets: z
            .array(z.object({ upTo: fcfa.nullable(), rate }))
            .min(1)
            .max(12),
        /** Base ITS = brut − CNSS salariale (sinon brut seul). */
        itsBaseDeductsCnss: z.boolean(),
        /** Redevance ORTB ajoutée à l'ITS certains mois ; exemptUpTo = base ITS en dessous de laquelle elle ne s'applique pas. */
        ortb: z
            .array(z.object({ month: z.number().int().min(1).max(12), amount: fcfa, exemptUpTo: fcfa.nullable() }))
            .max(12),
    })
    .superRefine((value, ctx) => {
        const brackets = value.itsBrackets;
        brackets.forEach((b, i) => {
            const last = i === brackets.length - 1;
            if (last && b.upTo !== null) ctx.addIssue({ code: "custom", path: ["itsBrackets", i, "upTo"], message: "La dernière tranche n'a pas de plafond." });
            if (!last && b.upTo === null) ctx.addIssue({ code: "custom", path: ["itsBrackets", i, "upTo"], message: "Seule la dernière tranche est sans plafond." });
            const prev = i > 0 ? brackets[i - 1].upTo : 0;
            if (!last && b.upTo !== null && prev !== null && b.upTo <= prev) {
                ctx.addIssue({ code: "custom", path: ["itsBrackets", i, "upTo"], message: "Les tranches doivent être croissantes." });
            }
        });
    });

export type PayrollRates = z.infer<typeof payrollRatesSchema>;

/** Barème ITS mensuel (CGI art. 125, inchangé depuis la loi de finances 2022 selon les sources relevées). */
const ITS_BRACKETS: PayrollRates["itsBrackets"] = [
    { upTo: 60_000, rate: 0 },
    { upTo: 150_000, rate: 10 },
    { upTo: 250_000, rate: 15 },
    { upTo: 500_000, rate: 19 },
    { upTo: null, rate: 30 },
];

/** Valeurs préremplies ; VPS à 2 % pour une école privée, 4 % sinon. */
export function defaultPayrollRates(schoolType: "PRIVATE" | "PUBLIC" | string): PayrollRates {
    return {
        cnssEmployeeRate: 3.6,
        cnssEmployerPensionRate: 6.4,
        familyAllowanceRate: 9,
        occupationalRiskRate: 1,
        cnssMonthlyCeiling: null,
        vpsRate: schoolType === "PRIVATE" ? 2 : 4,
        itsBrackets: ITS_BRACKETS.map((b) => ({ ...b })),
        itsBaseDeductsCnss: false,
        ortb: [
            { month: 3, amount: 1_000, exemptUpTo: null },
            { month: 6, amount: 3_000, exemptUpTo: 60_000 },
        ],
    };
}

export type AmountLine = { label: string; amount: number };

export type Payslip = {
    baseSalary: number;
    allowancesTotal: number;
    gross: number;
    cnssBase: number;
    cnssEmployee: number;
    itsBase: number;
    its: number;
    ortb: number;
    otherDeductions: number;
    /** Brut − CNSS salariale − ITS − ORTB : plafond des retenues saisies. */
    available: number;
    /**
     * Net à payer = disponible − retenues saisies. Peut être NÉGATIF : la
     * fiche est alors refusée (jamais ramenée à 0 sans le dire, sinon
     * l'écriture comptable serait déséquilibrée).
     */
    net: number;
    employer: { pension: number; familyAllowance: number; occupationalRisk: number; vps: number; total: number };
    employerCost: number;
};

const sum = (lines: AmountLine[]) => lines.reduce((acc, l) => acc + Math.max(0, Math.round(l.amount || 0)), 0);
const pct = (amount: number, percent: number) => Math.round((amount * percent) / 100);
const thousandsDown = (amount: number) => Math.floor(amount / 1000) * 1000;

/** ITS progressif, tranche par tranche (jamais un taux unique sur tout le revenu). */
export function itsFor(base: number, brackets: PayrollRates["itsBrackets"]): number {
    let tax = 0;
    let floor = 0;
    for (const b of brackets) {
        const ceiling = b.upTo ?? Infinity;
        if (base <= floor) break;
        tax += ((Math.min(base, ceiling) - floor) * b.rate) / 100;
        floor = ceiling;
    }
    return Math.round(tax);
}

/**
 * Bulletin de paie d'un mois (`period` = « AAAA-MM »).
 * Les primes saisies sont comptées dans le brut (soumises à CNSS et ITS) ; les
 * retenues saisies (avances, prêts…) sont retirées après impôts.
 */
export function computePayslip(
    input: { baseSalary: number; allowances: AmountLine[]; deductions: AmountLine[]; period: string },
    rates: PayrollRates,
): Payslip {
    const baseSalary = Math.max(0, Math.round(input.baseSalary || 0));
    const allowancesTotal = sum(input.allowances);
    const gross = baseSalary + allowancesTotal;

    const cnssBase = rates.cnssMonthlyCeiling === null ? gross : Math.min(gross, rates.cnssMonthlyCeiling);
    const cnssEmployee = pct(cnssBase, rates.cnssEmployeeRate);

    const itsBase = thousandsDown(Math.max(0, gross - (rates.itsBaseDeductsCnss ? cnssEmployee : 0)));
    const its = itsFor(itsBase, rates.itsBrackets);

    const month = Number(input.period.slice(5, 7));
    const ortb = rates.ortb
        .filter((o) => o.month === month && (o.exemptUpTo === null || itsBase > o.exemptUpTo))
        .reduce((acc, o) => acc + o.amount, 0);

    const otherDeductions = sum(input.deductions);
    const available = gross - cnssEmployee - its - ortb;
    const net = available - otherDeductions;

    const pension = pct(cnssBase, rates.cnssEmployerPensionRate);
    const familyAllowance = pct(cnssBase, rates.familyAllowanceRate);
    const occupationalRisk = pct(cnssBase, rates.occupationalRiskRate);
    const vps = pct(thousandsDown(gross), rates.vpsRate);
    const employerTotal = pension + familyAllowance + occupationalRisk + vps;

    return {
        baseSalary,
        allowancesTotal,
        gross,
        cnssBase,
        cnssEmployee,
        itsBase,
        its,
        ortb,
        otherDeductions,
        available,
        net,
        employer: { pension, familyAllowance, occupationalRisk, vps, total: employerTotal },
        employerCost: gross + employerTotal,
    };
}

/** Comptes SYSCOHADA de l'écriture de paie détaillée. */
export const PAYROLL_ACCOUNTS = {
    salaries: { code: "66100", label: "Rémunérations directes versées au personnel", type: "EXPENSE" },
    socialCharges: { code: "66400", label: "Charges sociales (CNSS employeur)", type: "EXPENSE" },
    payrollTax: { code: "64100", label: "Impôts et taxes directs (VPS)", type: "EXPENSE" },
    netDue: { code: "42200", label: "Personnel, rémunérations dues", type: "LIABILITY" },
    advances: { code: "42100", label: "Personnel, avances et acomptes", type: "LIABILITY" },
    social: { code: "43100", label: "Sécurité sociale (CNSS)", type: "LIABILITY" },
    taxes: { code: "44700", label: "État, impôts retenus à la source (ITS, ORTB, VPS)", type: "LIABILITY" },
} as const;

export type PayrollAccountKey = keyof typeof PAYROLL_ACCOUNTS;
export type PayrollJournalLine = { account: PayrollAccountKey; side: "DEBIT" | "CREDIT"; amount: number; label: string };

/** Totaux débit et crédit d'une écriture (contrôle d'équilibre avant écriture). */
export function journalTotals(lines: Array<{ side: "DEBIT" | "CREDIT"; amount: number }>): { debit: number; credit: number } {
    return lines.reduce(
        (acc, l) => (l.side === "DEBIT" ? { ...acc, debit: acc.debit + l.amount } : { ...acc, credit: acc.credit + l.amount }),
        { debit: 0, credit: 0 },
    );
}

const nonNegativeInt = z.number().int().min(0);
/** Bulletin stocké sur la fiche, relu avant l'écriture : validé en entier. */
export const storedPayslipSchema = z.object({
    baseSalary: nonNegativeInt,
    allowancesTotal: nonNegativeInt,
    gross: nonNegativeInt,
    cnssBase: nonNegativeInt,
    cnssEmployee: nonNegativeInt,
    itsBase: nonNegativeInt,
    its: nonNegativeInt,
    ortb: nonNegativeInt,
    otherDeductions: nonNegativeInt,
    available: nonNegativeInt,
    net: nonNegativeInt,
    employer: z.object({
        pension: nonNegativeInt,
        familyAllowance: nonNegativeInt,
        occupationalRisk: nonNegativeInt,
        vps: nonNegativeInt,
        total: nonNegativeInt,
    }),
    employerCost: nonNegativeInt,
});

/** Motif de refus d'une fiche, ou null si elle peut être enregistrée. */
export function payslipProblem(slip: Payslip): string | null {
    if (slip.available < 0) {
        return `Les cotisations et impôts (${slip.gross - slip.available} F) dépassent le salaire brut (${slip.gross} F).`;
    }
    if (slip.net < 0) {
        return `Les retenues saisies (${slip.otherDeductions} F) dépassent le salaire disponible après cotisations et impôts (${slip.available} F).`;
    }
    return null;
}

/**
 * Écriture de paie en partie double :
 * brut + charges patronales + VPS = net + CNSS (2 parts) + ITS + ORTB + VPS + retenues.
 * Équilibrée dès que net = brut − CNSS salariale − ITS − ORTB − retenues
 * (garanti pour une fiche sans `payslipProblem`). Les lignes à 0 sont omises.
 */
export function payrollJournalLines(slip: Payslip, label: string): PayrollJournalLine[] {
    const employerCnss = slip.employer.pension + slip.employer.familyAllowance + slip.employer.occupationalRisk;
    const lines: PayrollJournalLine[] = [
        { account: "salaries", side: "DEBIT", amount: slip.gross, label },
        { account: "socialCharges", side: "DEBIT", amount: employerCnss, label: `${label} — CNSS employeur` },
        { account: "payrollTax", side: "DEBIT", amount: slip.employer.vps, label: `${label} — VPS` },
        { account: "netDue", side: "CREDIT", amount: slip.net, label: `${label} — net à payer` },
        { account: "social", side: "CREDIT", amount: slip.cnssEmployee + employerCnss, label: `${label} — CNSS` },
        { account: "taxes", side: "CREDIT", amount: slip.its + slip.ortb + slip.employer.vps, label: `${label} — ITS, ORTB, VPS` },
        { account: "advances", side: "CREDIT", amount: slip.otherDeductions, label: `${label} — retenues` },
    ];
    return lines.filter((l) => l.amount > 0);
}
