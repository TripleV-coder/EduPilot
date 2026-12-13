import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { loadSettingsRow } from "@/lib/bulletins/settings";

/**
 * GET /api/bulletins/settings : images déposées (signature, cachet) de l'école active.
 * L'apparence du bulletin n'est plus un réglage : c'est le modèle déposé (/api/bulletins/templates).
 */
export const GET = createApiHandler(
    async (_request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        const row = await loadSettingsRow(schoolId);
        return NextResponse.json({
            hasSignatureImage: Boolean(row?.signatureFile),
            hasStampImage: Boolean(row?.stampFile),
            updatedAt: row?.updatedAt?.toISOString() ?? null,
        });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] },
);
