/**
 * Images du bulletin d'une école (signature du chef d'établissement, cachet).
 *
 * Depuis le 2026-12-07 le bulletin est le modèle déposé par l'école (model/service.ts) : les anciens
 * réglages d'apparence (modèle maison, couleurs, colonnes, en-tête) ne sont plus lus.
 *
 * Les images sont stockées comme les autres fichiers de l'application (en
 * base, `StoredFile`) ; un remplacement garde l'ancien fichier (archivage) et
 * ne change que la référence dans les réglages.
 */
import prisma from "@/lib/prisma";
import { randomId } from "@/lib/utils/random-id";
import { findStoredFile, saveUploadedFile } from "@/lib/storage/stored-files";

export const ASSET_KINDS = ["signature", "stamp"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const MAX_ASSET_BYTES = 1024 * 1024;

const IMAGE_SIGNATURES: { mime: string; ext: string; offset: number; bytes: number[] }[] = [
    { mime: "image/png", ext: "png", offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
    { mime: "image/jpeg", ext: "jpg", offset: 0, bytes: [0xff, 0xd8, 0xff] },
    { mime: "image/webp", ext: "webp", offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
];

/** Type réel de l'image d'après ses premiers octets (jamais l'en-tête déclaré par le client). */
export function sniffImage(data: Uint8Array): { mime: string; ext: string } | null {
    for (const sig of IMAGE_SIGNATURES) {
        if (data.length >= sig.offset + sig.bytes.length && sig.bytes.every((b, i) => data[sig.offset + i] === b)) {
            if (sig.mime === "image/webp" && !(data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46)) continue;
            return { mime: sig.mime, ext: sig.ext };
        }
    }
    return null;
}

export async function loadSettingsRow(schoolId: string) {
    return prisma.reportCardSettings.findUnique({ where: { schoolId } });
}

export type AssetResult = { ok: true; filename: string } | { ok: false; status: number; error: string };

export async function saveAsset(input: {
    schoolId: string;
    userId: string;
    kind: AssetKind;
    data: Buffer;
    originalName: string;
}): Promise<AssetResult> {
    if (input.data.length === 0) return { ok: false, status: 400, error: "Fichier vide." };
    if (input.data.length > MAX_ASSET_BYTES) return { ok: false, status: 400, error: "Image trop volumineuse (1 Mo au maximum)." };
    const image = sniffImage(input.data);
    if (!image) return { ok: false, status: 400, error: "Image attendue au format PNG, JPEG ou WebP." };

    const filename = `${input.kind}_${randomId()}_${Date.now()}.${image.ext}`;
    await saveUploadedFile({
        type: "signature",
        storedFilename: filename,
        originalFilename: input.originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || `${input.kind}.${image.ext}`,
        mimeType: image.mime,
        data: input.data,
        uploaderId: input.userId,
        schoolId: input.schoolId,
    });
    const field = input.kind === "signature" ? { signatureFile: filename } : { stampFile: filename };
    await prisma.reportCardSettings.upsert({
        where: { schoolId: input.schoolId },
        create: { schoolId: input.schoolId, ...field, updatedById: input.userId },
        update: { ...field, updatedById: input.userId },
    });
    return { ok: true, filename };
}

/** Image déposée par l'école (uniquement la sienne), ou null. */
export async function readAsset(schoolId: string, kind: AssetKind): Promise<{ data: Buffer; mime: string } | null> {
    const row = await loadSettingsRow(schoolId);
    const filename = kind === "signature" ? row?.signatureFile : row?.stampFile;
    if (!filename) return null;
    const found = await findStoredFile("signature", filename);
    if (!found || found.entry.schoolId !== schoolId) return null;
    return { data: found.data, mime: found.entry.mimeType };
}
