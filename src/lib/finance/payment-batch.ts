/**
 * Paiement groupé (FIN-05) : plusieurs enfants d'UNE école, une transaction
 * Mobile Money, une ligne par élève et par frais.
 *
 * La référence marchande envoyée à FedaPay est `batchReference` (partagée,
 * non unique). Chaque ligne garde sa propre `reference`. Un paiement seul
 * n'a pas de `batchReference` : `confirmOnlinePayment` ne change pas.
 *
 * Le montant reçu doit égaler la SOMME des lignes. Les verrous sont pris dans
 * l'ordre élève puis frais, pour ne pas croiser un autre paiement.
 */
import type { PaymentStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { logger } from "@/lib/utils/logger";
import { appendNote, INCOHERENT_PLAN_MESSAGE, IncoherentPaymentPlanError, syncPaymentPlanLedger } from "@/lib/finance/helpers";
import { syncFeeAccounting } from "@/lib/accounting/payment-posting";
import {
    accountBindingMismatch,
    alertFinanceStaff,
    confirmationMismatch,
    getFeeBalance,
    lockStudentFee,
    providerBindingMismatch,
    type ConfirmOutcome,
    type OnlineProvider,
} from "@/lib/finance/online-payments";
import type { PublicPaymentStatus } from "@/lib/finance/family-finance";

const CLAIMABLE: PaymentStatus[] = ["PENDING", "EXPIRED", "CANCELLED"];
const SETTLED: PaymentStatus[] = ["VERIFIED", "RECONCILED"];
const REJECTED_NOTE = "Confirmation refusée : notification d'un autre fournisseur ou d'une autre transaction. Paiement inchangé, à examiner.";
const BLOCKED_NOTE = "Validation bloquée : le plan de paiement associe un élève et des frais d'établissements différents. À examiner avant tout encaissement.";
const MAX_LINES = 80;

export type BatchPlanCode = "PAYMENT_IN_PROGRESS" | "NOTHING_DUE" | "SINGLE_CHILD";

export type BatchFeeSnapshot = {
    studentId: string;
    feeId: string;
    available: number;
    reserved: number;
};

export type BatchLine = { studentId: string; feeId: string; amount: number };

/** Une seule école, ou null si la liste est vide ou mêle plusieurs établissements. */
export function singleSchool(schoolIds: readonly string[]): string | null {
    const ids = new Set(schoolIds.filter((id) => id.length > 0));
    if (ids.size !== 1) return null;
    return [...ids][0];
}

/**
 * Lignes à créer pour un solde complet. Un frais déjà réservé bloque tout le
 * groupe : on ne prélève pas « presque tout » pendant qu'un essai est en
 * attente. Moins de deux enfants : le paiement seul existe déjà.
 * Les lignes sortent triées (élève, puis frais), ordre des verrous.
 */
export function batchLinePlan(rows: BatchFeeSnapshot[]): { ok: true; lines: BatchLine[] } | { ok: false; code: BatchPlanCode } {
    if (rows.some((row) => row.reserved > 0)) return { ok: false, code: "PAYMENT_IN_PROGRESS" };
    const seen = new Set<string>();
    const lines: BatchLine[] = [];
    for (const row of rows) {
        if (row.available <= 0) continue;
        const key = `${row.studentId}\0${row.feeId}`;
        if (seen.has(key)) return { ok: false, code: "PAYMENT_IN_PROGRESS" };
        seen.add(key);
        lines.push({ studentId: row.studentId, feeId: row.feeId, amount: row.available });
    }
    lines.sort((a, b) => (a.studentId === b.studentId ? a.feeId.localeCompare(b.feeId) : a.studentId.localeCompare(b.studentId)));
    if (lines.length === 0) return { ok: false, code: "NOTHING_DUE" };
    if (new Set(lines.map((line) => line.studentId)).size < 2) return { ok: false, code: "SINGLE_CHILD" };
    return { ok: true, lines };
}

export function batchTotal(lines: readonly { amount: number }[]): number {
    return lines.reduce((sum, line) => sum + line.amount, 0);
}

/** État montré au parent pour tout le groupe : le plus prudent l'emporte. */
export function aggregatePublicStatuses(statuses: readonly PublicPaymentStatus[]): PublicPaymentStatus {
    if (statuses.length === 0) return "FAILED";
    if (statuses.every((status) => status === "CONFIRMED")) return "CONFIRMED";
    if (statuses.some((status) => status === "UNDER_REVIEW")) return "UNDER_REVIEW";
    if (statuses.some((status) => status === "PENDING")) return "PENDING";
    return "FAILED";
}

class BatchAbort extends Error {
    constructor(
        readonly outcome: "REJECTED" | "ALREADY_PROCESSED" | "MISMATCH",
        readonly paymentId: string,
        readonly reason?: string,
    ) {
        super(outcome);
        this.name = "BatchAbort";
    }
}

async function noteOnce(paymentId: string, note: string): Promise<boolean> {
    const current = await prisma.payment.findUnique({ where: { id: paymentId }, select: { notes: true } });
    if (!current || current.notes?.includes(note)) return false;
    const updated = await prisma.payment.updateMany({
        where: { id: paymentId, notes: current.notes },
        data: { notes: appendNote(current.notes, note) },
    });
    return updated.count === 1;
}

/**
 * Confirme un groupe si `reference` est une `batchReference`. Null si aucune
 * ligne : l'appelant confirme alors un paiement seul, comme avant.
 */
export async function confirmBatchPayment(params: {
    reference: string;
    provider: OnlineProvider;
    receivedAmount: number | null;
    receivedCurrency: string | null;
    providerTransactionId?: string | null;
    paymentAccountId: string | null;
    source: string;
}): Promise<ConfirmOutcome | null> {
    const lines = await prisma.payment.findMany({
        where: { batchReference: params.reference, deletedAt: null, refundOfId: null },
        take: MAX_LINES + 1,
        orderBy: [{ studentId: "asc" }, { feeId: "asc" }, { id: "asc" }],
        select: {
            id: true,
            studentId: true,
            feeId: true,
            amount: true,
            status: true,
            notes: true,
            provider: true,
            providerTransactionId: true,
            paymentAccountId: true,
            student: { select: { schoolId: true } },
        },
    });
    if (lines.length === 0) return null;

    const schoolId = singleSchool(lines.map((line) => line.student.schoolId));
    const accounts = new Set(lines.map((line) => line.paymentAccountId));
    const reject = async (paymentId: string, reason: string): Promise<ConfirmOutcome> => {
        logger.error("Paiement groupé : confirmation refusée", new Error(reason), {
            reference: params.reference,
            provider: params.provider,
            source: params.source,
        });
        if (schoolId && (await noteOnce(paymentId, REJECTED_NOTE))) {
            await alertFinanceStaff(
                schoolId,
                "Confirmation de paiement groupé refusée",
                `Une notification ${params.provider} visant le paiement groupé ${params.reference} ne correspond pas à ces lignes (${reason}). Aucune ligne n'a été modifiée.`,
            ).catch((error) => logger.error("Alerte financière non envoyée", error, { reference: params.reference }));
        }
        return { outcome: "REJECTED", paymentId, reason };
    };

    if (!schoolId || accounts.size !== 1 || lines.length > MAX_LINES) {
        return reject(lines[0].id, !schoolId ? "lignes de plusieurs établissements" : lines.length > MAX_LINES ? "trop de lignes" : "comptes marchands différents");
    }
    const accountReason = accountBindingMismatch(lines[0].paymentAccountId, params.paymentAccountId ?? null);
    if (accountReason) return reject(lines[0].id, accountReason);
    for (const line of lines) {
        const binding = providerBindingMismatch(line, params.provider, params.providerTransactionId);
        if (binding) return reject(line.id, binding);
    }

    const expected = batchTotal(lines.map((line) => ({ amount: Math.round(Number(line.amount)) })));
    const allSettled = lines.every((line) => SETTLED.includes(line.status));
    if (allSettled) return { outcome: "ALREADY_PROCESSED", paymentId: lines[0].id };

    const mismatch = confirmationMismatch(expected, params.receivedAmount, params.receivedCurrency);
    if (mismatch) {
        for (const line of lines) {
            await prisma.payment.update({
                where: { id: line.id },
                data: { notes: appendNote(line.notes, `À rapprocher (${params.source}) : ${mismatch}.`) },
            });
        }
        logger.warn("Paiement groupé : confirmation refusée, montant ou devise", { reference: params.reference, reason: mismatch, source: params.source });
        return { outcome: "MISMATCH", paymentId: lines[0].id, reason: mismatch };
    }

    const ordered = [...lines].sort((a, b) =>
        a.studentId === b.studentId ? (a.feeId === b.feeId ? a.id.localeCompare(b.id) : a.feeId.localeCompare(b.feeId)) : a.studentId.localeCompare(b.studentId),
    );

    let result: ConfirmOutcome & { alerts?: { origin: string; overpaid: number; paymentId: string; expected: number }[] };
    try {
        result = await prisma.$transaction(
            async (tx) => {
                for (const line of ordered) await lockStudentFee(tx, line.studentId, line.feeId);

                const currents = [];
                let lockedSum = 0;
                for (const line of ordered) {
                    const current = await tx.payment.findUnique({
                        where: { id: line.id },
                        select: {
                            id: true,
                            studentId: true,
                            feeId: true,
                            amount: true,
                            status: true,
                            notes: true,
                            cancellationSource: true,
                            provider: true,
                            providerTransactionId: true,
                        },
                    });
                    if (!current) throw new BatchAbort("ALREADY_PROCESSED", line.id);
                    const binding = providerBindingMismatch(current, params.provider, params.providerTransactionId);
                    if (binding) throw new BatchAbort("REJECTED", current.id, binding);
                    lockedSum += Math.round(Number(current.amount));
                    currents.push(current);
                }
                if (lockedSum !== expected) throw new BatchAbort("MISMATCH", currents[0].id, "montant des lignes modifié pendant la confirmation");

                const claimable = currents.filter((current) => CLAIMABLE.includes(current.status));
                const settled = currents.filter((current) => SETTLED.includes(current.status));
                if (claimable.length === 0 && settled.length === currents.length) {
                    return { outcome: "ALREADY_PROCESSED" as const, paymentId: currents[0].id };
                }
                if (claimable.length + settled.length !== currents.length) {
                    throw new BatchAbort("REJECTED", currents[0].id, "ligne dans un état inattendu");
                }

                const now = new Date();
                let overpaid = 0;
                const alerts: { origin: string; overpaid: number; paymentId: string; expected: number }[] = [];
                for (const current of claimable) {
                    const recordTransactionId = !current.providerTransactionId && params.providerTransactionId ? params.providerTransactionId : null;
                    const lineAmount = Math.round(Number(current.amount));
                    const balance = await getFeeBalance(tx, current.studentId, current.feeId);
                    const claimed = await tx.payment.updateMany({
                        where: { id: current.id, status: current.status },
                        data: {
                            status: "VERIFIED",
                            paidAt: now,
                            reconciledAt: now,
                            ...(recordTransactionId ? { providerTransactionId: recordTransactionId } : {}),
                        },
                    });
                    if (claimed.count !== 1) throw new BatchAbort("ALREADY_PROCESSED", current.id);

                    const lineOverpaid = balance ? Math.max(0, balance.settled + lineAmount - balance.billed) : 0;
                    overpaid += lineOverpaid;
                    const origin =
                        current.cancellationSource === "PROVIDER" ? "échec signalé par le fournisseur"
                        : current.cancellationSource === "MANUAL" ? "annulation manuelle par l'école"
                        : "origine inconnue";
                    const previous =
                        current.status === "EXPIRED" ? " (confirmation tardive, après expiration)"
                        : current.status === "CANCELLED" ? ` (validé après annulation — état antérieur : annulé, ${origin})`
                        : "";
                    const excess = lineOverpaid > 0 ? ` Trop-perçu de ${lineOverpaid} FCFA à traiter.` : "";
                    await tx.payment.update({
                        where: { id: current.id },
                        data: { notes: appendNote(current.notes, `Confirmé par ${params.source}${previous}.${excess}`) },
                    });
                    await syncPaymentPlanLedger(tx, current.studentId, current.feeId);
                    await syncFeeAccounting(tx, current.studentId, current.feeId);
                    if (current.status === "CANCELLED" && current.cancellationSource !== "PROVIDER") {
                        alerts.push({ origin, overpaid: lineOverpaid, paymentId: current.id, expected: lineAmount });
                    }
                }
                return { outcome: "CONFIRMED" as const, paymentId: claimable[0].id, overpaid, confirmedCount: claimable.length, alerts };
            },
            { timeout: 20_000 },
        );
    } catch (error) {
        if (error instanceof BatchAbort) {
            if (error.outcome === "REJECTED") return reject(error.paymentId, error.reason ?? "refus");
            if (error.outcome === "MISMATCH") {
                return { outcome: "MISMATCH", paymentId: error.paymentId, reason: error.reason ?? "écart" };
            }
            return { outcome: "ALREADY_PROCESSED", paymentId: error.paymentId };
        }
        if (error instanceof IncoherentPaymentPlanError) {
            logger.error("Paiement groupé : validation bloquée, plan incohérent", error, { reference: params.reference, source: params.source });
            for (const line of lines) {
                if (await noteOnce(line.id, BLOCKED_NOTE)) {
                    await alertFinanceStaff(
                        schoolId,
                        "Paiement groupé bloqué : plan incohérent",
                        `Le fournisseur a confirmé le paiement groupé ${params.reference} (${expected} FCFA), mais un plan de paiement associe un élève et des frais d'établissements différents. Aucune ligne n'est comptabilisée.`,
                    ).catch((alertError) => logger.error("Alerte financière non envoyée", alertError, { reference: params.reference }));
                    break;
                }
            }
            return { outcome: "BLOCKED", paymentId: lines[0].id, reason: INCOHERENT_PLAN_MESSAGE };
        }
        throw error;
    }

    for (const alert of result.alerts ?? []) {
        logger.warn("Paiement groupé : validé après une annulation manuelle ou d'origine inconnue", { paymentId: alert.paymentId, source: params.source });
        await alertFinanceStaff(
            schoolId,
            "Paiement validé après une annulation",
            `Le fournisseur a confirmé une ligne de ${alert.expected} FCFA du paiement groupé ${params.reference} qui avait été annulée (${alert.origin}). Elle est désormais comptabilisée${alert.overpaid > 0 ? ` ; trop-perçu de ${alert.overpaid} FCFA à traiter` : ""}. Vérifiez la situation de la famille.`,
        ).catch((error) => logger.error("Alerte financière non envoyée", error, { paymentId: alert.paymentId }));
    }
    if (result.outcome === "CONFIRMED") {
        return { outcome: "CONFIRMED", paymentId: result.paymentId, overpaid: result.overpaid, confirmedCount: result.confirmedCount };
    }
    return { outcome: "ALREADY_PROCESSED", paymentId: result.paymentId };
}
