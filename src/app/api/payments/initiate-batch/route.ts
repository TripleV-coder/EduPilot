import { publicBaseUrl } from "@/lib/system/platform";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { createAccountCheckout } from "@/lib/payments/fedapay-account-client";
import { ONLINE_UNAVAILABLE_MESSAGE, SCHOOL_PAYMENT_PROVIDER, resolveCollectingAccount } from "@/lib/payments/school-accounts";
import { logger } from "@/lib/utils/logger";
import { ServiceUnavailableError, onlinePaymentPausedResponse } from "@/lib/resilience/errors";
import { z } from "zod";
import { randomId } from "@/lib/utils/random-id";
import { getFeeBalance, lockStudentFee, startedAttemptConflict } from "@/lib/finance/online-payments";
import { INIT_UNCERTAIN_NOTE, ProviderInitError } from "@/lib/finance/providers/init-error";
import { appendNote } from "@/lib/finance/helpers";
import { applicableFamilyFees } from "@/lib/finance/family-finance";
import { batchLinePlan, batchTotal } from "@/lib/finance/payment-batch";

/**
 * POST /api/payments/initiate-batch — un Mobile Money pour plusieurs enfants
 * de la MÊME école (FIN-05). Le parent envoie les élèves, jamais les montants :
 * chaque solde est recalculé sous verrou. L'argent part sur le compte de
 * cette école seulement.
 */
const schema = z.object({
    schoolId: z.string().min(1).max(40),
    studentIds: z.array(z.string().min(1).max(40)).min(2).max(8),
    provider: z.string(),
});

function resolveProvider(requested: string): typeof SCHOOL_PAYMENT_PROVIDER | null {
    const r = requested.toUpperCase();
    return r === "MTN" || r === "MOOV" || r === "MOBILE_MONEY" || r === "FEDAPAY" ? SCHOOL_PAYMENT_PROVIDER : null;
}

const onlineUnavailable = () =>
    NextResponse.json({ error: ONLINE_UNAVAILABLE_MESSAGE, code: "ONLINE_PAYMENT_UNAVAILABLE" }, { status: 503 });

const PLAN_MESSAGES = {
    PAYMENT_IN_PROGRESS:
        "Un paiement est déjà en attente pour un de ces enfants. Terminez-le ou attendez sa confirmation avant de regrouper le règlement.",
    NOTHING_DUE: "Rien n'est à régler pour ces enfants en ce moment.",
    SINGLE_CHILD: "Un seul enfant a un solde payable. Réglez-le depuis sa fiche.",
} as const;


export const POST = createApiHandler(
    async (request, context) => {
        const session = context.session;
        try {
            const parsed = schema.safeParse(await request.json());
            if (!parsed.success) {
                return NextResponse.json({ error: "Données de requête invalides", details: parsed.error.format() }, { status: 400 });
            }
            const studentIds = [...new Set(parsed.data.studentIds)];
            if (studentIds.length < 2) {
                return NextResponse.json({ error: "Choisissez au moins deux enfants.", code: "SINGLE_CHILD" }, { status: 400 });
            }
            const resolvedProvider = resolveProvider(parsed.data.provider);
            if (!resolvedProvider) return onlineUnavailable();

            const parent = await prisma.parentProfile.findUnique({
                where: { userId: session.user.id },
                select: { parentStudents: { select: { studentId: true } } },
            });
            const ownIds = new Set(parent?.parentStudents.map((link) => link.studentId) ?? []);
            if (studentIds.some((id) => !ownIds.has(id))) {
                return NextResponse.json({ error: "Ces élèves ne sont pas tous rattachés à votre compte." }, { status: 403 });
            }

            const students = await prisma.studentProfile.findMany({
                where: { id: { in: studentIds }, deletedAt: null },
                select: { id: true, schoolId: true },
            });
            if (students.length !== studentIds.length || students.some((student) => student.schoolId !== parsed.data.schoolId)) {
                return NextResponse.json(
                    { error: "Ces enfants ne sont pas tous dans le même établissement. Un paiement en ligne arrive sur le compte d'une seule école." },
                    { status: 403 },
                );
            }

            const resolved = await resolveCollectingAccount(prisma, parsed.data.schoolId);
            if (!resolved.ok) {
                logger.warn("Paiement groupé indisponible pour l'école", { schoolId: parsed.data.schoolId, reason: resolved.reason });
                return onlineUnavailable();
            }

            const pairs: { studentId: string; feeId: string }[] = [];
            for (const studentId of studentIds) {
                const { fees } = await applicableFamilyFees(prisma, studentId);
                for (const fee of fees) pairs.push({ studentId, feeId: fee.id });
            }
            pairs.sort((a, b) => (a.studentId === b.studentId ? a.feeId.localeCompare(b.feeId) : a.studentId.localeCompare(b.studentId)));

            const method = parsed.data.provider.toUpperCase() === "MOOV" ? "MOBILE_MONEY_MOOV" : "MOBILE_MONEY_MTN";
            const outcome = await prisma.$transaction(async (tx) => {
                for (const pair of pairs) await lockStudentFee(tx, pair.studentId, pair.feeId);
                const snapshots = [];
                for (const pair of pairs) {
                    const balance = await getFeeBalance(tx, pair.studentId, pair.feeId);
                    if (!balance) continue;
                    snapshots.push({ studentId: pair.studentId, feeId: pair.feeId, available: balance.available, reserved: balance.reserved });
                }
                const plan = batchLinePlan(snapshots);
                if (!plan.ok) return { kind: "plan" as const, code: plan.code };

                const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
                for (const line of plan.lines) {
                    const existing = await tx.payment.findFirst({
                        where: {
                            studentId: line.studentId,
                            feeId: line.feeId,
                            amount: line.amount,
                            status: "PENDING",
                            provider: { not: null },
                            createdAt: { gte: fiveMinutesAgo },
                            deletedAt: null,
                        },
                        orderBy: { createdAt: "desc" },
                        select: { id: true, provider: true, notes: true },
                    });
                    if (!existing) continue;
                    const conflict = startedAttemptConflict(existing, resolvedProvider);
                    if (conflict) return { kind: "started" as const, conflict, paymentId: existing.id };
                }

                const batchReference = `BATCH-${Date.now()}-${randomId(8).toUpperCase()}`;
                const created = [];
                for (const [index, line] of plan.lines.entries()) {
                    const payment = await tx.payment.create({
                        data: {
                            amount: line.amount,
                            method,
                            feeId: line.feeId,
                            studentId: line.studentId,
                            status: "PENDING",
                            provider: resolvedProvider,
                            paymentAccountId: resolved.account.id,
                            reference: `PAY-${Date.now()}-${index}-${randomId(6).toUpperCase()}`,
                            batchReference,
                        },
                        select: { id: true, notes: true },
                    });
                    created.push(payment);
                }
                return {
                    kind: "created" as const,
                    payments: created,
                    batchReference,
                    total: batchTotal(plan.lines),
                    studentCount: new Set(plan.lines.map((line) => line.studentId)).size,
                    lineCount: plan.lines.length,
                };
            }, { timeout: 20_000 });

            if (outcome.kind === "plan") {
                return NextResponse.json({ error: PLAN_MESSAGES[outcome.code], code: outcome.code }, { status: 409 });
            }
            if (outcome.kind === "started") {
                return NextResponse.json(
                    { error: outcome.conflict.error, code: outcome.conflict.code, paymentId: outcome.paymentId },
                    { status: outcome.conflict.status },
                );
            }

            const ids = outcome.payments.map((payment) => payment.id);
            let checkout: { url: string; transactionId: string };
            try {
                const appUrl = publicBaseUrl() ?? "http://localhost:3000";
                checkout = await createAccountCheckout(resolved.credentials, {
                    amount: outcome.total,
                    description: `Frais scolaires — ${outcome.studentCount} enfants`,
                    reference: outcome.batchReference,
                    callbackUrl: `${appUrl}/dashboard/finance/retour-paiement?ref=${encodeURIComponent(outcome.batchReference)}`,
                    customer: {
                        firstname: session.user.firstName || "Parent",
                        lastname: session.user.lastName || "—",
                        email: session.user.email!,
                        phone: undefined,
                    },
                });
            } catch (error) {
                const refused = error instanceof ProviderInitError && error.outcome === "REFUSED";
                if (refused) {
                    await prisma.payment.updateMany({
                        where: { id: { in: ids }, status: "PENDING" },
                        data: {
                            status: "EXPIRED",
                            notes: appendNote(null, "Demande jamais transmise au fournisseur : aucune transaction créée."),
                        },
                    });
                    throw error.cause instanceof ServiceUnavailableError ? error.cause : error;
                }
                const providerTransactionId = error instanceof ProviderInitError ? error.providerTransactionId : undefined;
                await prisma.payment.updateMany({
                    where: { id: { in: ids }, status: "PENDING" },
                    data: {
                        notes: appendNote(null, INIT_UNCERTAIN_NOTE),
                        ...(providerTransactionId ? { providerTransactionId } : {}),
                    },
                });
                logger.warn("Paiement groupé : résultat inconnu, essais conservés en attente", {
                    reference: outcome.batchReference,
                    lineCount: outcome.lineCount,
                    providerTransactionId: providerTransactionId ?? null,
                });
                return NextResponse.json(
                    {
                        error: "Le fournisseur n'a pas confirmé la création du paiement. Ne le relancez pas : il sera vérifié automatiquement, puis confirmé ou libéré.",
                        code: "PAYMENT_INIT_UNCERTAIN",
                        reference: outcome.batchReference,
                    },
                    { status: 502 },
                );
            }

            await prisma.payment.updateMany({
                where: { id: { in: ids }, status: "PENDING" },
                data: { providerTransactionId: checkout.transactionId },
            });
            logger.info("Paiement groupé initié chez le fournisseur", {
                reference: outcome.batchReference,
                schoolId: parsed.data.schoolId,
                lineCount: outcome.lineCount,
                amount: outcome.total,
                providerTransactionId: checkout.transactionId,
            });
            return NextResponse.json({
                paymentUrl: checkout.url,
                transactionId: checkout.transactionId,
                reference: outcome.batchReference,
                amount: outcome.total,
                lines: outcome.lineCount,
                children: outcome.studentCount,
            });
        } catch (error) {
            if (error instanceof ServiceUnavailableError) return onlinePaymentPausedResponse(error);
            logger.error("Paiement groupé non préparé", error instanceof Error ? error : new Error(String(error)), { module: "api/payments/initiate-batch" });
            return NextResponse.json({ error: "Le paiement n'a pas pu être préparé. Réessayez plus tard ou réglez à l'économat." }, { status: 500 });
        }
    },
    { allowedRoles: ["PARENT"] },
);
