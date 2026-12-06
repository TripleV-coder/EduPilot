/**
 * Reçu vérifiable (REC-01). Le QR du PDF contient un jeton HMAC : la page
 * publique retrouve le paiement sans colonne nouvelle et ne renvoie que des
 * faits non personnels (établissement, frais, montant, date, référence, état).
 *
 * Le secret est une clé dérivée propre (`receipt-verify`), distincte du sel
 * de signature. Le changer invalide les reçus déjà imprimés.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import prisma from "@/lib/prisma";
import { runAsSystem } from "@/lib/db/db-context";
import { resolveSecret } from "@/lib/security/derived-secrets";
import { logger } from "@/lib/utils/logger";

const RECEIPT_STATUSES = new Set(["VERIFIED", "RECONCILED"]);

/** Ligne lue pour la page publique. Aucun champ d'élève n'y figure : c'est la frontière. */
export type ReceiptSource = {
    id: string;
    amount: unknown;
    status: string;
    paidAt: Date | null;
    deletedAt: Date | null;
    refundOfId: string | null;
    receiptNumber?: string | null;
    fee: { name: string; school: { name: string } };
};

export type PublicReceipt =
    | { kind: "unknown" }
    | { kind: "not-receipt" }
    | { kind: "unavailable" }
    | {
          kind: "receipt";
          schoolName: string;
          feeLabel: string;
          amount: number;
          paidAt: string | null;
          printedReference: string;
          statusLabel: "Validé" | "Rapproché";
      };

function receiptKey(): string | null {
    return resolveSecret("receipt-verify");
}

/** Jeton à placer dans le QR, ou null si aucun secret maître n'est disponible. */
export function receiptToken(paymentId: string): string | null {
    const key = receiptKey();
    if (!key || !/^[A-Za-z0-9_-]{8,40}$/.test(paymentId)) return null;
    const sig = createHmac("sha256", key).update(paymentId).digest().subarray(0, 16).toString("base64url");
    return `${paymentId}.${sig}`;
}

/** Identifiant du paiement si la signature est bonne, sinon null. */
export function paymentIdFromReceiptToken(token: string): string | null {
    const dot = token.lastIndexOf(".");
    if (dot <= 0) return null;
    const paymentId = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(paymentId) || !/^[A-Za-z0-9_-]{22}$/.test(sig)) return null;
    const key = receiptKey();
    if (!key) return null;
    const expected = createHmac("sha256", key).update(paymentId).digest().subarray(0, 16).toString("base64url");
    const given = Buffer.from(sig);
    const wanted = Buffer.from(expected);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
    return paymentId;
}

/** Vue publique. Ne recopie jamais l'objet source : un champ d'élève ajouté par erreur ne sort pas. */
export function toPublicReceipt(payment: ReceiptSource | null): PublicReceipt {
    if (!payment || payment.deletedAt || payment.refundOfId) return { kind: "unknown" };
    if (!RECEIPT_STATUSES.has(payment.status)) return { kind: "not-receipt" };
    const amount = Math.round(Number(payment.amount));
    if (!Number.isFinite(amount)) return { kind: "unknown" };
    return {
        kind: "receipt",
        schoolName: payment.fee.school.name,
        feeLabel: payment.fee.name,
        amount,
        paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
        printedReference: payment.receiptNumber ?? payment.id.slice(0, 12).toUpperCase(),
        statusLabel: payment.status === "RECONCILED" ? "Rapproché" : "Validé",
    };
}

async function loadPublicReceipt(paymentId: string): Promise<PublicReceipt> {
    const payment = await prisma.payment.findUnique({
        where: { id: paymentId },
        select: {
            id: true,
            amount: true,
            status: true,
            paidAt: true,
            deletedAt: true,
            refundOfId: true,
            receiptNumber: true,
            fee: { select: { name: true, school: { select: { name: true } } } },
        },
    });
    return toPublicReceipt(payment);
}

/**
 * Lecture publique. Un jeton invalide ne touche pas la base. Les paiements
 * sont sous FORCE RLS : seul le contexte système déclaré ici peut les lire,
 * et la fonction ne renvoie que la vue publique.
 */
export async function lookupPublicReceipt(token: string): Promise<PublicReceipt> {
    const paymentId = paymentIdFromReceiptToken(token);
    if (!paymentId) return { kind: "unknown" };
    try {
        return await runAsSystem("receipt-verify", () => loadPublicReceipt(paymentId));
    } catch (error) {
        logger.error("Vérification de reçu indisponible", error instanceof Error ? error : new Error(String(error)));
        return { kind: "unavailable" };
    }
}
