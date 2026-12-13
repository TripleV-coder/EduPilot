import { NextResponse } from "next/server";
import { createApiHandler, clientInputError } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { MAX_TEMPLATE_BYTES } from "@/lib/bulletins/model/ingest";
import { coverage, createTemplate, listTemplates, loadSubjects, parseScope } from "@/lib/bulletins/model/service";

const CHIEF_ROLES = ["SCHOOL_ADMIN", "DIRECTOR"];

/** GET /api/bulletins/templates : modèles de l'école, et pour chaque niveau (et série) le modèle utilisé ou « bulletin standard ». */
export const GET = createApiHandler(
    async (_request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        const [{ templates, levels }, lines, subjects] = await Promise.all([listTemplates(schoolId), coverage(schoolId), loadSubjects(schoolId)]);
        return NextResponse.json({
            templates: templates.map(({ layout, ...rest }) => ({ ...rest, rowCount: layout.rows.length })),
            levels,
            coverage: lines,
            subjects,
        });
    },
    { allowedRoles: CHIEF_ROLES },
);

/**
 * POST /api/bulletins/templates : dépôt d'un modèle (PDF, image ou scan, vierge ou déjà rempli).
 * Champs : file, name, scope (JSON : cycles, classLevelIds, series, allowBothSecondary).
 * Le fichier est lu sur le serveur de l'école ; type contrôlé par ses premiers octets.
 */
export const POST = createApiHandler(
    async (request, context) => {
        try {
            const schoolId = getActiveSchoolId(context.session);
            if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
            const form = await request.formData();
            const file = form.get("file");
            if (!(file instanceof File)) return NextResponse.json({ error: "Aucun fichier fourni." }, { status: 400 });
            const name = String(form.get("name") ?? "").trim() || file.name.replace(/\.[^.]+$/, "");

            let scope = undefined;
            const rawScope = form.get("scope");
            if (typeof rawScope === "string" && rawScope.length > 0) {
                const parsed = parseScope(JSON.parse(rawScope));
                if (!parsed.success) return NextResponse.json({ error: "Classes couvertes invalides." }, { status: 400 });
                scope = parsed.data;
            }

            const result = await createTemplate({ schoolId, userId: context.session.user.id, name, data: new Uint8Array(await file.arrayBuffer()), originalName: file.name, scope });
            if (!result.ok) return NextResponse.json({ error: result.error, details: result.details }, { status: result.status });

            await createAuditLog({
                userId: context.session.user.id,
                schoolId,
                action: "REPORT_CARD_TEMPLATE_DEPOSITED",
                entity: "BulletinTemplate",
                entityId: result.value.id,
                newValues: { name: result.value.name, sourceKind: result.value.sourceKind, size: file.size, status: result.value.status },
            });
            return NextResponse.json(result.value, { status: 201 });
        } catch (error) {
            const badInput = clientInputError(error);
            if (badInput) return badInput;
            if (error instanceof SyntaxError) return NextResponse.json({ error: "Classes couvertes invalides." }, { status: 400 });
            throw error;
        }
    },
    { allowedRoles: CHIEF_ROLES, maxBodyBytes: MAX_TEMPLATE_BYTES + 512 * 1024 },
);
