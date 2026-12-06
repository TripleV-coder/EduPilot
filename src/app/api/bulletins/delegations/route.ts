import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { DELEGATE_ROLES, grantDelegation, isChiefRole, listDelegations } from "@/lib/bulletins/delegations";

const grantSchema = z.object({
    delegateId: z.string().min(1).max(100),
    periodId: z.string().min(1).max(100),
});

/**
 * GET /api/bulletins/delegations : délégations de l'école (le chef voit tout,
 * une personne déléguée ne voit que les siennes) et personnel délégable.
 */
export const GET = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const chief = isChiefRole(context.session.user.role);
        const periodId = new URL(request.url).searchParams.get("periodId") ?? undefined;
        const delegations = await listDelegations(schoolId, {
            periodId,
            delegateId: chief ? undefined : context.session.user.id,
        });

        const candidates = chief
            ? await prisma.user.findMany({
                  where: {
                      isActive: true,
                      role: { in: [...DELEGATE_ROLES] },
                      id: { not: context.session.user.id },
                      OR: [{ schoolId }, { teacherProfile: { schoolId } }],
                  },
                  orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
                  select: { id: true, firstName: true, lastName: true, role: true },
                  take: 500,
              })
            : [];

        return NextResponse.json({
            delegations,
            candidates: candidates.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`.trim(), role: u.role })),
        });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STAFF"] },
);

/** POST /api/bulletins/delegations : le chef d'établissement délègue la signature pour une période. */
export const POST = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const parsed = grantSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: "Choisissez une personne et une période.", details: parsed.error.issues }, { status: 400 });

        const result = await grantDelegation({
            schoolId,
            grantedById: context.session.user.id,
            delegateId: parsed.data.delegateId,
            periodId: parsed.data.periodId,
        });
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

        await createAuditLog({
            userId: context.session.user.id,
            schoolId,
            action: "REPORT_CARD_SIGNATURE_DELEGATION_GRANTED",
            entity: "SignatureDelegation",
            entityId: result.value.id,
            severity: "WARNING",
            newValues: { delegateId: parsed.data.delegateId, periodId: parsed.data.periodId },
        });
        return NextResponse.json({ id: result.value.id }, { status: 201 });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] },
);
