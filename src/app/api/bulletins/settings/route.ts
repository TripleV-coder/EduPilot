import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { validateDesignInput } from "@/lib/bulletins/design";
import { loadDesign, loadSettingsRow, saveSettings } from "@/lib/bulletins/settings";
import prisma from "@/lib/prisma";

const CHIEF_ROLES = ["SCHOOL_ADMIN", "DIRECTOR"];

async function view(schoolId: string) {
    const [row, design, school] = await Promise.all([
        loadSettingsRow(schoolId),
        loadDesign(schoolId),
        prisma.school.findUnique({ where: { id: schoolId }, select: { level: true } }),
    ]);
    return {
        design,
        // Niveau de l'école : défauts de l'aperçu (en-tête ministériel, colonnes du primaire)
        schoolLevel: school?.level ?? null,
        hasSignatureImage: Boolean(row?.signatureFile),
        hasStampImage: Boolean(row?.stampFile),
        updatedAt: row?.updatedAt?.toISOString() ?? null,
    };
}

/** GET /api/bulletins/settings : réglages du bulletin de l'école active (chef d'établissement). */
export const GET = createApiHandler(
    async (_request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        return NextResponse.json(await view(schoolId));
    },
    { allowedRoles: CHIEF_ROLES },
);

/** PUT /api/bulletins/settings : modèle, couleurs, en-tête, colonnes, appréciations, pied de page. */
export const PUT = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const parsed = validateDesignInput(await request.json().catch(() => null));
        if (!parsed.success) {
            return NextResponse.json({ error: "Réglages invalides", details: parsed.error.issues }, { status: 400 });
        }

        const before = await view(schoolId);
        await saveSettings(schoolId, context.session.user.id, parsed.data);
        const after = await view(schoolId);

        await createAuditLog({
            userId: context.session.user.id,
            schoolId,
            action: "REPORT_CARD_SETTINGS_UPDATED",
            entity: "ReportCardSettings",
            entityId: schoolId,
            oldValues: { design: before.design },
            newValues: { design: after.design },
        });
        return NextResponse.json(after);
    },
    { allowedRoles: CHIEF_ROLES },
);
