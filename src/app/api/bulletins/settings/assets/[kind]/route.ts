import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { ASSET_KINDS, readAsset, type AssetKind } from "@/lib/bulletins/settings";

/**
 * GET /api/bulletins/settings/assets/[kind] : image de signature ou de cachet de
 * L'ÉCOLE ACTIVE (jamais d'une autre), pour l'affichage des bulletins signés.
 */
export const GET = createApiHandler(
    async (_request, context) => {
        const { kind } = await context.params;
        if (!(ASSET_KINDS as readonly string[]).includes(kind)) {
            return NextResponse.json({ error: "Image inconnue" }, { status: 404 });
        }
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const asset = await readAsset(schoolId, kind as AssetKind);
        if (!asset) return NextResponse.json({ error: "Aucune image déposée" }, { status: 404 });

        return new NextResponse(new Uint8Array(asset.data), {
            headers: {
                "Content-Type": asset.mime,
                "Content-Length": String(asset.data.length),
                "Cache-Control": "private, no-store",
            },
        });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STAFF", "PARENT", "STUDENT"] },
);
