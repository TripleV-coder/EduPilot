/**
 * Dépôt d'un modèle : contrôle du fichier (octets magiques, taille), lecture locale
 * (PDF avec texte, ou image / scan par reconnaissance de caractères) et détection de la
 * mise en page. Un scan PDF (image en pleine page, même avec une couche de texte
 * invisible) est converti en image : seule l'image est conservée, la couche de texte cachée
 * du scan (qui pourrait contenir les notes d'un élève) disparaît.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { pageContent } from "./content-stream";
import { UnsafePdfError } from "./safe-decode";
import { detectLayout, drawingsInCells, type Sample } from "./detect";
import { ImageScanError, findPageImages } from "./images";
import { readImage, ImageReadError } from "./read-image";
import { checkCleanable } from "./render";
import { PdfReadError, readPdf, renderPdfToPng } from "./read-pdf";
import type { SubjectCandidate } from "./subjects";
import type { TemplateLayout } from "./types";

export const MAX_TEMPLATE_BYTES = 10 * 1024 * 1024;

export type UploadKind = "PDF" | "PNG" | "JPEG" | "WEBP";

/** Type réel d'après les premiers octets (jamais l'en-tête ni l'extension déclarés). */
export function sniffUpload(data: Uint8Array): UploadKind | null {
    const startsWith = (sig: number[], offset = 0) => data.length >= offset + sig.length && sig.every((b, i) => data[offset + i] === b);
    if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return "PDF";
    if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "PNG";
    if (startsWith([0xff, 0xd8, 0xff])) return "JPEG";
    if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return "WEBP";
    return null;
}

const FLATTEN_MESSAGE =
    "Ce PDF contient des champs de formulaire ou des annotations (zones de saisie, commentaires) : leur contenu pourrait se retrouver dans les bulletins. Enregistrez-le « à plat » (Imprimer, puis Enregistrer en PDF) et déposez-le de nouveau.";

/** Un PDF à formulaire ou à annotations n'est pas accepté tel quel : ces objets portent des valeurs que le nettoyage de la page ne couvre pas. */
async function interactiveContent(data: Uint8Array): Promise<boolean> {
    let doc: PDFDocument;
    try {
        doc = await PDFDocument.load(data, { updateMetadata: false });
    } catch {
        return false; // illisible par pdf-lib : l'écriture refusera de toute façon
    }
    const form = doc.catalog.lookup(PDFName.of("AcroForm"));
    if (form instanceof PDFDict) {
        const fields = form.lookup(PDFName.of("Fields"));
        if (fields instanceof PDFArray && fields.size() > 0) return true;
    }
    const annots = doc.getPage(0).node.Annots();
    if (annots) {
        for (let i = 0; i < annots.size(); i++) {
            const annot = annots.lookup(i);
            if (annot instanceof PDFDict) {
                const subtype = annot.lookup(PDFName.of("Subtype"));
                if (!(subtype instanceof PDFName) || subtype.decodeText() !== "Link") return true;
            }
        }
    }
    return false;
}

export type IngestResult =
    | { ok: true; kind: "PDF" | "IMAGE"; bytes: Uint8Array; mime: string; layout: TemplateLayout; sample: Sample }
    | { ok: false; error: string };

export async function ingestUpload(data: Uint8Array, subjects: SubjectCandidate[]): Promise<IngestResult> {
    if (data.length === 0) return { ok: false, error: "Fichier vide." };
    if (data.length > MAX_TEMPLATE_BYTES) return { ok: false, error: "Fichier trop volumineux (10 Mo au maximum)." };
    const type = sniffUpload(data);
    if (!type) return { ok: false, error: "Déposez un PDF, ou une image JPG, PNG ou WebP." };
    try {
        if (type === "PDF") {
            // Avant toute lecture : un flux qui se décompresse démesurément est refusé (bombe de décompression)
            try {
                const probe = await PDFDocument.load(data, { updateMetadata: false });
                pageContent(probe, probe.getPage(0));
            } catch (error) {
                if (error instanceof UnsafePdfError) return { ok: false, error: error.message };
            }
            const read = await readPdf(data);
            const { width, height } = read.page;
            if (read.hasText && !read.isScan) {
                if (await interactiveContent(data)) return { ok: false, error: FLATTEN_MESSAGE };
                // Images de la page (logo, photo, tampon…) : chacune sera présentée à l'école
                try {
                    const doc = await PDFDocument.load(data, { updateMetadata: false });
                    read.page.images = findPageImages(doc, doc.getPage(0)).map((i) => ({ key: i.key, box: i.box }));
                } catch (error) {
                    if (error instanceof ImageScanError || error instanceof UnsafePdfError) return { ok: false, error: error.message };
                    return { ok: false, error: "Les images de ce PDF n'ont pas pu être lues : enregistrez-le de nouveau depuis Word ou Excel." };
                }
                const { layout, sample } = detectLayout(read.page, subjects);
                const drawings = drawingsInCells(read.page, layout);
                if (drawings.length > 0) {
                    return { ok: false, error: `Un dessin (trait, forme ou image) se trouve dans une case de notes (${drawings.join(" ; ")}) : il resterait sous les valeurs écrites. Retirez-le du modèle et déposez-le de nouveau.` };
                }
                if (read.pageCount > 1) layout.warnings.push("Le PDF a plusieurs pages : seule la première (le bulletin) est utilisée.");
                const cleanable = await checkCleanable(data, layout);
                if (!cleanable.ok) return { ok: false, error: cleanable.error };
                return { ok: true, kind: "PDF", bytes: data, mime: "application/pdf", layout, sample };
            }
            // Scan : on garde l'image seule, lue par reconnaissance de caractères
            const raster = await renderPdfToPng(data, 3);
            const image = await readImage(raster.png, { width, height });
            const { layout, sample } = detectLayout(image.page, subjects);
            if (read.pageCount > 1) layout.warnings.push("Le PDF a plusieurs pages : seule la première (le bulletin) est utilisée.");
            return { ok: true, kind: "IMAGE", bytes: new Uint8Array(raster.png), mime: "image/png", layout, sample };
        }
        const image = await readImage(data);
        const { layout, sample } = detectLayout(image.page, subjects);
        const mime = type === "PNG" ? "image/png" : type === "JPEG" ? "image/jpeg" : "image/webp";
        return { ok: true, kind: "IMAGE", bytes: data, mime, layout, sample };
    } catch (error) {
        if (error instanceof PdfReadError || error instanceof ImageReadError) return { ok: false, error: error.message };
        return { ok: false, error: "Ce fichier n'a pas pu être lu. Essayez avec un PDF enregistré depuis Word ou Excel, ou une photo bien droite et nette." };
    }
}
