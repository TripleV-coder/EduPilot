import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { confirmTemplate } from "@/lib/bulletins/model/service";

/**
 * POST /api/bulletins/templates/[id]/confirm : « C'est bon ». La personne a regardé l'aperçu
 * rempli avec un vrai élève : chaque case est confirmée pour la mise en page actuelle et le
 * modèle devient PROUVÉ. Toute modification ultérieure d'une case le remet en brouillon.
 */
export const POST = createApiHandler(
    async (_request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        const { id } = await context.params;
        const result = await confirmTemplate(schoolId, id, context.session.user.id);
        if (!result.ok) return NextResponse.json({ error: result.error, details: result.details }, { status: result.status });
        await createAuditLog({
            userId: context.session.user.id,
            schoolId,
            action: "REPORT_CARD_TEMPLATE_CONFIRMED",
            entity: "BulletinTemplate",
            entityId: id,
            newValues: { status: result.value.status, provenBy: result.value.provenBy },
        });
        return NextResponse.json(result.value);
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] },
);
