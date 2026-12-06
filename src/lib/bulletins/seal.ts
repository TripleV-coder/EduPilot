/**
 * Scellé d'un bulletin signé : empreinte du contenu et jeton du code QR.
 *
 * L'empreinte couvre exactement ce qui est imprimé sur le bulletin, jamais les champs volatils.
 * Toute modification d'une note produit une empreinte différente : le bulletin
 * signé est alors détecté comme « modifié depuis la signature » et se re-signe.
 *
 * Le jeton du code QR = identifiant de signature + marque HMAC. Il ne contient
 * aucune donnée personnelle : la page publique ne montre que l'établissement, la
 * classe, la période, le signataire et l'état du scellé.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { computeContentHash } from "@/lib/signatures/signature";
import { resolveSecret } from "@/lib/security/derived-secrets";
import { printedContent, toPrintable, type BulletinSource } from "./model/printable";

type Env = Record<string, string | undefined>;

/** Bulletin calculé (voir build-bulletin) : seul ce qui est imprimé en est retenu. */
export type SealableBulletin = BulletinSource;

/** Identifiant du document signé : un bulletin = un élève pour une période. */
export function bulletinDocId(studentId: string, periodId: string): string {
    return `${studentId}:${periodId}`;
}

/**
 * Contenu canonique scellé : EXACTEMENT ce que le bulletin imprime (coefficient, MI,
 * devoirs, moyenne de chaque matière ; moyenne générale, rang, effectif, moyenne
 * annuelle). Aucun champ volatil, aucune identité d'élève (elle est dans l'identifiant
 * du document), et rien qui ne soit imprimé : appréciations, décision du conseil et vie
 * scolaire ne changent plus l'empreinte.
 */
export function bulletinSealPayload(bulletin: SealableBulletin, templateRef = "standard") {
    // Version 2 du scellé : ce qui est imprimé + le modèle utilisé (identifiant et empreinte de sa mise en page)
    return { ...printedContent(toPrintable(bulletin)), template: templateRef };
}

/** Empreinte SHA-256 du bulletin (même mécanique que les autres documents signés). */
export function computeBulletinHash(studentId: string, periodId: string, payload: ReturnType<typeof bulletinSealPayload>): string {
    return computeContentHash("REPORT_CARD", bulletinDocId(studentId, periodId), payload);
}

const DEVELOPMENT_KEY = "edupilot-development-only-bulletin-verification-key";

function verificationKey(env: Env): string {
    const key = resolveSecret("bulletin-verify", env);
    if (key) return key;
    if (env.NODE_ENV === "production") {
        throw new Error("Clé de vérification des bulletins indisponible : définir NEXTAUTH_SECRET (ou BULLETIN_VERIFY_KEY).");
    }
    return DEVELOPMENT_KEY;
}

function mac(signatureId: string, env: Env): string {
    return createHmac("sha256", verificationKey(env)).update(`bulletin:${signatureId}`).digest("base64url").slice(0, 32);
}

/** Jeton du code QR : `<identifiant de signature>.<marque>`. */
export function signVerificationToken(signatureId: string, env: Env = process.env): string {
    return `${signatureId}.${mac(signatureId, env)}`;
}

/** Identifiant de signature si la marque est authentique, sinon null. */
export function parseVerificationToken(token: string | null | undefined, env: Env = process.env): string | null {
    if (!token || token.length > 200) return null;
    const dot = token.lastIndexOf(".");
    if (dot <= 0 || dot === token.length - 1) return null;
    const id = token.slice(0, dot);
    const given = token.slice(dot + 1);
    if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
    const expected = mac(id, env);
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return id;
}

/** Adresse relative de la page publique de vérification. */
export function verificationPath(signatureId: string, env: Env = process.env): string {
    return `/verification/bulletin/${signVerificationToken(signatureId, env)}`;
}
