import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { canAccessSchool, getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { PLATFORM_REFUSAL } from "@/lib/security/platform-scope";

/**
 * École d'une vue ou d'une opération propre à un établissement (S6, étendu le
 * 2026-10-18 aux listes d'élèves).
 *
 * Le super-administrateur (opérateur de la plateforme) n'a accès à AUCUNE école
 * depuis SEC-04 tranche B (2026-12-13) : chaque tentative est refusée (403
 * PLATFORM_OPERATOR) et journalisée sous `audit.action` (utilisateur,
 * opération, motif ; aucune donnée métier ni secret).
 * Les autres rôles gardent leur périmètre habituel (école active, ou école
 * accessible demandée explicitement).
 *
 * Les vues réellement globales (console racine) ne passent pas par ici.
 */

export type SchoolScope =
    | { ok: true; schoolId: string }
    | { ok: false; response: NextResponse };

export type SchoolScopeAudit = { action: string; entity: string };

const denial = (status: number, code: string, error: string) => NextResponse.json({ error, code }, { status });


async function auditSuperAdmin(
    session: Session,
    audit: SchoolScopeAudit,
    operation: string,
    outcome: "GRANTED" | "DENIED",
    schoolId: string | null,
    reason?: string,
) {
    await createAuditLog({
        userId: session.user.id,
        action: audit.action,
        entity: audit.entity,
        // Refus : l'école peut ne pas exister (clé étrangère), seul le motif est gardé
        schoolId: outcome === "GRANTED" ? schoolId : null,
        newValues: { operation, outcome, ...(reason ? { reason } : {}) },
        severity: outcome === "GRANTED" ? "INFO" : "WARNING",
    });
}

/**
 * École sur laquelle porte l'opération `operation` (ex. « students:list »).
 * `requestedSchoolId` : identifiant fourni par le client (requête ou corps), s'il y en a un.
 */
export async function resolveSchoolScope(
    session: Session,
    requestedSchoolId: string | null | undefined,
    operation: string,
    audit: SchoolScopeAudit,
    requiredMessage: string,
): Promise<SchoolScope> {
    const requested = typeof requestedSchoolId === "string" && requestedSchoolId.trim() ? requestedSchoolId.trim() : null;
    const activeSchoolId = getActiveSchoolId(session) ?? null;

    // Type b (SEC-04 tranche B) : chemin normal des rôles d'école ; le SUPER_ADMIN est refusé plus bas
    if (session.user.role !== "SUPER_ADMIN") {
        const schoolId = requested ?? activeSchoolId;
        if (!schoolId) return { ok: false, response: denial(403, "NO_SCHOOL", "Aucun établissement associé à ce compte") };
        if (!canAccessSchool(session, schoolId)) {
            return { ok: false, response: denial(403, "SCHOOL_FORBIDDEN", "Accès refusé : établissement hors périmètre autorisé.") };
        }
        return { ok: true, schoolId };
    }

    // Opérateur de la plateforme (SEC-04 tranche B) : aucune école, refus journalisé. Le mode assistance
    // tracé (tranche C) sera la seule exception.
    await auditSuperAdmin(session, audit, operation, "DENIED", null, "PLATFORM_OPERATOR");
    void requiredMessage;
    return { ok: false, response: denial(403, "PLATFORM_OPERATOR", PLATFORM_REFUSAL) };
}

/**
 * Élément existant d'une école donnée : le super-administrateur ne peut y
 * accéder que dans l'école sélectionnée. Renvoie la réponse de refus, ou null.
 * Les autres rôles sont contrôlés par les routes elles-mêmes, inchangé.
 */
export async function superAdminTargetOutOfSchoolScope(
    session: Session,
    targetSchoolId: string,
    operation: string,
    audit: SchoolScopeAudit,
    requiredMessage: string,
): Promise<NextResponse | null> {
    if (session.user.role !== "SUPER_ADMIN") return null;
    // Opérateur de la plateforme : toujours refusé (SEC-04 tranche B)
    const scope = await resolveSchoolScope(session, null, operation, audit, requiredMessage);
    if (!scope.ok) return scope.response;
    if (scope.schoolId !== targetSchoolId) return denyTargetOtherSchool(session, operation, audit);
    return null;
}

/** Refus journalisé : l'élément appartient à une autre école que celle sélectionnée. */
export async function denyTargetOtherSchool(session: Session, operation: string, audit: SchoolScopeAudit): Promise<NextResponse> {
    await auditSuperAdmin(session, audit, operation, "DENIED", null, "TARGET_OTHER_SCHOOL");
    return denial(403, "SCHOOL_MISMATCH", "Cet élément appartient à un autre établissement que celui sélectionné.");
}
