import { NextResponse } from "next/server";
import sharp from "sharp";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { getTemplate, readTemplateFile } from "@/lib/bulletins/model/service";
import { renderPdfToPng } from "@/lib/bulletins/model/read-pdf";
import { withComputeLimit } from "@/lib/bulletins/model/limits";

/**
 * GET /api/bulletins/templates/[id]/page : la page du modèle déposé, en image (fond de l'aperçu
 * où se placent les cases colorées). Rendue sur le serveur : aucun lecteur PDF dans le navigateur.
 */
export const GET = createApiHandler(
    async (_request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        const { id } = await context.params;
        const found = await getTemplate(schoolId, id);
        if (!found) return NextResponse.json({ error: "Modèle introuvable" }, { status: 404 });
        const file = await readTemplateFile(schoolId, found.row);
        if (!file) return NextResponse.json({ error: "Fichier du modèle introuvable" }, { status: 404 });

        const png =
            found.row.sourceKind === "PDF"
                ? (await withComputeLimit(() => renderPdfToPng(new Uint8Array(file.data), 1.6), 30_000)).png
                : await sharp(file.data).rotate().flatten({ background: "#ffffff" }).resize({ width: 1000, withoutEnlargement: true }).png().toBuffer();
        return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store" } });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] },
);
