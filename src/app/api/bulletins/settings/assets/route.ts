import { NextResponse } from "next/server";
import { createApiHandler, clientInputError } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { ASSET_KINDS, MAX_ASSET_BYTES, saveAsset, type AssetKind } from "@/lib/bulletins/settings";

/**
 * POST /api/bulletins/settings/assets : dépôt (ou remplacement) de l'image de
 * signature du chef d'établissement et du cachet de l'école. Champs : kind
 * (« signature » ou « stamp ») et file. L'ancien fichier reste archivé.
 */
export const POST = createApiHandler(
    async (request, context) => {
        try {
            const schoolId = getActiveSchoolId(context.session);
            if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

            const form = await request.formData();
            const kind = String(form.get("kind") ?? "");
            const file = form.get("file");
            if (!(ASSET_KINDS as readonly string[]).includes(kind)) {
                return NextResponse.json({ error: "Choisissez la signature ou le cachet." }, { status: 400 });
            }
            if (!(file instanceof File)) return NextResponse.json({ error: "Aucun fichier fourni." }, { status: 400 });

            const result = await saveAsset({
                schoolId,
                userId: context.session.user.id,
                kind: kind as AssetKind,
                data: Buffer.from(await file.arrayBuffer()),
                originalName: file.name,
            });
            if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

            await createAuditLog({
                userId: context.session.user.id,
                schoolId,
                action: kind === "signature" ? "REPORT_CARD_SIGNATURE_IMAGE_DEPOSITED" : "REPORT_CARD_STAMP_DEPOSITED",
                entity: "ReportCardSettings",
                entityId: schoolId,
                newValues: { kind, size: file.size },
            });
            return NextResponse.json({ success: true, kind }, { status: 201 });
        } catch (error) {
            const badInput = clientInputError(error);
            if (badInput) return badInput;
            throw error;
        }
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"], maxBodyBytes: MAX_ASSET_BYTES + 256 * 1024 },
);
