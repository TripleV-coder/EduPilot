/**
 * Lecture d'un PDF de bulletin (100 % locale, côté serveur de l'école) :
 * texte positionné, traits du tableau et fonds de cases, avec `pdfjs-dist`.
 *
 * Choix du côté serveur : le fichier ne quitte jamais le serveur de l'école et
 * aucun worker navigateur n'est nécessaire (la CSP `worker-src` reste inchangée).
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Box, ReadFill, ReadLine, ReadPage, ReadWord } from "./types";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let pdfjsPromise: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
    pdfjsPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs");
    return pdfjsPromise;
}

/** Dossier des polices standard de pdf.js (lues sur le disque, jamais téléchargées). */
export function standardFontsUrl(): string {
    const require = createRequire(import.meta.url);
    return join(dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts") + "/";
}

export class PdfReadError extends Error {}

export async function openPdf(bytes: Uint8Array) {
    const pdfjs = await loadPdfJs();
    try {
        const task = pdfjs.getDocument({
            data: new Uint8Array(bytes),
            useSystemFonts: false,
            standardFontDataUrl: standardFontsUrl(),
            verbosity: 0,
            // Fichier non fiable : ni évaluation de code, ni police web, ni image démesurée, arrêt à la première erreur
            isEvalSupported: false,
            disableFontFace: true,
            maxImageSize: 16_000_000,
            stopAtErrors: true,
        } as Parameters<typeof pdfjs.getDocument>[0]);
        const doc = await task.promise;
        return { pdfjs, doc, close: () => task.destroy() };
    } catch (error) {
        const name = (error as { name?: string })?.name;
        if (name === "PasswordException") throw new PdfReadError("Ce PDF est protégé par un mot de passe : enregistrez-en une copie sans protection.");
        throw new PdfReadError("Ce fichier n'est pas un PDF lisible.");
    }
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m: Matrix, n: Matrix): Matrix {
    // Applique n puis m (convention PDF : transform = n × m)
    return [
        n[0] * m[0] + n[1] * m[2],
        n[0] * m[1] + n[1] * m[3],
        n[2] * m[0] + n[3] * m[2],
        n[2] * m[1] + n[3] * m[3],
        n[4] * m[0] + n[5] * m[2] + m[4],
        n[4] * m[1] + n[5] * m[3] + m[5],
    ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function hexToRgb(hex: unknown): [number, number, number] | null {
    if (typeof hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
    return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

interface Graphics {
    lines: ReadLine[];
    fills: ReadFill[];
    /** Une image couvre l'essentiel de la page : c'est un scan (avec ou sans couche de texte invisible). */
    fullPageImage: boolean;
    /** Zone de chaque tracé peint (traits, courbes, formes) et de chaque image. */
    marks: Box[];
}

/** Traits et rectangles pleins du dessin de la page (coordonnées en haut à gauche). */
function extractGraphics(pdfjs: PdfJs, ops: { fnArray: number[]; argsArray: unknown[][] }, view: number[]): Graphics {
    const OPS = pdfjs.OPS;
    const left = view[0];
    const top = view[3];
    const toTopLeft = (x: number, y: number): [number, number] => [x - left, top - y];
    const lines: ReadLine[] = [];
    const fills: ReadFill[] = [];
    const marks: Box[] = [];
    let fullPageImage = false;
    const pageW = view[2] - view[0];
    const pageH = view[3] - view[1];
    let ctm: Matrix = IDENTITY;
    const stack: Matrix[] = [];
    let fillColor: [number, number, number] = [0, 0, 0];

    const paintOps = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    const fillsOps = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    const strokeOps = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

    for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i] as unknown[];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? IDENTITY;
        else if (fn === OPS.transform) ctm = multiply(ctm, args as unknown as Matrix);
        else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
            // L'image occupe le carré unité transformé par la matrice courante
            const width = Math.hypot(ctm[0], ctm[1]);
            const height = Math.hypot(ctm[2], ctm[3]);
            if (width >= pageW * 0.6 && height >= pageH * 0.6) fullPageImage = true;
            const corners = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)].map((p) => toTopLeft(p[0], p[1]));
            marks.push(boxOf(corners));
        } else if (fn === OPS.setFillRGBColor) {
            const rgb = hexToRgb(args[0]);
            if (rgb) fillColor = rgb;
        } else if (fn === OPS.constructPath) {
            const paint = args[0] as number;
            const raw = args[1] as unknown;
            const data = (Array.isArray(raw) ? raw[0] : raw) as ArrayLike<number> | undefined;
            if (!data || !paintOps.has(paint)) continue;
            // Sous-chemins : séquences [type, coordonnées…] (0 = moveTo, 1 = lineTo, 2 = courbe, 3 = quadratique, 4 = fermeture)
            const subpaths: Array<Array<[number, number]>> = [];
            let current: Array<[number, number]> = [];
            const closed: boolean[] = [];
            // Tous les points du tracé (courbes comprises) : zone du dessin
            const drawn: Array<[number, number]> = [];
            let j = 0;
            while (j < data.length) {
                const type = data[j++];
                if (type === 0) {
                    if (current.length > 0) {
                        subpaths.push(current);
                        closed.push(false);
                    }
                    const p = apply(ctm, data[j], data[j + 1]);
                    current = [toTopLeft(p[0], p[1])];
                    drawn.push(current[0]);
                    j += 2;
                } else if (type === 1) {
                    const p = apply(ctm, data[j], data[j + 1]);
                    current.push(toTopLeft(p[0], p[1]));
                    drawn.push(current[current.length - 1]);
                    j += 2;
                } else if (type === 2 || type === 3) {
                    const count = type === 2 ? 3 : 2;
                    for (let k = 0; k < count; k++) {
                        const p = apply(ctm, data[j + 2 * k], data[j + 2 * k + 1]);
                        drawn.push(toTopLeft(p[0], p[1]));
                    }
                    j += 2 * count;
                }
                else if (type === 4) {
                    if (current.length > 0) {
                        current.push(current[0]);
                        subpaths.push(current);
                        closed.push(true);
                        current = [];
                    }
                } else break;
            }
            if (current.length > 0) subpaths.push(current);
            if (drawn.length > 0) marks.push(boxOf(drawn));

            for (const points of subpaths) {
                const xs = points.map((p) => p[0]);
                const ys = points.map((p) => p[1]);
                const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
                const isRect = points.length >= 4 && points.every((p) => p[0] === box.x || p[0] === box.x + box.w || Math.abs(p[0] - box.x) < 0.01 || Math.abs(p[0] - box.x - box.w) < 0.01) && points.every((p) => Math.abs(p[1] - box.y) < 0.01 || Math.abs(p[1] - box.y - box.h) < 0.01);
                if (fillsOps.has(paint) && isRect) {
                    if (box.h <= 1.6 && box.w > 6) lines.push({ x0: box.x, x1: box.x + box.w, y0: box.y + box.h / 2, y1: box.y + box.h / 2 });
                    else if (box.w <= 1.6 && box.h > 6) lines.push({ x0: box.x + box.w / 2, x1: box.x + box.w / 2, y0: box.y, y1: box.y + box.h });
                    else if (box.w > 1.6 && box.h > 1.6) fills.push({ box, color: fillColor });
                }
                if (strokeOps.has(paint)) {
                    for (let k = 0; k + 1 < points.length; k++) {
                        const [x0, y0] = points[k];
                        const [x1, y1] = points[k + 1];
                        if (Math.abs(x0 - x1) < 0.01 || Math.abs(y0 - y1) < 0.01) lines.push({ x0, y0, x1, y1 });
                    }
                }
            }
        }
    }
    return { lines, fills, fullPageImage, marks };
}

function boxOf(points: Array<[number, number]>): Box {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

interface TextItemLike {
    str: string;
    width: number;
    height: number;
    transform: number[];
}

let metricsFont: { widthOfTextAtSize(text: string, size: number): number } | null = null;

/** Police de référence (Helvetica) : sert à répartir la largeur d'un texte entre ses mots. */
async function loadMetrics() {
    if (metricsFont) return;
    const { PDFDocument, StandardFonts } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    metricsFont = await doc.embedFont(StandardFonts.Helvetica);
}

/** Largeur relative d'un début de texte (Helvetica) ; repli proportionnel si un caractère n'existe pas. */
function relativeWidth(text: string): number {
    try {
        return metricsFont ? metricsFont.widthOfTextAtSize(text, 10) : text.length;
    } catch {
        return text.length;
    }
}

/** Découpe un morceau de texte en mots ; la position de chaque mot suit les largeurs des caractères. */
function splitItem(item: TextItemLike, view: number[]): ReadWord[] {
    const text = item.str;
    if (text.trim().length === 0) return [];
    const [a, b, , d, e, f] = item.transform;
    if (Math.abs(b) > 0.01) return []; // texte tourné : ignoré
    const fontHeight = Math.abs(d) || item.height || Math.abs(a);
    const width = item.width || Math.abs(a) * text.length * 0.5;
    const total = relativeWidth(text) || text.length;
    const scale = width / total;
    const top = view[3] - f - fontHeight * 0.8;
    const words: ReadWord[] = [];
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
        const start = relativeWidth(text.slice(0, m.index)) * scale;
        const end = relativeWidth(text.slice(0, m.index + m[0].length)) * scale;
        words.push({ text: m[0], box: { x: e - view[0] + start, y: top, w: Math.max(0.5, end - start), h: fontHeight }, confidence: 1 });
    }
    return words;
}

export interface PdfRead {
    page: ReadPage;
    pageCount: number;
    /** Le PDF contient du texte : sinon c'est un scan (image) à lire par reconnaissance de caractères. */
    hasText: boolean;
    /** Une image couvre la page : scan, même s'il porte une couche de texte invisible. */
    isScan: boolean;
}

/** Lit la première page d'un PDF. */
export async function readPdf(bytes: Uint8Array): Promise<PdfRead> {
    await loadMetrics();
    const { pdfjs, doc, close } = await openPdf(bytes);
    try {
        const pdfPage = await doc.getPage(1);
        const view = pdfPage.view as number[];
        // Dimensions contrôlées AVANT la lecture complète (texte, traits)
        const w = view[2] - view[0];
        const h = view[3] - view[1];
        if (!(w >= 200 && h >= 200 && w <= 1500 && h <= 1500)) throw new PdfReadError("Format de page inattendu : déposez un bulletin au format A4 (ou A5, A3).");
        const content = await pdfPage.getTextContent();
        const words = (content.items as unknown as TextItemLike[]).flatMap((item) => (typeof item.str === "string" ? splitItem(item, view) : []));
        const opList = await pdfPage.getOperatorList();
        const graphics = extractGraphics(pdfjs, opList as unknown as { fnArray: number[]; argsArray: unknown[][] }, view);
        return {
            page: { width: view[2] - view[0], height: view[3] - view[1], source: "PDF", words, lines: graphics.lines, fills: graphics.fills, marks: graphics.marks },
            pageCount: doc.numPages,
            hasText: words.length > 0,
            isScan: graphics.fullPageImage,
        };
    } finally {
        await close();
    }
}

/** Dessine la première page d'un PDF en PNG (aperçu et reconnaissance d'un scan). */
export async function renderPdfToPng(bytes: Uint8Array, scale: number): Promise<{ png: Buffer; width: number; height: number }> {
    const { doc, close } = await openPdf(bytes);
    try {
        const pdfPage = await doc.getPage(1);
        const viewport = pdfPage.getViewport({ scale });
        const { createCanvas } = await import("@napi-rs/canvas");
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        await pdfPage.render({ canvasContext: context as unknown as CanvasRenderingContext2D, viewport, canvas: canvas as unknown as HTMLCanvasElement }).promise;
        return { png: canvas.toBuffer("image/png"), width: canvas.width, height: canvas.height };
    } finally {
        await close();
    }
}
