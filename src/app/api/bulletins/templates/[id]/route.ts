import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { archiveTemplate, getTemplate, loadSubjects, patchSchema, updateTemplate } from "@/lib/bulletins/model/service";
import prisma from "@/lib/prisma";
import { cycleOfLevel } from "@/lib/bulletins/build-bulletin";
import { coveredLevelIdsOf } from "@/lib/bulletins/model/targets";

const CHIEF_ROLES = ["SCHOOL_ADMIN", "DIRECTOR"];

/** GET /api/bulletins/templates/[id] : un modèle de l'école active, ses contrôles, et de vrais élèves pour l'aperçu. */
export const GET = createApiHandler(
    async (_request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        const { id } = await context.params;
        const found = await getTemplate(schoolId, id);
        if (!found) return NextResponse.json({ error: "Modèle introuvable" }, { status: 404 });

        // Élèves réels des classes couvertes (aperçu) et périodes de l'école
        const levelIds = coveredLevelIdsOf(found.view.scope, found.levels);
        const [enrollments, periods, subjects] = await Promise.all([
            prisma.enrollment.findMany({
                where: { status: "ACTIVE", deletedAt: null, class: { schoolId, deletedAt: null, classLevelId: { in: levelIds } } },
                select: { studentId: true, class: { select: { name: true, classLevel: { select: { level: true, code: true } } } }, student: { select: { user: { select: { firstName: true, lastName: true } } } } },
                orderBy: { enrolledAt: "desc" },
                take: 40,
            }),
            prisma.period.findMany({ where: { academicYear: { schoolId } }, select: { id: true, name: true, academicYear: { select: { name: true, isCurrent: true } } }, orderBy: [{ startDate: "desc" }], take: 12 }),
            loadSubjects(schoolId),
        ]);
        return NextResponse.json({
            ...found.view,
            subjects,
            previewStudents: enrollments.map((e) => ({ id: e.studentId, name: `${e.student.user.lastName} ${e.student.user.firstName}`, className: e.class.name, cycle: cycleOfLevel({ level: e.class.classLevel.level, code: e.class.classLevel.code }) })),
            periods: periods.map((p) => ({ id: p.id, name: `${p.name} (${p.academicYear.name})`, current: p.academicYear.isCurrent })),
        });
    },
    { allowedRoles: CHIEF_ROLES },
);

/** PATCH /api/bulletins/templates/[id] : nom, classes couvertes, case déplacée, rôle d'une colonne, matière d'une ligne. */
export const PATCH = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        const { id } = await context.params;
        const parsed = patchSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: "Modification invalide", details: parsed.error.issues }, { status: 400 });
        const result = await updateTemplate(schoolId, id, context.session.user.id, parsed.data);
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
        await createAuditLog({
            userId: context.session.user.id,
            schoolId,
            action: "REPORT_CARD_TEMPLATE_UPDATED",
            entity: "BulletinTemplate",
            entityId: id,
            newValues: { fields: Object.keys(parsed.data), status: result.value.status },
        });
        return NextResponse.json(result.value);
    },
    { allowedRoles: CHIEF_ROLES },
);

/** DELETE /api/bulletins/templates/[id] : archivage (rien n'est effacé). */
export const DELETE = createApiHandler(
    async (_request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        const { id } = await context.params;
        const result = await archiveTemplate(schoolId, id, context.session.user.id);
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
        await createAuditLog({ userId: context.session.user.id, schoolId, action: "REPORT_CARD_TEMPLATE_ARCHIVED", entity: "BulletinTemplate", entityId: id });
        return NextResponse.json({ success: true });
    },
    { allowedRoles: CHIEF_ROLES },
);
