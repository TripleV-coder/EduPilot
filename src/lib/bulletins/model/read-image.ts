/**
 * Lecture d'une image ou d'un scan de bulletin, 100 % locale (ADR-0012) :
 * reconnaissance de caractères `tesseract.js` avec les données de langue
 * françaises du paquet npm `@tesseract.js-data/fra` (aucun téléchargement, aucun
 * CDN), et repérage des traits du tableau par analyse des pixels (`sharp`).
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { TimeoutError } from "./limits";
import type { ReadLine, ReadPage, ReadWord } from "./types";

export class ImageReadError extends Error {}

const A4_WIDTH = 595.28;

/** Taille de travail : assez fine pour lire, assez petite pour rester rapide. */
const MIN_WORK_WIDTH = 1600;
const MAX_WORK_WIDTH = 2600;

interface Gray {
    data: Uint8Array;
    width: number;
    height: number;
}

async function toGray(bytes: Uint8Array): Promise<Gray & { png: Buffer }> {
    let image = sharp(Buffer.from(bytes), { failOn: "error", limitInputPixels: 80_000_000 }).rotate().flatten({ background: "#ffffff" });
    const meta = await image.metadata();
    if (!meta.width || !meta.height) throw new ImageReadError("Image illisible.");
    const target = Math.min(MAX_WORK_WIDTH, Math.max(MIN_WORK_WIDTH, meta.width));
    if (target !== meta.width) image = image.resize({ width: target });
    const gray = image.greyscale().normalise();
    const { data, info } = await gray.clone().raw().toBuffer({ resolveWithObject: true });
    const png = await gray.png().toBuffer();
    return { data: new Uint8Array(data), width: info.width, height: info.height, png };
}

/** Segments sombres continus (traits de tableau) dans une image en niveaux de gris. */
function findSegments(gray: Gray, minRun: number, horizontal: boolean): Array<{ pos: number; a: number; b: number }> {
    const { data, width, height } = gray;
    const outer = horizontal ? height : width;
    const inner = horizontal ? width : height;
    const dark = (o: number, i: number) => (horizontal ? data[o * width + i] : data[i * width + o]) < 140;
    const runsByLine: Array<Array<{ a: number; b: number }>> = [];
    for (let o = 0; o < outer; o++) {
        const runs: Array<{ a: number; b: number }> = [];
        let start = -1;
        let gap = 0;
        for (let i = 0; i < inner; i++) {
            if (dark(o, i)) {
                if (start < 0) start = i;
                gap = 0;
            } else if (start >= 0) {
                gap++;
                if (gap > 2) {
                    const end = i - gap;
                    if (end - start >= minRun) runs.push({ a: start, b: end });
                    start = -1;
                    gap = 0;
                }
            }
        }
        if (start >= 0 && inner - start - gap >= minRun) runs.push({ a: start, b: inner - 1 - gap });
        runsByLine.push(runs);
    }
    // Regroupe les lignes voisines (un trait épais fait plusieurs pixels d'épaisseur)
    // Linéaire : seuls les segments touchés à la ligne précédente restent « ouverts »
    type Seg = { pos: number; a: number; b: number; last: number; sum: number; n: number };
    const out: Seg[] = [];
    let open: Seg[] = [];
    const MAX_SEGMENTS = 4000;
    for (let o = 0; o < outer; o++) {
        open = open.filter((s) => o - s.last <= 1);
        for (const run of runsByLine[o]) {
            if (out.length >= MAX_SEGMENTS) break;
            const match = open.find((s) => Math.min(run.b, s.b) - Math.max(run.a, s.a) > 0.7 * (run.b - run.a));
            if (match) {
                match.last = o;
                match.sum += o;
                match.n++;
                match.a = Math.min(match.a, run.a);
                match.b = Math.max(match.b, run.b);
            } else {
                const created = { pos: o, a: run.a, b: run.b, last: o, sum: o, n: 1 };
                out.push(created);
                open.push(created);
            }
        }
    }
    return out.filter((s) => s.n <= 8).map((s) => ({ pos: s.sum / s.n, a: s.a, b: s.b }));
}

function tesseractPaths() {
    const require = createRequire(import.meta.url);
    return {
        langPath: join(dirname(require.resolve("@tesseract.js-data/fra/package.json")), "4.0.0_best_int"),
        corePath: dirname(require.resolve("tesseract.js-core/package.json")),
    };
}

interface OcrWord {
    text: string;
    confidence: number;
    bbox: { x0: number; y0: number; x1: number; y1: number };
}

interface OcrBlocks {
    blocks?: Array<{ paragraphs: Array<{ lines: Array<{ words: OcrWord[] }> }> }> | null;
}

type OcrWorker = Awaited<ReturnType<typeof import("tesseract.js").createWorker>>;
let sharedWorker: Promise<OcrWorker> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

/** Un seul worker de reconnaissance, réutilisé (la création coûte ~1 s) puis libéré après 60 s d'inactivité. */
async function ocrWorker(): Promise<OcrWorker> {
    sharedWorker ??= (async () => {
        const { createWorker } = await import("tesseract.js");
        const { langPath, corePath } = tesseractPaths();
        // Tout est local : données de langue et moteur viennent de node_modules, jamais d'un CDN
        const worker = await createWorker("fra", 1, { langPath, corePath, gzip: true, cacheMethod: "none" });
        await worker.setParameters({ tessedit_pageseg_mode: "11" as never, preserve_interword_spaces: "1" });
        return worker;
    })();
    sharedWorker.catch(() => {
        sharedWorker = null;
    });
    return sharedWorker;
}

function scheduleIdleStop() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
        const current = sharedWorker;
        sharedWorker = null;
        void current?.then((w) => w.terminate()).catch(() => undefined);
    }, 60_000);
    idleTimer.unref?.();
}

const OCR_TIMEOUT_MS = 90_000;

async function recognize(png: Buffer): Promise<OcrWord[]> {
    const worker = await ocrWorker();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        // Délai dépassé : le worker est TERMINÉ (le calcul s'arrête vraiment) et un nouveau sera créé au prochain besoin
        const result = await Promise.race([
            worker.recognize(png, {}, { blocks: true }),
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                    sharedWorker = null;
                    void worker.terminate().catch(() => undefined);
                    reject(new TimeoutError("La reconnaissance des caractères prend trop de temps : déposez un PDF (Word, Excel) plutôt qu'une image."));
                }, OCR_TIMEOUT_MS);
            }),
        ]);
        const data = result.data as unknown as OcrBlocks;
        return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
    } finally {
        if (timer) clearTimeout(timer);
        scheduleIdleStop();
    }
}

/**
 * Lit une image (JPG, PNG, WebP) ou la page d'un scan rendue en image.
 * `pageSize` = taille de la page PDF d'origine pour un scan ; sinon une page
 * de largeur A4 de même proportion que l'image.
 */
export async function readImage(bytes: Uint8Array, pageSize?: { width: number; height: number }): Promise<{ page: ReadPage; png: Buffer }> {
    let gray: Gray & { png: Buffer };
    try {
        gray = await toGray(bytes);
    } catch (error) {
        if (error instanceof ImageReadError) throw error;
        throw new ImageReadError("Ce fichier n'est pas une image lisible.");
    }
    const pageWidth = pageSize?.width ?? A4_WIDTH;
    const pageHeight = pageSize?.height ?? (A4_WIDTH * gray.height) / gray.width;
    const sx = pageWidth / gray.width;
    const sy = pageHeight / gray.height;

    // Les traits du tableau sont repérés puis effacés AVANT la lecture des caractères :
    // un trait collé au texte d'une case fait perdre des mots à la reconnaissance.
    const minRunPx = Math.round(gray.width * 0.035);
    const horizontal = findSegments(gray, minRunPx, true);
    const vertical = findSegments(gray, Math.round(minRunPx * 0.6), false);
    const clean = new Uint8Array(gray.data);
    for (const s of horizontal) {
        for (let y = Math.max(0, Math.round(s.pos) - 2); y <= Math.min(gray.height - 1, Math.round(s.pos) + 2); y++) clean.fill(255, y * gray.width + s.a, y * gray.width + s.b + 1);
    }
    for (const s of vertical) {
        for (let x = Math.max(0, Math.round(s.pos) - 2); x <= Math.min(gray.width - 1, Math.round(s.pos) + 2); x++) {
            for (let y = s.a; y <= s.b; y++) clean[y * gray.width + x] = 255;
        }
    }
    const cleanPng = await sharp(Buffer.from(clean), { raw: { width: gray.width, height: gray.height, channels: 1 } }).png().toBuffer();

    const ocr = await recognize(cleanPng);
    const words: ReadWord[] = ocr
        .filter((w) => w.text.trim().length > 0 && w.confidence >= 25)
        .map((w) => ({
            text: w.text.trim(),
            box: { x: w.bbox.x0 * sx, y: w.bbox.y0 * sy, w: (w.bbox.x1 - w.bbox.x0) * sx, h: (w.bbox.y1 - w.bbox.y0) * sy },
            confidence: Math.min(1, w.confidence / 100),
        }));

    const lines: ReadLine[] = [
        ...horizontal.map((s) => ({ x0: s.a * sx, x1: s.b * sx, y0: s.pos * sy, y1: s.pos * sy })),
        ...vertical.map((s) => ({ x0: s.pos * sx, x1: s.pos * sx, y0: s.a * sy, y1: s.b * sy })),
    ];
    return { page: { width: pageWidth, height: pageHeight, source: "IMAGE", words, lines, fills: [] }, png: gray.png };
}

/** Couleur de fond (médiane) d'une zone d'une image en niveaux de gris/couleur, 0 à 1. */
export async function sampleBackground(bytes: Uint8Array, box: { x: number; y: number; w: number; h: number }, pageSize: { width: number; height: number }): Promise<[number, number, number]> {
    const meta = await sharp(Buffer.from(bytes)).rotate().metadata();
    if (!meta.width || !meta.height) return [1, 1, 1];
    const px = meta.width / pageSize.width;
    const py = meta.height / pageSize.height;
    const left = Math.max(0, Math.floor(box.x * px));
    const top = Math.max(0, Math.floor(box.y * py));
    const width = Math.max(1, Math.min(meta.width - left, Math.ceil(box.w * px)));
    const height = Math.max(1, Math.min(meta.height - top, Math.ceil(box.h * py)));
    const { data, info } = await sharp(Buffer.from(bytes)).rotate().flatten({ background: "#ffffff" }).extract({ left, top, width, height }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const channels = [[], [], []] as number[][];
    for (let i = 0; i < info.width * info.height; i++) {
        // Seuls les pixels clairs comptent : le texte à effacer ne fausse pas la couleur du fond
        const r = data[i * 3];
        const g = data[i * 3 + 1];
        const b = data[i * 3 + 2];
        if ((r + g + b) / 3 > 150) {
            channels[0].push(r);
            channels[1].push(g);
            channels[2].push(b);
        }
    }
    if (channels[0].length === 0) return [1, 1, 1];
    const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)] / 255;
    return [median(channels[0]), median(channels[1]), median(channels[2])];
}
