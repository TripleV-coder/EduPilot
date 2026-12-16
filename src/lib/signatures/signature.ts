/**
 * Signature électronique simple — helpers purs testés.
 *
 * `contentHash` scelle le document au moment de la signature : toute modification
 * ultérieure du document produit un hash différent, rendant l'altération détectable.
 * On ne vise PAS une signature qualifiée eIDAS (pas de PKI).
 */
import { resolveSecret } from "@/lib/security/derived-secrets";
import { createHash } from "crypto";
import { roleSatisfies } from "@/lib/rbac/permissions";
import type { SignableDocType } from "@prisma/client";

/** Sérialisation canonique (clés triées) → hash reproductible quel que soit l'ordre. */
export function stableStringify(value: unknown): string {
    if (value === null || typeof value !== "object") {
        return JSON.stringify(value) ?? "null";
    }
    if (Array.isArray(value)) {
        return `[${value.map(stableStringify).join(",")}]`;
    }
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/** Empreinte SHA-256 (hex) du document signé. */
export function computeContentHash(docType: string, docId: string, payload: unknown): string {
    return createHash("sha256")
        .update(`${docType}:${docId}:${stableStringify(payload)}`)
        .digest("hex");
}

/** Hache une IP (RGPD : on ne stocke jamais l'IP en clair). */
export function hashIp(ip: string, salt = ""): string {
    return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

/** Sel de développement : jamais utilisé en production. */
const DEVELOPMENT_SALT = "edupilot-development-only-signature-salt";

/**
 * Sel du hachage des IP (audit L4). Le repli codé « edupilot » rendait les
 * hachages prévisibles : SIGNATURE_SALT est désormais exigé en production
 * (ici et dans la validation de démarrage, lib/env.ts).
 */
export function getSignatureSalt(env: Record<string, string | undefined> = process.env): string {
    // SIGNATURE_SALT si défini, sinon dérivé de NEXTAUTH_SECRET (lib/security/derived-secrets.ts)
    const salt = resolveSecret("signature-salt", env);
    if (salt) return salt;
    if (env.NODE_ENV === "production") {
        throw new Error("Sel des signatures indisponible : définir NEXTAUTH_SECRET (ou SIGNATURE_SALT).");
    }
    return DEVELOPMENT_SALT;
}

const DIRECTION_ROLES = ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR"] as const;

/** Direction de l'école (NETWORK_ADMIN hérite), sans le personnel signataire. */
export function isDirectionRole(role: string | null | undefined): boolean {
    return roleSatisfies(role, DIRECTION_ROLES);
}

/**
 * Qui peut signer quel type de document :
 *  - bulletins / certificats → direction (NETWORK_ADMIN hérite) ;
 *  - autorisation parentale → le parent de l'élève inscrit ;
 *  - contrat du personnel → direction et toute personne concernée ; la route
 *    vérifie ensuite que le contrat appartient bien à ce membre du personnel.
 */
export function canSignDocType(
    role: string | null | undefined,
    docType: SignableDocType,
): boolean {
    if (docType === "PARENT_AUTHORIZATION") return role === "PARENT";
    if (docType === "STAFF_CONTRACT") {
        return role === "STAFF" || isDirectionRole(role) || roleSatisfies(role, ["TEACHER", "ACCOUNTANT"] as const);
    }
    return isDirectionRole(role);
}
