/**
 * Écriture d'un bulletin sur le modèle de l'école.
 *
 * - Le modèle est le FOND, tel quel (PDF : page vectorielle conservée ; image : l'image
 *   elle-même). L'en-tête n'est jamais redessiné.
 * - Les anciennes valeurs (modèle déjà rempli) sont effacées AVANT l'écriture, uniquement
 *   dans les cases de valeurs : pour un PDF, le texte est retiré du fichier lui-même
 *   (pas seulement masqué) ; pour une image, les pixels sont remplacés par la couleur de
 *   fond échantillonnée dans la case.
 * - Écriture avec `pdf-lib`, police Liberation Sans embarquée, virgule française, taille
 *   réduite si besoin, jamais de débordement.
 * - Le PDF produit est relu (pdf.js) : valeurs dans la bonne case, plus aucune ancienne valeur.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import sharp from "sharp";
import { removeTextFromPage, type PdfBox } from "./content-stream";
import { cleanBoxesFor, planBulletin, type Placement, type Refusal } from "./plan";
import type { PrintableBulletin } from "./printable";
import { readPdf } from "./read-pdf";
import { boxBottom, boxRight, type Box, type TemplateLayout } from "./types";

export interface SealAssets {
    signature?: Uint8Array | null;
    stamp?: Uint8Array | null;
    /** Adresse encodée dans le code QR de vérification. */
    qrText?: string | null;
}

export interface TemplateSource {
    kind: "PDF" | "IMAGE";
    bytes: Uint8Array;
    layout: TemplateLayout;
}

export type RenderResult = { ok: true; pdf: Uint8Array; warnings: string[]; placements: Placement[] } | { ok: false; refusals: Refusal[] };

let fontBytes: Uint8Array | null = null;
function fontData(): Uint8Array {
    if (!fontBytes) {
        const require = createRequire(import.meta.url);
        fontBytes = new Uint8Array(readFileSync(join(dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts", "LiberationSans-Regular.ttf")));
    }
    return fontBytes;
}

export async function embedFont(doc: PDFDocument): Promise<PDFFont> {
    const fontkit = (await import("@pdf-lib/fontkit")).default;
    doc.registerFontkit(fontkit);
    return doc.embedFont(fontData(), { subset: true });
}

/** Mesure avec la même police que l'écriture (sans dessiner), pour planifier avant de construire. */
async function measurer() {
    const doc = await PDFDocument.create();
    const font = await embedFont(doc);
    const chars = new Set(font.getCharacterSet());
    return {
        measure: (text: string, size: number) => font.widthOfTextAtSize(text, size),
        hasCharacter: (c: string) => c === " " || chars.has(c.codePointAt(0) as number),
    };
}

function isPng(b: Uint8Array) {
    return b[0] === 0x89 && b[1] === 0x50;
}

async function cleanRaster(bytes: Uint8Array, boxes: Box[], page: { width: number; height: number }): Promise<{ jpeg: Buffer; width: number; height: number }> {
    const { data, info } = await sharp(Buffer.from(bytes), { limitInputPixels: 80_000_000 }).rotate().flatten({ background: "#ffffff" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = info.width / page.width;
    const py = info.height / page.height;
    for (const box of boxes) {
        const x0 = Math.max(0, Math.floor(box.x * px));
        const x1 = Math.min(info.width, Math.ceil((box.x + box.w) * px));
        const y0 = Math.max(0, Math.floor(box.y * py));
        const y1 = Math.min(info.height, Math.ceil((box.y + box.h) * py));
        // Couleur de fond de la case : médiane des pixels clairs (le texte à effacer ne la fausse pas)
        const reds: number[] = [];
        const greens: number[] = [];
        const blues: number[] = [];
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const i = (y * info.width + x) * 3;
                if ((data[i] + data[i + 1] + data[i + 2]) / 3 > 150) {
                    reds.push(data[i]);
                    greens.push(data[i + 1]);
                    blues.push(data[i + 2]);
                }
            }
        }
        const med = (a: number[]) => (a.length ? a.sort((p, q) => p - q)[a.length >> 1] : 255);
        const [r, g, b] = [med(reds), med(greens), med(blues)];
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const i = (y * info.width + x) * 3;
                data[i] = r;
                data[i + 1] = g;
                data[i + 2] = b;
            }
        }
    }
    const jpeg = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).jpeg({ quality: 92 }).toBuffer();
    return { jpeg, width: info.width, height: info.height };
}

interface PageSpace {
    /** Convertit un rectangle (haut-gauche, y vers le bas) en rectangle PDF. */
    toPdf: (b: Box) => PdfBox;
    top: number;
    left: number;
}

function pageSpace(page: PDFPage): PageSpace {
    const mb = page.getMediaBox();
    return {
        top: mb.y + mb.height,
        left: mb.x,
        toPdf: (b) => ({ x0: mb.x + b.x, x1: mb.x + b.x + b.w, y0: mb.y + mb.height - (b.y + b.h), y1: mb.y + mb.height - b.y }),
    };
}

async function drawSeal(doc: PDFDocument, page: PDFPage, space: PageSpace, zone: Box, seal: SealAssets) {
    const embed = (bytes: Uint8Array) => (isPng(bytes) ? doc.embedPng(bytes) : doc.embedJpg(bytes));
    const place = (img: { width: number; height: number }, area: Box, opacity = 1, image: Awaited<ReturnType<typeof embed>>) => {
        const scale = Math.min(area.w / img.width, area.h / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        page.drawImage(image, { x: space.left + area.x + (area.w - w) / 2, y: space.top - (area.y + area.h - (area.h - h) / 2), width: w, height: h, opacity });
    };
    const qrSize = Math.min(58, zone.h * 0.62, zone.w * 0.4);
    if (seal.signature) {
        const image = await embed(seal.signature);
        place(image, { x: zone.x, y: zone.y, w: zone.w * 0.62, h: zone.h * 0.85 }, 1, image);
    }
    if (seal.stamp) {
        const image = await embed(seal.stamp);
        const size = Math.min(zone.h * 0.9, zone.w * 0.5, 80);
        place(image, { x: zone.x + zone.w * 0.3, y: zone.y + zone.h * 0.05, w: size, h: size }, 0.9, image);
    }
    if (seal.qrText) {
        const QRCode = (await import("qrcode")).default;
        const png = await QRCode.toBuffer(seal.qrText, { margin: 0, width: 280, errorCorrectionLevel: "M" });
        const image = await doc.embedPng(png);
        page.drawImage(image, { x: space.left + zone.x + zone.w - qrSize, y: space.top - (zone.y + zone.h), width: qrSize, height: qrSize });
    }
}

function drawPlacement(page: PDFPage, font: PDFFont, space: PageSpace, p: Placement) {
    const width = font.widthOfTextAtSize(p.text, p.size);
    const x = p.align === "center" ? p.box.x + (p.box.w - width) / 2 : p.box.x + 1.5;
    const baseline = p.box.y + (p.box.h + p.size * 0.7) / 2;
    page.drawText(p.text, { x: space.left + x, y: space.top - baseline, size: p.size, font, color: rgb(0, 0, 0) });
}

export const NOT_ERASABLE = "Ce fichier ne permet pas d'effacer proprement les anciennes valeurs : déposez un bulletin vierge ou un PDF exporté depuis Word ou Excel";

/**
 * Le fichier du modèle permet-il d'effacer ses anciennes valeurs ? Essai à blanc : le texte des
 * cases est retiré puis le PDF obtenu est RELU ; si une valeur reste lisible (texte dans un objet
 * de formulaire, par exemple), le modèle est refusé plutôt que de laisser fuir d'anciennes notes.
 */
export async function checkCleanable(bytes: Uint8Array, layout: TemplateLayout): Promise<{ ok: true } | { ok: false; error: string }> {
    let doc: PDFDocument;
    try {
        doc = await PDFDocument.load(bytes);
    } catch {
        return { ok: false, error: "Le PDF est protégé ou abîmé : enregistrez-en une copie sans protection." };
    }
    for (let i = doc.getPageCount() - 1; i >= 1; i--) doc.removePage(i);
    const page = doc.getPage(0);
    const space = pageSpace(page);
    const boxes = cleanBoxesFor(layout);
    removeTextFromPage(doc, page, boxes.map(space.toPdf));
    const read = await readPdf(await doc.save());
    for (const b of boxes) {
        const left = read.page.words.filter((w) => {
            const cx = w.box.x + w.box.w / 2;
            const cy = w.box.y + w.box.h / 2;
            return cx >= b.x - 0.5 && cx <= boxRight(b) + 0.5 && cy >= b.y - 1 && cy <= boxBottom(b) + 1;
        });
        if (left.length > 0) return { ok: false, error: `${NOT_ERASABLE} (valeur encore lisible : « ${left.map((w) => w.text).join(" ")} »).` };
    }
    return { ok: true };
}

/** Relit le PDF produit : valeurs dans leur case, plus aucune ancienne valeur dans les zones nettoyées. */
async function verifyOutput(pdf: Uint8Array, placements: Placement[], cleanBoxes: Box[]): Promise<Refusal[]> {
    const read = await readPdf(pdf);
    const inside = (b: Box, w: { box: Box }) => {
        const cx = w.box.x + w.box.w / 2;
        const cy = w.box.y + w.box.h / 2;
        return cx >= b.x - 0.5 && cx <= boxRight(b) + 0.5 && cy >= b.y - 1 && cy <= boxBottom(b) + 1;
    };
    const problems: Refusal[] = [];
    for (const p of placements) {
        const found = read.page.words.filter((w) => inside(p.box, w)).map((w) => w.text);
        const expected = p.text.split(/\s+/).filter(Boolean);
        if (found.join(" ") !== expected.join(" ")) {
            problems.push({ code: "NETTOYAGE", message: `Contrôle du bulletin produit : la case « ${p.target} » contient « ${found.join(" ")} » au lieu de « ${p.text} ».` });
        }
    }
    for (const b of cleanBoxes) {
        const owned = placements.some((p) => p.box.x >= b.x - 1 && p.box.y >= b.y - 1 && boxRight(p.box) <= boxRight(b) + 1 && boxBottom(p.box) <= boxBottom(b) + 1);
        if (owned) continue;
        const leftovers = read.page.words.filter((w) => inside(b, w));
        if (leftovers.length > 0) {
            problems.push({ code: "NETTOYAGE", message: `${NOT_ERASABLE} (valeur encore lisible : « ${leftovers.map((w) => w.text).join(" ")} »).` });
        }
    }
    return problems;
}

export async function renderBulletin(template: TemplateSource, data: PrintableBulletin, seal?: SealAssets | null): Promise<RenderResult> {
    const { measure, hasCharacter } = await measurer();
    const withSeal = Boolean(seal && (seal.signature || seal.stamp || seal.qrText));
    const plan = planBulletin(template.layout, data, { measure, hasCharacter, withSeal });
    if (!plan.ok) return plan;

    let doc: PDFDocument;
    let page: PDFPage;
    let space: PageSpace;
    if (template.kind === "PDF") {
        try {
            doc = await PDFDocument.load(template.bytes);
        } catch {
            return { ok: false, refusals: [{ code: "NETTOYAGE", message: "Le fichier du modèle n'a pas pu être rouvert (PDF protégé ou abîmé) : déposez-le de nouveau." }] };
        }
        for (let i = doc.getPageCount() - 1; i >= 1; i--) doc.removePage(i);
        page = doc.getPage(0);
        space = pageSpace(page);
        removeTextFromPage(doc, page, plan.cleanBoxes.map(space.toPdf));
    } else {
        doc = await PDFDocument.create();
        const { width, height } = template.layout.page;
        const cleaned = await cleanRaster(template.bytes, plan.cleanBoxes, template.layout.page);
        page = doc.addPage([width, height]);
        space = pageSpace(page);
        const image = await doc.embedJpg(cleaned.jpeg);
        page.drawImage(image, { x: 0, y: 0, width, height });
    }

    const font = await embedFont(doc);
    // Recouvrement par la couleur de fond (en plus du retrait du texte) : le dessin du modèle sous la case disparaît aussi
    if (template.kind === "PDF") {
        const [r, g, b] = template.layout.cellFill;
        for (const box of plan.cleanBoxes) {
            const p = space.toPdf(box);
            page.drawRectangle({ x: p.x0, y: p.y0, width: p.x1 - p.x0, height: p.y1 - p.y0, color: rgb(r, g, b) });
        }
    }
    for (const placement of plan.placements) drawPlacement(page, font, space, placement);
    if (plan.sealZone && seal) await drawSeal(doc, page, space, plan.sealZone, seal);

    doc.setTitle(`Bulletin — ${data.student.lastName} ${data.student.firstName} — ${data.periodName}`);
    doc.setProducer("EduPilot");
    const pdf = await doc.save();

    if (template.kind === "PDF") {
        const problems = await verifyOutput(pdf, plan.placements, plan.cleanBoxes);
        if (problems.length > 0) return { ok: false, refusals: problems };
    }
    return { ok: true, pdf, warnings: plan.warnings, placements: plan.placements };
}
