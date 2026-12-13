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
import { PDFDocument, PDFName, PDFStream, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { DecodeBudget, UnsafePdfError, decodeStreamSafely } from "./safe-decode";
import sharp from "sharp";
import { removeTextFromPage, type PdfBox } from "./content-stream";
import { ImageScanError, findPageImages, removeImagesFromPage } from "./images";
import { cleanBoxesFor, planBulletin, type Placement, type Refusal } from "./plan";
import type { PrintableBulletin } from "./printable";
import { readPdf } from "./read-pdf";
import { normalizeText, parseFrenchNumber } from "./text";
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

/** Clés des images que l'école a choisi d'effacer. */
export function erasedImageKeys(layout: TemplateLayout): string[] {
    return (layout.textReview?.items ?? []).filter((i) => i.kind === "image" && i.choice === "erase" && i.imageKey).map((i) => i.imageKey as string);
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
    try {
        removeImagesFromPage(doc, page, erasedImageKeys(layout));
        removeTextFromPage(doc, page, boxes.map(space.toPdf));
    } catch (error) {
        if (error instanceof UnsafePdfError || error instanceof ImageScanError) return { ok: false, error: error.message };
        throw error;
    }
    const [before, read] = [await readPdf(bytes), await readPdf(await doc.save())];
    // Un affichage de texte qui part d'une case mais déborde sur du texte du modèle l'emporterait avec lui
    const outsideText = (words: Array<{ text: string; box: Box }>) =>
        words.filter((w) => !boxes.some((b) => w.box.x + w.box.w / 2 >= b.x - 0.5 && w.box.x + w.box.w / 2 <= boxRight(b) + 0.5 && w.box.y + w.box.h / 2 >= b.y - 1 && w.box.y + w.box.h / 2 <= boxBottom(b) + 1)).map((w) => w.text).sort();
    const keptBefore = outsideText(before.page.words);
    const keptAfter = outsideText(read.page.words);
    if (keptBefore.join("\u0000") !== keptAfter.join("\u0000")) {
        const lost = keptBefore.filter((t) => !keptAfter.includes(t));
        return { ok: false, error: `${NOT_ERASABLE} (un texte du modèle est lié à une valeur à effacer${lost.length ? ` : « ${lost.slice(0, 4).join(" ")} »` : ""}).` };
    }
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

/** Toutes les chaînes de texte d'un contenu de PDF : littérales (…), hexadécimales <…> décodées en Latin-1 et en UTF-16. */
export function textStringsOf(content: string): string {
    const out: string[] = [];
    for (const m of content.matchAll(/\((?:\\[\s\S]|[^\\()])*\)/g)) out.push(m[0].slice(1, -1));
    for (const m of content.matchAll(/<([0-9a-fA-F\s]{4,})>/g)) {
        const hex = m[1].replace(/\s/g, "");
        if (hex.length % 2 !== 0) continue;
        const bytes = Buffer.from(hex, "hex");
        out.push(bytes.toString("latin1"));
        if (bytes.length % 2 === 0) out.push(Buffer.from(bytes).swap16().toString("utf16le"));
    }
    return out.join("\n").replace(/\u0000/g, "");
}

/** Écritures possibles d'une même note : 14,50 / 14.50 / 14,5 / 14.5 (jamais l'entier seul : « 14 » n'est pas « 14,00 »). */
export function tokenVariants(token: string): string[] {
    const n = parseFrenchNumber(token);
    if (n === null) return [token];
    const base = new Set<string>([token.replace(/\s/g, "")]);
    for (const v of [...base]) {
        base.add(v.replace(",", ".").replace(/\u00a0/g, ""));
        base.add(v.replace(".", ","));
    }
    for (const v of [...base]) {
        const m = v.match(/^(-?\d+)([,.])(\d*?)0$/);
        // « 14,50 » s'écrit aussi « 14,5 » ; « 14,00 » s'écrit « 14,0 » mais jamais « 14 » seul
        if (m && m[3].length > 0) base.add(`${m[1]}${m[2]}${m[3]}`);
        if (m && m[3].length === 0) base.add(`${m[1]}${m[2]}0`);
    }
    return [...base];
}

/** Le jeton est dans le texte : un nombre ne compte que s'il n'est pas collé à d'autres chiffres, virgules ou points. */
export function containsToken(haystack: string, token: string): boolean {
    if (parseFrenchNumber(token) === null) return haystack.includes(token);
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^0-9,.])${escaped}($|[^0-9,.]|[,.](?![0-9]))`).test(haystack);
}

const centerOf = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const insideBox = (b: Box, x: number, y: number) => x >= b.x - 0.5 && x <= boxRight(b) + 0.5 && y >= b.y - 1 && y <= boxBottom(b) + 1;

/** Contenu texte de TOUS les objets du fichier (flux décodés, dictionnaires, annotations, métadonnées). */
export async function everythingIn(pdf: Uint8Array): Promise<string> {
    const doc = await PDFDocument.load(pdf, { updateMetadata: false });
    const budget = new DecodeBudget();
    const parts: string[] = [];
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
        if (object instanceof PDFStream) {
            // Les images n'ont pas de texte : on ne les décompresse pas
            const subtype = object.dict.lookup(PDFName.of("Subtype"));
            if (subtype instanceof PDFName && subtype.decodeText() === "Image") continue;
            parts.push(Buffer.from(decodeStreamSafely(object, budget)).toString("latin1"));
        } else parts.push(object.toString());
    }
    return parts.join("\n");
}

/**
 * Relit le PDF produit, en entier :
 *  - chaque valeur écrite est dans sa case ;
 *  - tout le texte HORS des cases nettoyées est exactement celui du modèle (rien de perdu, comme un
 *    en-tête emporté par un texte qui débordait d'une case ; rien d'ajouté) ;
 *  - plus aucune ancienne valeur dans les zones nettoyées, ni dans AUCUN objet du fichier.
 */
async function verifyOutput(pdf: Uint8Array, placements: Placement[], cleanBoxes: Box[], original: Awaited<ReturnType<typeof readPdf>>): Promise<Refusal[]> {
    const read = await readPdf(pdf);
    const problems: Refusal[] = [];
    const inClean = (w: { box: Box }) => cleanBoxes.some((b) => insideBox(b, centerOf(w.box).x, centerOf(w.box).y));
    for (const p of placements) {
        const found = read.page.words.filter((w) => insideBox(p.box, centerOf(w.box).x, centerOf(w.box).y)).map((w) => w.text);
        const expected = p.text.split(/\s+/).filter(Boolean);
        if (found.join(" ") !== expected.join(" ")) {
            problems.push({ code: "NETTOYAGE", message: `Contrôle du bulletin produit : la case « ${p.target} » contient « ${found.join(" ")} » au lieu de « ${p.text} ».` });
        }
    }
    for (const b of cleanBoxes) {
        const owned = placements.some((p) => p.box.x >= b.x - 1 && p.box.y >= b.y - 1 && boxRight(p.box) <= boxRight(b) + 1 && boxBottom(p.box) <= boxBottom(b) + 1);
        if (owned) continue;
        const leftovers = read.page.words.filter((w) => insideBox(b, centerOf(w.box).x, centerOf(w.box).y));
        if (leftovers.length > 0) problems.push({ code: "NETTOYAGE", message: `${NOT_ERASABLE} (valeur encore lisible : « ${leftovers.map((w) => w.text).join(" ")} »).` });
    }
    // Texte hors des cases : identique au modèle
    const keptBefore = original.page.words.filter((w) => !inClean(w)).map((w) => w.text).sort();
    const keptAfter = read.page.words.filter((w) => !inClean(w)).map((w) => w.text).sort();
    if (keptBefore.join("\u0000") !== keptAfter.join("\u0000")) {
        const count = (list: string[]) => list.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map<string, number>());
        const before = count(keptBefore);
        const after = count(keptAfter);
        const lost = [...before].filter(([t, n]) => (after.get(t) ?? 0) < n).map(([t]) => t);
        const added = [...after].filter(([t, n]) => (before.get(t) ?? 0) < n).map(([t]) => t);
        problems.push({
            code: "NETTOYAGE",
            message: `Le texte du modèle hors des cases n'est plus identique${lost.length ? ` (perdu : « ${lost.slice(0, 5).join(" ")} »)` : ""}${added.length ? ` (ajouté : « ${added.slice(0, 5).join(" ")} »)` : ""} : le fichier du modèle ne permet pas d'écrire proprement les valeurs, déposez un PDF exporté depuis Word ou Excel.`,
        });
    }
    // Anciennes valeurs : nulle part dans le fichier (flux décodés, objets, annotations, métadonnées)
    // Une valeur identique (à la casse et aux accents près) à une valeur écrite sur ce bulletin n'est pas une fuite
    // (l'exemple peut être le bulletin du même élève)
    const placed = new Set(placements.flatMap((p) => p.text.split(/\s+/)).map((t) => normalizeText(t)));
    const kept = new Set(keptBefore.map((t) => normalizeText(t)));
    const old = [...new Set(original.page.words.filter(inClean).map((w) => w.text))].filter((t) => (t.length >= 3 || /\d/.test(t)) && t.length >= 2 && !placed.has(normalizeText(t)) && !kept.has(normalizeText(t)));
    if (old.length > 0) {
        let everything: string;
        try {
            everything = await everythingIn(pdf);
        } catch (error) {
            if (error instanceof UnsafePdfError) return [...problems, { code: "NETTOYAGE", message: error.message }];
            throw error;
        }
        // Seules les CHAÎNES de texte du fichier comptent (littérales et hexadécimales, en Latin-1 et UTF-16) :
        // les mots-clés du format (« /Parent ») et les nombres de mise en page ne sont pas des valeurs
        const strings = textStringsOf(everything);
        const present = old.filter((t) => tokenVariants(t).some((v) => containsToken(strings, v)));
        if (present.length > 0) problems.push({ code: "NETTOYAGE", message: `Une ancienne valeur subsiste dans le fichier produit (« ${present.slice(0, 5).join(" ")} ») : le modèle est refusé, déposez un bulletin vierge ou un PDF exporté depuis Word ou Excel.` });
    }
    return problems;
}

/** Relit le PDF produit : aucune image effacée ne doit y être encore peinte (même zone, au point près). */
async function verifyErasedImages(pdf: Uint8Array, layout: TemplateLayout): Promise<Refusal[]> {
    const erased = (layout.textReview?.items ?? []).filter((i) => i.kind === "image" && i.choice === "erase");
    if (erased.length === 0) return [];
    const doc = await PDFDocument.load(pdf, { updateMetadata: false });
    let images: Array<{ box: Box }>;
    try {
        images = findPageImages(doc, doc.getPage(0));
    } catch (error) {
        return [{ code: "NETTOYAGE", message: error instanceof Error ? error.message : "Contrôle des images impossible." }];
    }
    const same = (a: Box, b: Box) => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.w - b.w) <= 1 && Math.abs(a.h - b.h) <= 1;
    const left = erased.filter((e) => images.some((i) => same(i.box, e.box)));
    return left.length > 0 ? [{ code: "NETTOYAGE", message: `Une image à effacer est encore dans le bulletin produit (${left.map((l) => l.text).join(" ; ")}) : le modèle est refusé, déposez-le de nouveau.` }] : [];
}

/** Lecture du fichier d'origine : une seule fois pour tous les bulletins d'une classe (mêmes octets). */
const originalReads = new WeakMap<Uint8Array, Promise<Awaited<ReturnType<typeof readPdf>>>>();
function readOriginal(bytes: Uint8Array) {
    let read = originalReads.get(bytes);
    if (!read) {
        read = readPdf(bytes);
        originalReads.set(bytes, read);
    }
    return read;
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
        // Le document déposé n'est JAMAIS réutilisé (catalogue, métadonnées, formulaires, pièces jointes,
        // anciens flux) : la page 1 nettoyée est copiée dans un document NEUF.
        let source: PDFDocument;
        try {
            source = await PDFDocument.load(template.bytes, { updateMetadata: false });
        } catch {
            return { ok: false, refusals: [{ code: "NETTOYAGE", message: "Le fichier du modèle n'a pas pu être rouvert (PDF protégé ou abîmé) : déposez-le de nouveau." }] };
        }
        const sourcePage = source.getPage(0);
        for (const key of ["Annots", "AA", "Metadata", "B", "Thumb", "PieceInfo", "StructParents", "LastModified"]) sourcePage.node.delete(PDFName.of(key));
        sourcePage.node.normalize();
        try {
            // Images effacées : retirées du flux ET des ressources (l'objet n'est pas recopié dans le bulletin)
            removeImagesFromPage(source, sourcePage, erasedImageKeys(template.layout));
            removeTextFromPage(source, sourcePage, plan.cleanBoxes.map(pageSpace(sourcePage).toPdf));
        } catch (error) {
            if (error instanceof UnsafePdfError || error instanceof ImageScanError) return { ok: false, refusals: [{ code: "NETTOYAGE", message: error.message }] };
            throw error;
        }
        doc = await PDFDocument.create();
        const [copied] = await doc.copyPages(source, [0]);
        page = doc.addPage(copied);
        space = pageSpace(page);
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
    doc.setCreator("EduPilot");
    doc.setAuthor("");
    doc.setSubject("");
    doc.setKeywords([]);
    const pdf = await doc.save();

    if (template.kind === "PDF") {
        const problems = await verifyOutput(pdf, plan.placements, plan.cleanBoxes, await readOriginal(template.bytes));
        problems.push(...(await verifyErasedImages(pdf, template.layout)));
        if (problems.length > 0) return { ok: false, refusals: problems };
    }
    return { ok: true, pdf, warnings: plan.warnings, placements: plan.placements };
}
