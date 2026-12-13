import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { STAFF_MEMBER_ROLES, isHrManager } from "@/lib/staff/hr";
import { Prisma } from "@prisma/client";
import { computePayslip, payslipProblem } from "@/lib/payroll/benin";
import { getPayrollRates } from "@/lib/payroll/rates-store";

function currentPeriod(): string {
    return new Date().toISOString().slice(0, 7); // YYYY-MM
}

const lineSchema = z.object({ label: z.string().min(1).max(120), amount: z.number().int().min(0) });
const upsertSchema = z.object({
    userId: z.string().min(1),
    period: z.string().regex(/^\d{4}-\d{2}$/),
    baseSalary: z.number().int().min(0),
    allowances: z.array(lineSchema).max(20).default([]),
    deductions: z.array(lineSchema).max(20).default([]),
});

/**
 * GET /api/staff/payroll?period=YYYY-MM
 * Gestionnaires RH : toutes les fiches de la période. Employé : ses fiches.
 */
export const GET = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const manager = isHrManager(context.session.user.role);
        const url = new URL(request.url);
        const periodParam = url.searchParams.get("period");
        const period = periodParam && /^\d{4}-\d{2}$/.test(periodParam) ? periodParam : currentPeriod();

        const entries = await prisma.payrollEntry.findMany({
            where: {
                schoolId,
                period,
                ...(manager ? {} : { userId: context.session.user.id }),
            },
            include: { user: { select: { firstName: true, lastName: true, role: true } } },
            orderBy: { createdAt: "asc" },
        });

        return NextResponse.json({
            period,
            canManage: manager,
            entries: entries.map((e) => ({
                id: e.id,
                userId: e.userId,
                name: `${e.user.firstName} ${e.user.lastName}`.trim(),
                role: e.user.role,
                baseSalary: e.baseSalary,
                allowances: e.allowances,
                deductions: e.deductions,
                netAmount: e.netAmount,
                grossAmount: e.grossAmount,
                employerCost: e.employerCost,
                breakdown: e.breakdown,
                status: e.status,
                paidAt: e.paidAt ? e.paidAt.toISOString() : null,
                journalEntryId: e.journalEntryId,
            })),
        });
    },
    { allowedRoles: STAFF_MEMBER_ROLES },
);

/**
 * POST /api/staff/payroll — crée ou met à jour une fiche de paie (brouillon).
 * Brut, CNSS, ITS, ORTB, VPS, net et coût employeur sont calculés serveur
 * avec les taux de l'école (paie béninoise, 2026-12-06). Une fiche validée/payée n'est plus modifiable.
 * Gestionnaires RH uniquement.
 */
export const POST = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const parsed = upsertSchema.safeParse(await request.json().catch(() => ({})));
        if (!parsed.success) {
            return NextResponse.json({ error: "Données invalides", details: parsed.error.issues }, { status: 400 });
        }
        const { userId, period, baseSalary, allowances, deductions } = parsed.data;

        const target = await prisma.user.findFirst({
            where: { id: userId, schoolId, role: { in: STAFF_MEMBER_ROLES } },
            select: { id: true },
        });
        if (!target) return NextResponse.json({ error: "Agent introuvable" }, { status: 404 });

        // Empêche l'édition d'une fiche déjà validée ou payée.
        const existing = await prisma.payrollEntry.findUnique({
            where: { userId_period: { userId, period } },
            select: { status: true },
        });
        if (existing && existing.status !== "DRAFT") {
            return NextResponse.json({ error: "Fiche déjà validée : modification impossible." }, { status: 409 });
        }

        // Calcul béninois complet côté serveur, avec les taux de l'école ; les
        // taux appliqués sont figés sur la fiche (un réglage ultérieur ne
        // modifie pas une fiche déjà calculée).
        const { rates } = await getPayrollRates(schoolId);
        const slip = computePayslip({ baseSalary, allowances, deductions, period }, rates);
        const problem = payslipProblem(slip);
        if (problem) return NextResponse.json({ error: problem, code: "PAYSLIP_NEGATIVE", payslip: slip }, { status: 400 });
        const computed = {
            netAmount: slip.net,
            grossAmount: slip.gross,
            employerCost: slip.employerCost,
            breakdown: slip,
            ratesSnapshot: rates,
        };

        // Écriture conditionnée au statut BROUILLON : une validation intercalée
        // entre le contrôle ci-dessus et l'écriture n'est jamais écrasée.
        let entryId: string;
        if (existing) {
            const updated = await prisma.payrollEntry.updateMany({
                where: { schoolId, userId, period, status: "DRAFT" },
                data: { baseSalary, allowances, deductions, ...computed },
            });
            if (updated.count === 0) {
                return NextResponse.json({ error: "Fiche déjà validée : modification impossible." }, { status: 409 });
            }
            const row = await prisma.payrollEntry.findUniqueOrThrow({ where: { userId_period: { userId, period } }, select: { id: true } });
            entryId = row.id;
        } else {
            try {
                const created = await prisma.payrollEntry.create({
                    data: {
                        schoolId,
                        userId,
                        period,
                        baseSalary,
                        allowances,
                        deductions,
                        ...computed,
                        status: "DRAFT",
                        createdById: context.session.user.id,
                    },
                    select: { id: true },
                });
                entryId = created.id;
            } catch (error) {
                if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
                    return NextResponse.json({ error: "Une fiche vient d'être créée pour cet agent et cette période : rechargez la page." }, { status: 409 });
                }
                throw error;
            }
        }

        return NextResponse.json({ id: entryId, netAmount: slip.net, payslip: slip });
    },
    { allowedRoles: ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"] },
);
