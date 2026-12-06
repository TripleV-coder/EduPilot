import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { generateBulletinPdf } from "@/lib/bulletins/generate";
import { renderPdfToPng } from "@/lib/bulletins/model/read-pdf";
import { withComputeLimit } from "@/lib/bulletins/model/limits";

/**
 * GET /api/bulletins/templates/[id]/preview?studentId=&periodId= : aperçu (image) du modèle rempli
 * avec les notes d'un VRAI élève de l'école, même tant que le modèle est en brouillon. Ce n'est
 * jamais un bulletin remis à une famille : image seulement, non signée. Refus expliqué (422) si
 * une matière, une case ou une note manque.
 */
export const GET = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
        const { id } = await context.params;
        const { searchParams } = new URL(request.url);
        const studentId = searchParams.get("studentId");
        const periodId = searchParams.get("periodId");
        if (!studentId || !periodId) return NextResponse.json({ error: "Choisissez un élève et une période." }, { status: 400 });

        const result = await withComputeLimit(() => generateBulletinPdf(schoolId, studentId, periodId, { previewTemplateId: id }), 30_000);
        if (!result.ok) return NextResponse.json({ error: result.error, refusals: result.refusals.map((r) => r.message) }, { status: result.status });
        const { png } = await renderPdfToPng(result.pdf, 1.6);
        return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Preview-Warnings": encodeURIComponent(result.warnings.join(" | ")) } });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] },
);
