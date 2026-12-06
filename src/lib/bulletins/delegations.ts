/**
 * Délégation de signature des bulletins.
 *
 * Le chef d'établissement (DIRECTOR / SCHOOL_ADMIN) accorde à un censeur ou
 * directeur des études le droit de signer les bulletins pour UNE période
 * scolaire précise. La délégation est révocable à tout moment ; elle n'est
 * jamais effacée (qui, quand, pour quelle période).
 */
import prisma from "@/lib/prisma";
import { roleSatisfies } from "@/lib/rbac/permissions";

/** Fonctions qui peuvent recevoir une délégation (personnel de l'école). */
export const DELEGATE_ROLES = ["DIRECTOR", "SCHOOL_ADMIN", "STAFF", "TEACHER"] as const;

/** Le chef d'établissement signe sans délégation. */
export function isChiefRole(role: string | null | undefined): boolean {
    return roleSatisfies(role, ["SCHOOL_ADMIN", "DIRECTOR"]);
}

export type SigningAuthority =
    | { allowed: true; via: "CHIEF"; delegationId: null }
    | { allowed: true; via: "DELEGATE"; delegationId: string }
    | { allowed: false; reason: string };

/**
 * Qui peut signer les bulletins de cette école pour cette période :
 * le chef, ou une personne qui détient une délégation ACTIVE pour CETTE période.
 */
export async function resolveSigningAuthority(input: {
    schoolId: string;
    userId: string;
    role: string | null | undefined;
    periodId: string;
}): Promise<SigningAuthority> {
    if (isChiefRole(input.role)) return { allowed: true, via: "CHIEF", delegationId: null };
    const delegation = await prisma.signatureDelegation.findFirst({
        where: { schoolId: input.schoolId, delegateId: input.userId, periodId: input.periodId, revokedAt: null },
        select: { id: true },
    });
    if (delegation) return { allowed: true, via: "DELEGATE", delegationId: delegation.id };
    return {
        allowed: false,
        reason: "Seul le chef d'établissement signe les bulletins, ou une personne à qui il a délégué la signature pour cette période.",
    };
}

export type DelegationResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

export async function grantDelegation(input: {
    schoolId: string;
    grantedById: string;
    delegateId: string;
    periodId: string;
}): Promise<DelegationResult<{ id: string }>> {
    if (input.delegateId === input.grantedById) {
        return { ok: false, status: 400, error: "Le chef d'établissement signe sans délégation." };
    }
    const period = await prisma.period.findFirst({
        where: { id: input.periodId, academicYear: { schoolId: input.schoolId } },
        select: { id: true },
    });
    if (!period) return { ok: false, status: 404, error: "Période introuvable dans cet établissement." };

    const delegate = await prisma.user.findFirst({
        where: {
            id: input.delegateId,
            isActive: true,
            role: { in: [...DELEGATE_ROLES] },
            OR: [{ schoolId: input.schoolId }, { teacherProfile: { schoolId: input.schoolId } }],
        },
        select: { id: true },
    });
    if (!delegate) {
        return { ok: false, status: 404, error: "Cette personne ne fait pas partie du personnel de l'établissement." };
    }

    const existing = await prisma.signatureDelegation.findFirst({
        where: { schoolId: input.schoolId, delegateId: input.delegateId, periodId: input.periodId, revokedAt: null },
        select: { id: true },
    });
    if (existing) return { ok: false, status: 409, error: "Cette personne a déjà la délégation pour cette période." };

    const created = await prisma.signatureDelegation.create({
        data: {
            schoolId: input.schoolId,
            delegateId: input.delegateId,
            periodId: input.periodId,
            grantedById: input.grantedById,
        },
        select: { id: true },
    });
    return { ok: true, value: created };
}

export async function revokeDelegation(input: {
    schoolId: string;
    delegationId: string;
    revokedById: string;
}): Promise<DelegationResult<{ id: string; alreadyRevoked: boolean }>> {
    const delegation = await prisma.signatureDelegation.findFirst({
        where: { id: input.delegationId, schoolId: input.schoolId },
        select: { id: true, revokedAt: true },
    });
    if (!delegation) return { ok: false, status: 404, error: "Délégation introuvable." };
    if (delegation.revokedAt) return { ok: true, value: { id: delegation.id, alreadyRevoked: true } };
    await prisma.signatureDelegation.updateMany({
        where: { id: delegation.id, schoolId: input.schoolId, revokedAt: null },
        data: { revokedAt: new Date(), revokedById: input.revokedById },
    });
    return { ok: true, value: { id: delegation.id, alreadyRevoked: false } };
}

/** Délégations de l'école (actives en premier), avec noms lisibles. */
export async function listDelegations(schoolId: string, filter: { delegateId?: string; periodId?: string } = {}) {
    const rows = await prisma.signatureDelegation.findMany({
        where: { schoolId, ...(filter.delegateId ? { delegateId: filter.delegateId } : {}), ...(filter.periodId ? { periodId: filter.periodId } : {}) },
        orderBy: [{ revokedAt: { sort: "asc", nulls: "first" } }, { grantedAt: "desc" }],
        select: {
            id: true,
            periodId: true,
            grantedAt: true,
            revokedAt: true,
            delegate: { select: { id: true, firstName: true, lastName: true, role: true } },
            grantedBy: { select: { firstName: true, lastName: true } },
            period: { select: { name: true, academicYear: { select: { name: true } } } },
        },
    });
    return rows.map((row) => ({
        id: row.id,
        periodId: row.periodId,
        periodName: row.period.name,
        academicYear: row.period.academicYear.name,
        delegateId: row.delegate.id,
        delegateName: `${row.delegate.firstName} ${row.delegate.lastName}`.trim(),
        delegateRole: row.delegate.role,
        grantedByName: `${row.grantedBy.firstName} ${row.grantedBy.lastName}`.trim(),
        grantedAt: row.grantedAt.toISOString(),
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
        active: row.revokedAt === null,
    }));
}
