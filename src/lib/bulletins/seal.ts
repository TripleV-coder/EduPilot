/**
 * Scellé d'un bulletin signé : empreinte du contenu et jeton du code QR.
 *
 * L'empreinte couvre ce qui engage l'école (notes, moyennes, rang, appréciations,
 * décision du conseil, vie scolaire), jamais les champs volatils (date d'édition).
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

type Env = Record<string, string | undefined>;

interface SealGrade {
    title?: string | null;
    value?: number | null;
    maxGrade?: number | null;
    status?: string | null;
    isAbsent?: boolean;
    isExcused?: boolean;
}

interface SealSubject {
    subjectId: string;
    coefficient?: number | null;
    average?: number | null;
    interroAverage?: number | null;
    appreciation?: string | null;
    grades?: SealGrade[];
}

/** Sous-ensemble du bulletin dont le contenu est scellé. */
export interface SealableBulletin {
    subjects: SealSubject[];
    generalAverage?: number | null;
    rank?: string | number | null;
    classSize?: number | null;
    appreciation?: string | null;
    councilValidated?: boolean;
    councilDecision?: string | null;
    annual?: { average: number | null; rank: number | null; isProvisional?: boolean } | null;
    promotionRank?: number | null;
    vieScolaire?: { absences: number; lates: number; excused: number; incidents: number } | null;
}

/** Identifiant du document signé : un bulletin = un élève pour une période. */
export function bulletinDocId(studentId: string, periodId: string): string {
    return `${studentId}:${periodId}`;
}

/** Contenu canonique scellé (aucun champ volatil, aucune identité d'élève). */
export function bulletinSealPayload(bulletin: SealableBulletin) {
    return {
        subjects: [...bulletin.subjects]
            .sort((a, b) => a.subjectId.localeCompare(b.subjectId))
            .map((s) => ({
                subjectId: s.subjectId,
                coefficient: s.coefficient ?? null,
                average: s.average ?? null,
                interroAverage: s.interroAverage ?? null,
                appreciation: s.appreciation ?? null,
                grades: (s.grades ?? []).map((g) => ({
                    title: g.title ?? null,
                    value: g.value ?? null,
                    maxGrade: g.maxGrade ?? null,
                    status: g.status ?? null,
                    isAbsent: g.isAbsent ?? false,
                    isExcused: g.isExcused ?? false,
                })),
            })),
        generalAverage: bulletin.generalAverage ?? null,
        rank: bulletin.rank === undefined || bulletin.rank === null ? null : String(bulletin.rank),
        classSize: bulletin.classSize ?? null,
        appreciation: bulletin.appreciation ?? null,
        councilValidated: bulletin.councilValidated ?? false,
        councilDecision: bulletin.councilDecision ?? null,
        annual: bulletin.annual
            ? { average: bulletin.annual.average ?? null, rank: bulletin.annual.rank ?? null, isProvisional: bulletin.annual.isProvisional ?? false }
            : null,
        promotionRank: bulletin.promotionRank ?? null,
        vieScolaire: bulletin.vieScolaire
            ? {
                  absences: bulletin.vieScolaire.absences,
                  lates: bulletin.vieScolaire.lates,
                  excused: bulletin.vieScolaire.excused,
                  incidents: bulletin.vieScolaire.incidents,
              }
            : null,
    };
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
