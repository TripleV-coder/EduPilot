import prisma from "@/lib/prisma";
import { defaultPayrollRates, payrollRatesSchema, type PayrollRates } from "@/lib/payroll/benin";

/**
 * Taux de paie d'une école, rangés dans ConfigOption (catégorie réservée :
 * modifiables seulement par l'écran dédié, avec validation et audit).
 * Sans réglage enregistré : valeurs béninoises par défaut selon le type d'école.
 */
export const PAYROLL_RATES_CATEGORY = "PAYROLL_RATES";
const CODE = "current";

export async function getPayrollRates(schoolId: string): Promise<{ rates: PayrollRates; customized: boolean }> {
    const [option, school] = await Promise.all([
        prisma.configOption.findUnique({
            where: { schoolId_category_code: { schoolId, category: PAYROLL_RATES_CATEGORY, code: CODE } },
            select: { metadata: true },
        }),
        prisma.school.findUnique({ where: { id: schoolId }, select: { type: true } }),
    ]);
    const parsed = option ? payrollRatesSchema.safeParse(option.metadata) : null;
    if (parsed?.success) return { rates: parsed.data, customized: true };
    return { rates: defaultPayrollRates(school?.type ?? "PRIVATE"), customized: false };
}

export async function savePayrollRates(schoolId: string, rates: PayrollRates): Promise<void> {
    await prisma.configOption.upsert({
        where: { schoolId_category_code: { schoolId, category: PAYROLL_RATES_CATEGORY, code: CODE } },
        update: { metadata: rates, isActive: true },
        create: { schoolId, category: PAYROLL_RATES_CATEGORY, code: CODE, label: "Taux de paie", metadata: rates },
    });
}
