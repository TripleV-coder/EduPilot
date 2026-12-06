import { NextResponse } from "next/server";
import { z } from "zod";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { getClientIp } from "@/lib/security/client-ip";
import { createAuditLog } from "@/lib/security/audit-log";
import { checkCanSign, getClassSealStatus, signClassBulletins } from "@/lib/bulletins/signing";

const bodySchema = z.object({
    classId: z.string().min(1).max(100),
    periodId: z.string().min(1).max(100),
});

/**
 * GET /api/bulletins/sign?classId=&periodId= : où en est la signature des
 * bulletins de la classe, et si la personne connectée peut signer.
 */
export const GET = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const url = new URL(request.url);
        const classId = url.searchParams.get("classId");
        const periodId = url.searchParams.get("periodId");
        if (!classId || !periodId) return NextResponse.json({ error: "classId et periodId sont requis" }, { status: 400 });

        const status = await getClassSealStatus(schoolId, classId, periodId);
        if (!status.ok) return NextResponse.json({ error: status.error }, { status: status.status });

        const can = await checkCanSign(schoolId, classId, periodId, { id: context.session.user.id, role: context.session.user.role });
        const { entries, ...summary } = status.value;
        void entries;
        return NextResponse.json({
            ...summary,
            canSign: can.ok,
            via: can.ok ? can.value.authority.via : null,
            reason: can.ok ? null : can.error,
        });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STAFF"] },
);

/**
 * POST /api/bulletins/sign : « Signer les bulletins de la classe ». Refusé tant
 * que le conseil de classe n'est pas validé, et sans droit de signer (chef
 * d'établissement ou délégation pour cette période).
 */
export const POST = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const parsed = bodySchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: "Choisissez une classe et une période.", details: parsed.error.issues }, { status: 400 });

        const result = await signClassBulletins(schoolId, parsed.data.classId, parsed.data.periodId, {
            id: context.session.user.id,
            role: context.session.user.role,
            ip: getClientIp(request.headers),
        });
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

        await createAuditLog({
            userId: context.session.user.id,
            schoolId,
            action: "REPORT_CARDS_SIGNED",
            entity: "Class",
            entityId: parsed.data.classId,
            severity: "WARNING",
            newValues: {
                periodId: parsed.data.periodId,
                via: result.value.via,
                delegationId: result.value.delegationId,
                signed: result.value.signed,
                resigned: result.value.resigned,
                unchanged: result.value.unchanged,
            },
        });
        return NextResponse.json(result.value);
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STAFF"] },
);
