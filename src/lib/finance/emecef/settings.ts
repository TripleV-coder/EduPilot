import { randomUUID } from "node:crypto";
import type { Prisma, EmecefSettings } from "@prisma/client";
import type { Session } from "next-auth";
import prisma from "@/lib/prisma";
import { createAuditLog } from "@/lib/security/audit-log";
import { arePaymentSecretsAvailable, decryptPaymentSecret, encryptPaymentSecret, lastFour, PaymentSecretsUnavailableError } from "@/lib/payments/secret-box";
import { checkEmecefToken, decodeTokenExpiry, type EmecefCredentials } from "@/lib/finance/emecef/adapter";

/**
 * Raccordement e-MECeF d'une école (ADR-0015, même principe que le compte
 * FedaPay par école, ADR-0011) : IFU, jeton de la DGI chiffré et lié à l'école,
 * groupe de taxation. Le jeton ne sort jamais : ni réponse d'API, ni journal,
 * ni audit. Désactivé tant qu'aucun jeton n'est saisi.
 */
type Db = Prisma.TransactionClient | typeof prisma;

export const TAX_GROUPS = ["A", "B", "C", "D", "E", "F"] as const;

export class EmecefAdminError extends Error {
    constructor(readonly status: 400 | 404 | 503, message: string, readonly code: string) {
        super(message);
        this.name = "EmecefAdminError";
    }
}

export type ActiveCredentials =
    | { ok: true; credentials: EmecefCredentials; taxGroup: string; settingsId: string }
    | { ok: false; reason: "NOT_CONFIGURED" | "DISABLED" | "EXPIRED" | "SECRETS_UNAVAILABLE" | "UNREADABLE" };

/** Identifiants utilisables maintenant pour une école, ou la raison pour laquelle il n'y en a pas. */
export async function loadActiveEmecefCredentials(db: Db, schoolId: string): Promise<ActiveCredentials> {
    const settings = await db.emecefSettings.findUnique({ where: { schoolId } });
    if (!settings) return { ok: false, reason: "NOT_CONFIGURED" };
    if (!settings.enabled) return { ok: false, reason: "DISABLED" };
    if (settings.tokenExpiresAt && settings.tokenExpiresAt.getTime() <= Date.now()) return { ok: false, reason: "EXPIRED" };
    try {
        const token = decryptPaymentSecret(settings.tokenCiphertext, { schoolId: settings.schoolId, accountId: settings.id, field: "emecefToken" });
        if (!token) return { ok: false, reason: "UNREADABLE" };
        return { ok: true, credentials: { ifu: settings.ifu, token }, taxGroup: settings.taxGroup, settingsId: settings.id };
    } catch (error) {
        if (error instanceof PaymentSecretsUnavailableError) return { ok: false, reason: "SECRETS_UNAVAILABLE" };
        throw error;
    }
}

/** Vue publique : jamais de jeton, ni chiffré ni en clair. */
export function publicSettingsView(settings: EmecefSettings) {
    const expired = settings.tokenExpiresAt ? settings.tokenExpiresAt.getTime() <= Date.now() : false;
    return {
        schoolId: settings.schoolId,
        ifu: settings.ifu,
        taxGroup: settings.taxGroup,
        tokenLast4: settings.tokenLast4,
        tokenExpiresAt: settings.tokenExpiresAt,
        enabled: settings.enabled,
        expired,
        active: settings.enabled && !expired,
        lastCheckedAt: settings.lastCheckedAt,
        lastCheckResult: settings.lastCheckResult,
        updatedAt: settings.updatedAt,
    };
}

async function audit(session: Session, settings: EmecefSettings, action: string, extra: Record<string, unknown> = {}) {
    await createAuditLog({
        userId: session.user.id,
        action,
        entity: "EmecefSettings",
        entityId: settings.id,
        schoolId: settings.schoolId,
        // Jamais le jeton : IFU, groupe, 4 derniers caractères et état seulement
        newValues: { ifu: settings.ifu, taxGroup: settings.taxGroup, last4: settings.tokenLast4, enabled: settings.enabled, ...extra },
    });
}

export interface EmecefSettingsInput {
    ifu: string;
    token: string;
    taxGroup: string;
}

/** Enregistre (ou remplace) le jeton de l'école ; le raccordement devient actif. */
export async function saveEmecefSettings(session: Session, schoolId: string, input: EmecefSettingsInput): Promise<EmecefSettings> {
    const ifu = input.ifu.trim();
    const token = input.token.trim();
    const taxGroup = input.taxGroup.trim().toUpperCase();
    if (!/^[0-9]{13}$/.test(ifu)) throw new EmecefAdminError(400, "L'IFU doit comporter 13 chiffres.", "INVALID_IFU");
    if (!(TAX_GROUPS as readonly string[]).includes(taxGroup)) throw new EmecefAdminError(400, "Groupe de taxation invalide (A à F).", "INVALID_TAX_GROUP");
    if (token.length < 20 || token.length > 4000 || /\s/.test(token)) throw new EmecefAdminError(400, "Jeton illisible : recopiez-le tel que la DGI l'a délivré.", "INVALID_TOKEN");
    if (!arePaymentSecretsAvailable()) {
        throw new EmecefAdminError(503, "Le chiffrement des secrets n'est pas configuré sur cette installation.", "SECRETS_UNAVAILABLE");
    }

    const existing = await prisma.emecefSettings.findUnique({ where: { schoolId }, select: { id: true } });
    // Identifiant connu AVANT le chiffrement : il lie le jeton à ce raccordement
    const id = existing?.id ?? randomUUID();
    const sealed = encryptPaymentSecret(token, { schoolId, accountId: id, field: "emecefToken" });
    const data = {
        ifu,
        taxGroup,
        tokenCiphertext: sealed.ciphertext,
        encryptionKeyVersion: sealed.version,
        tokenLast4: lastFour(token),
        tokenExpiresAt: decodeTokenExpiry(token),
        enabled: true,
        lastCheckedAt: null,
        lastCheckResult: null,
    };
    const saved = existing
        ? await prisma.emecefSettings.update({ where: { schoolId }, data })
        : await prisma.emecefSettings.create({ data: { id, schoolId, createdById: session.user.id, ...data } });
    await audit(session, saved, existing ? "EMECEF_TOKEN_REPLACED" : "EMECEF_CONFIGURED", { expiresAt: saved.tokenExpiresAt?.toISOString() ?? null });
    return saved;
}

/** Désactive le raccordement : plus aucune facture demandée ; l'historique reste. */
export async function disableEmecef(session: Session, schoolId: string): Promise<EmecefSettings> {
    const existing = await prisma.emecefSettings.findUnique({ where: { schoolId } });
    if (!existing) throw new EmecefAdminError(404, "Aucun raccordement e-MECeF pour cet établissement.", "NOT_CONFIGURED");
    const disabled = await prisma.emecefSettings.update({ where: { schoolId }, data: { enabled: false } });
    await audit(session, disabled, "EMECEF_DISABLED");
    return disabled;
}

/** Interroge la DGI avec le jeton de l'école (lecture seule) et retient le résultat. */
export async function testEmecefToken(session: Session, schoolId: string): Promise<{ settings: EmecefSettings; result: "valid" | "invalid" | "unreachable" }> {
    const loaded = await loadActiveEmecefCredentials(prisma, schoolId);
    if (!loaded.ok) {
        const message = loaded.reason === "NOT_CONFIGURED" ? "Aucun raccordement e-MECeF enregistré." : "Le raccordement n'est pas utilisable : remplacez le jeton.";
        throw new EmecefAdminError(loaded.reason === "NOT_CONFIGURED" ? 404 : 400, message, loaded.reason);
    }
    const result = await checkEmecefToken(loaded.credentials);
    const settings = await prisma.emecefSettings.update({
        where: { schoolId },
        data: { lastCheckedAt: new Date(), lastCheckResult: result },
    });
    await audit(session, settings, "EMECEF_TOKEN_TESTED", { result });
    return { settings, result };
}
