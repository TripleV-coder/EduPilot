import type { EmecefInvoiceStatus, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { runAsSystem } from "@/lib/db/db-context";
import { enqueueJobs } from "@/lib/jobs/queue";
import { logger } from "@/lib/utils/logger";
import {
    confirmInvoice,
    createInvoice,
    type EmecefFailureKind,
    type EmecefInvoiceRequest,
    type EmecefResult,
} from "@/lib/finance/emecef/adapter";
import { loadActiveEmecefCredentials } from "@/lib/finance/emecef/settings";

/**
 * Émission des factures normalisées e-MECeF (ADR-0015).
 *
 * La demande est posée par la base, dans la transaction qui valide le paiement
 * (déclencheur `payments_emecef_request`) : une ligne « à émettre » et une
 * tâche `emecef.issue`. Ici, l'émission proprement dite, qui ne bloque JAMAIS
 * l'encaissement :
 *
 * - DGI injoignable, lente ou en erreur → la facture reste « à émettre » ; la
 *   file de tâches réessaie avec attente croissante, puis le balayage
 *   quotidien la relance tant que le raccordement est actif ;
 * - jeton refusé → arrêt des essais automatiques, message visible de la
 *   comptabilité ; le balayage reprend dès qu'un nouveau jeton est saisi ;
 * - refus de la DGI (données) → REJECTED, relance manuelle après correction ;
 * - création faite mais confirmation manquante → AWAITING_CONFIRMATION : la
 *   reprise confirme la même facture, elle n'en crée jamais une seconde.
 *
 * Une seule émission à la fois par facture (verrou de 5 minutes) ; une
 * facture confirmée est définitive (garde-fou en base).
 */
type FetchLike = typeof fetch;

export type IssueOutcome =
    | { status: "issued" }
    | { status: "already-issued" }
    | { status: "not-applicable" }
    | { status: "not-found" }
    | { status: "busy" }
    | { status: "retry"; reason: string }
    | { status: "blocked"; reason: "unauthorized" | "inactive" | "rejected"; message: string };

const LOCK_MS = 5 * 60 * 1000;
const STALE_AFTER_MS = 60 * 60 * 1000;
const SWEEP_LIMIT = 200;
const MAX_ERROR = 300;

const OUTCOME_LABEL: Record<EmecefFailureKind, string> = {
    unauthorized: "UNAUTHORIZED",
    rejected: "REJECTED",
    transient: "TRANSIENT",
    "invalid-response": "INVALID_RESPONSE",
};

const INACTIVE_MESSAGE: Record<string, string> = {
    NOT_CONFIGURED: "Raccordement e-MECeF non configuré.",
    DISABLED: "Raccordement e-MECeF désactivé.",
    EXPIRED: "Jeton e-MECeF expiré : saisissez le nouveau jeton de la DGI.",
    SECRETS_UNAVAILABLE: "Chiffrement des secrets indisponible sur cette installation.",
    UNREADABLE: "Jeton e-MECeF illisible : saisissez-le de nouveau.",
};

export async function issueEmecefInvoice(invoiceId: string, options: { fetchImpl?: FetchLike } = {}): Promise<IssueOutcome> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const invoice = await prisma.emecefInvoice.findUnique({
        where: { id: invoiceId },
        include: {
            payment: {
                select: {
                    amount: true,
                    method: true,
                    fee: { select: { name: true } },
                    receivedByUser: { select: { firstName: true, lastName: true } },
                },
            },
            original: { select: { status: true, codeMecef: true } },
        },
    });
    if (!invoice) return { status: "not-found" };
    if (invoice.status === "ISSUED") return { status: "already-issued" };
    if (invoice.status === "NOT_APPLICABLE") return { status: "not-applicable" };
    if (invoice.status === "REJECTED") return { status: "blocked", reason: "rejected", message: invoice.lastError ?? "Facture refusée par la DGI." };

    // Un avoir ne s'émet qu'une fois la facture d'origine confirmée (il en porte le code).
    if (invoice.type === "FA" && (invoice.original?.status !== "ISSUED" || !invoice.original.codeMecef)) {
        return { status: "retry", reason: "La facture normalisée du paiement d'origine n'est pas encore confirmée." };
    }

    const active = await loadActiveEmecefCredentials(prisma, invoice.schoolId);
    if (!active.ok) {
        const message = INACTIVE_MESSAGE[active.reason] ?? "Raccordement e-MECeF inutilisable.";
        await prisma.emecefInvoice.updateMany({ where: { id: invoice.id, status: { in: ["TO_ISSUE", "AWAITING_CONFIRMATION"] } }, data: { lastError: message } });
        return { status: "blocked", reason: "inactive", message };
    }

    // Verrou : une seule émission à la fois, jamais deux créations chez la DGI.
    const claimed = await prisma.emecefInvoice.updateMany({
        where: {
            id: invoice.id,
            status: { in: ["TO_ISSUE", "AWAITING_CONFIRMATION"] },
            OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(Date.now() - LOCK_MS) } }],
        },
        data: { lockedAt: new Date(), attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) {
        const current = await prisma.emecefInvoice.findUnique({ where: { id: invoice.id }, select: { status: true } });
        return current?.status === "ISSUED" ? { status: "already-issued" } : { status: "busy" };
    }

    const log = (step: "CREATE" | "CONFIRM", result: EmecefResult<unknown>) =>
        prisma.emecefAttempt.create({
            data: {
                schoolId: invoice.schoolId,
                invoiceId: invoice.id,
                step,
                outcome: result.ok ? "OK" : OUTCOME_LABEL[result.kind],
                httpStatus: result.ok ? null : (result.status ?? null),
                message: result.ok ? null : result.message.slice(0, MAX_ERROR),
            },
        });

    /** Échec : verrou levé, état et message conservés selon la nature de l'échec. */
    const fail = async (step: "CREATE" | "CONFIRM", result: Extract<EmecefResult<unknown>, { ok: false }>, status: EmecefInvoiceStatus): Promise<IssueOutcome> => {
        await log(step, result);
        if (result.kind === "unauthorized") {
            const message = "Jeton e-MECeF refusé ou expiré par la DGI : saisissez le nouveau jeton dans les paramètres.";
            await prisma.emecefInvoice.update({ where: { id: invoice.id }, data: { lockedAt: null, lastError: message } });
            return { status: "blocked", reason: "unauthorized", message };
        }
        if (result.kind === "rejected") {
            await prisma.emecefInvoice.update({ where: { id: invoice.id }, data: { status: "REJECTED", lockedAt: null, lastError: result.message.slice(0, MAX_ERROR) } });
            return { status: "blocked", reason: "rejected", message: result.message };
        }
        await prisma.emecefInvoice.update({ where: { id: invoice.id }, data: { status, lockedAt: null, lastError: result.message.slice(0, MAX_ERROR) } });
        return { status: "retry", reason: result.message };
    };

    try {
        let uid = invoice.dgiUid;
        if (!uid) {
            const operator = invoice.payment.receivedByUser;
            const request: EmecefInvoiceRequest = {
                type: invoice.type,
                itemName: invoice.type === "FA" ? `Avoir — ${invoice.payment.fee.name}` : invoice.payment.fee.name,
                amount: Math.round(Number(invoice.payment.amount)),
                taxGroup: active.taxGroup,
                paymentMode: invoice.payment.method,
                operatorName: operator ? `${operator.firstName} ${operator.lastName}`.trim() : "Comptabilité",
                reference: invoice.type === "FA" ? (invoice.original?.codeMecef ?? undefined) : undefined,
            };
            const created = await createInvoice(active.credentials, request, fetchImpl);
            if (!created.ok) return await fail("CREATE", created, "TO_ISSUE");
            await log("CREATE", created);
            uid = created.data.uid;
            await prisma.emecefInvoice.update({ where: { id: invoice.id }, data: { dgiUid: uid, status: "AWAITING_CONFIRMATION" } });
        }

        const confirmed = await confirmInvoice(active.credentials, uid, fetchImpl);
        if (!confirmed.ok) return await fail("CONFIRM", confirmed, "AWAITING_CONFIRMATION");
        await log("CONFIRM", confirmed);
        await prisma.emecefInvoice.update({
            where: { id: invoice.id },
            data: {
                status: "ISSUED",
                codeMecef: confirmed.data.codeMecef,
                nim: confirmed.data.nim,
                counters: confirmed.data.counters,
                dgiDateTime: confirmed.data.dgiDateTime,
                qrCode: confirmed.data.qrCode,
                issuedAt: new Date(),
                lockedAt: null,
                lastError: null,
            },
        });
        return { status: "issued" };
    } catch (error) {
        // Écriture ou construction de la demande en échec : verrou levé, nouvel essai possible.
        await prisma.emecefInvoice
            .updateMany({ where: { id: invoice.id, status: { in: ["TO_ISSUE", "AWAITING_CONFIRMATION"] } }, data: { lockedAt: null } })
            .catch(() => undefined);
        throw error;
    }
}

export type RetryOutcome = { status: "queued" } | { status: "already-issued" } | { status: "not-applicable" } | { status: "not-found" };

/** Relance manuelle (comptabilité) : remet la facture « à émettre » et enfile l'émission. */
export async function retryEmecefInvoice(invoiceId: string): Promise<RetryOutcome> {
    const invoice = await prisma.emecefInvoice.findUnique({ where: { id: invoiceId }, select: { id: true, schoolId: true, status: true } });
    if (!invoice) return { status: "not-found" };
    if (invoice.status === "ISSUED") return { status: "already-issued" };
    if (invoice.status === "NOT_APPLICABLE") return { status: "not-applicable" };
    if (invoice.status === "REJECTED") {
        // Une facture refusée repart de zéro chez la DGI (nouvelle création)
        await prisma.emecefInvoice.updateMany({ where: { id: invoice.id, status: "REJECTED" }, data: { status: "TO_ISSUE", dgiUid: null, lastError: null } });
    }
    await enqueueJobs([{ type: "emecef.issue", schoolId: invoice.schoolId, payload: { invoiceId: invoice.id, schoolId: invoice.schoolId } }]);
    return { status: "queued" };
}

/**
 * Balayage (maintenance quotidienne) : relance les factures « à émettre » ou « à
 * confirmer » restées plus d'une heure sans tâche en cours, pour les écoles dont
 * le raccordement est actif. Renvoie le nombre de tâches enfilées.
 */
export async function requeueUnissuedInvoices(now = new Date()): Promise<number> {
    return runAsSystem("emecef:sweep", async () => {
        const activeSchools = await prisma.emecefSettings.findMany({
            where: { enabled: true, OR: [{ tokenExpiresAt: null }, { tokenExpiresAt: { gt: now } }] },
            select: { schoolId: true },
        });
        if (activeSchools.length === 0) return 0;
        const stale = await prisma.emecefInvoice.findMany({
            where: {
                schoolId: { in: activeSchools.map((s) => s.schoolId) },
                status: { in: ["TO_ISSUE", "AWAITING_CONFIRMATION"] },
                updatedAt: { lt: new Date(now.getTime() - STALE_AFTER_MS) },
                OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(now.getTime() - LOCK_MS) } }],
            },
            orderBy: { updatedAt: "asc" },
            take: SWEEP_LIMIT,
            select: { id: true, schoolId: true },
        });
        const jobs: Parameters<typeof enqueueJobs>[0][number][] = [];
        for (const invoice of stale) {
            const inFlight = await prisma.backgroundJob.count({
                where: {
                    type: "emecef.issue",
                    status: { in: ["PENDING", "RUNNING"] },
                    payload: { path: ["invoiceId"], equals: invoice.id } satisfies Prisma.JsonFilter,
                },
            });
            if (inFlight === 0) {
                jobs.push({ type: "emecef.issue", schoolId: invoice.schoolId, payload: { invoiceId: invoice.id, schoolId: invoice.schoolId } });
            }
        }
        if (jobs.length > 0) {
            await enqueueJobs(jobs);
            logger.info("Factures normalisées relancées", { module: "emecef", requeued: jobs.length });
        }
        return jobs.length;
    });
}
