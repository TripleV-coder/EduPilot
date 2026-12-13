/**
 * Retrait réel du texte d'une zone de page PDF.
 *
 * Recouvrir d'un rectangle blanc ne suffit pas : l'ancien texte resterait dans
 * le fichier (copiable, lisible par un logiciel). Cette fonction réécrit le flux
 * de dessin de la page et supprime les opérations d'affichage de texte (Tj, TJ,
 * ', ") dont l'origine tombe dans l'une des zones données. Tout le reste (traits,
 * images, en-tête, texte hors des zones) est conservé octet pour octet.
 */
import { PDFArray, PDFName, PDFRef, PDFStream, type PDFDocument, type PDFPage } from "pdf-lib";
import { DecodeBudget, decodeStreamSafely } from "./safe-decode";

export interface PdfBox {
    /** Zone en coordonnées PDF (origine en bas à gauche). */
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

export interface Operation {
    op: string;
    nums: number[];
    /** Noms (/Nom) parmi les opérandes, dans l'ordre (ex. l'objet d'un « Do »). */
    names: string[];
    start: number;
    end: number;
}

const WHITESPACE = new Set([0, 9, 10, 12, 13, 32]);
const DELIMITERS = new Set("()<>[]{}/%".split("").map((c) => c.charCodeAt(0)));

function isRegular(byte: number): boolean {
    return !WHITESPACE.has(byte) && !DELIMITERS.has(byte);
}

/** Découpe un flux de contenu en opérations (opérandes + opérateur), positions comprises. */
export function parseOperations(bytes: Uint8Array): Operation[] {
    const ops: Operation[] = [];
    let i = 0;
    let nums: number[] = [];
    let names: string[] = [];
    let opStart = -1;
    const n = bytes.length;

    const skipString = () => {
        // bytes[i] === "("
        let depth = 0;
        while (i < n) {
            const c = bytes[i];
            if (c === 0x5c) i += 2;
            else {
                if (c === 0x28) depth++;
                else if (c === 0x29) {
                    depth--;
                    if (depth === 0) {
                        i++;
                        return;
                    }
                }
                i++;
            }
        }
    };
    const skipArray = () => {
        // bytes[i] === "["
        let depth = 0;
        while (i < n) {
            const c = bytes[i];
            if (c === 0x28) {
                skipString();
                continue;
            }
            if (c === 0x5b) depth++;
            else if (c === 0x5d) {
                depth--;
                if (depth === 0) {
                    i++;
                    return;
                }
            }
            i++;
        }
    };

    while (i < n) {
        const c = bytes[i];
        if (WHITESPACE.has(c)) {
            i++;
            continue;
        }
        if (c === 0x25) {
            // commentaire jusqu'à la fin de ligne
            while (i < n && bytes[i] !== 10 && bytes[i] !== 13) i++;
            continue;
        }
        if (opStart < 0) opStart = i;
        if (c === 0x28) {
            skipString();
            nums = [];
        } else if (c === 0x5b) {
            skipArray();
            nums = [];
        } else if (c === 0x3c) {
            if (bytes[i + 1] === 0x3c) {
                // dictionnaire << ... >>
                let depth = 0;
                while (i < n) {
                    if (bytes[i] === 0x3c && bytes[i + 1] === 0x3c) {
                        depth++;
                        i += 2;
                    } else if (bytes[i] === 0x3e && bytes[i + 1] === 0x3e) {
                        depth--;
                        i += 2;
                        if (depth === 0) break;
                    } else i++;
                }
            } else {
                while (i < n && bytes[i] !== 0x3e) i++;
                i++;
            }
            nums = [];
        } else if (c === 0x2f) {
            i++;
            const nameStart = i;
            while (i < n && isRegular(bytes[i])) i++;
            if (i - nameStart <= 127) names.push(String.fromCharCode.apply(null, bytes.subarray(nameStart, i) as unknown as number[]));
            nums = [];
        } else if (DELIMITERS.has(c)) {
            i++;
        } else {
            const start = i;
            while (i < n && isRegular(bytes[i])) i++;
            // Décodage sans « spread » : un très long jeton ne doit jamais faire déborder la pile
            let token = "";
            for (let k = start; k < i; k += 4096) token += String.fromCharCode.apply(null, bytes.subarray(k, Math.min(i, k + 4096)) as unknown as number[]);
            if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(token)) {
                nums.push(parseFloat(token));
            } else {
                if (token === "BI") {
                    // image en ligne : on saute jusqu'à « EI » entouré d'espaces
                    while (i < n && !(WHITESPACE.has(bytes[i - 1] ?? 0) && bytes[i] === 0x45 && bytes[i + 1] === 0x49 && (i + 2 >= n || WHITESPACE.has(bytes[i + 2])))) i++;
                    i += 2;
                    ops.push({ op: "BI", nums: [], names: [], start: opStart, end: i });
                } else {
                    ops.push({ op: token, nums, names, start: opStart, end: i });
                }
                nums = [];
                names = [];
                opStart = -1;
            }
        }
    }
    return ops;
}

export type M = [number, number, number, number, number, number];
export const ID: M = [1, 0, 0, 1, 0, 0];
/** Produit « a puis b » pour des matrices PDF. */
export const mul = (a: M, b: M): M => [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
];

const inside = (x: number, y: number, boxes: PdfBox[]) => boxes.some((b) => x >= b.x0 - 0.5 && x <= b.x1 + 0.5 && y >= b.y0 - 0.5 && y <= b.y1 + 0.5);

/** Réécrit un flux de contenu sans le texte dont l'origine tombe dans `boxes`. Rend aussi le nombre d'affichages retirés. */
export function stripTextInBoxes(content: Uint8Array, boxes: PdfBox[]): { bytes: Uint8Array; removed: number } {
    const ops = parseOperations(content);
    const kept: Uint8Array[] = [];
    const newline = new Uint8Array([10]);
    let ctm: M = ID;
    const stack: M[] = [];
    let tm: M = ID;
    let tlm: M = ID;
    let leading = 0;
    let removed = 0;

    const origin = () => {
        const t = mul(tm, ctm);
        return { x: t[4], y: t[5] };
    };
    const moveLine = (tx: number, ty: number) => {
        tlm = mul([1, 0, 0, 1, tx, ty], tlm);
        tm = tlm;
    };

    for (const op of ops) {
        let drop = false;
        let replacement: string | null = null;
        switch (op.op) {
            case "q":
                stack.push(ctm);
                break;
            case "Q":
                ctm = stack.pop() ?? ID;
                break;
            case "cm":
                if (op.nums.length === 6) ctm = mul(op.nums as M, ctm);
                break;
            case "BT":
                tm = ID;
                tlm = ID;
                break;
            case "Tm":
                if (op.nums.length === 6) {
                    tm = op.nums as M;
                    tlm = tm;
                }
                break;
            case "Td":
                if (op.nums.length === 2) moveLine(op.nums[0], op.nums[1]);
                break;
            case "TD":
                if (op.nums.length === 2) {
                    leading = -op.nums[1];
                    moveLine(op.nums[0], op.nums[1]);
                }
                break;
            case "TL":
                if (op.nums.length === 1) leading = op.nums[0];
                break;
            case "T*":
                moveLine(0, -leading);
                break;
            case "Tj":
            case "TJ": {
                const o = origin();
                if (inside(o.x, o.y, boxes)) {
                    drop = true;
                    removed++;
                }
                break;
            }
            case "'":
            case '"': {
                moveLine(0, -leading);
                const o = origin();
                if (inside(o.x, o.y, boxes)) {
                    drop = true;
                    removed++;
                    replacement = "T*";
                }
                break;
            }
            default:
                break;
        }
        if (!drop) {
            kept.push(content.subarray(op.start, op.end), newline);
        } else if (replacement) {
            kept.push(new TextEncoder().encode(replacement), newline);
        }
    }
    const total = kept.reduce((s, k) => s + k.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const k of kept) {
        out.set(k, at);
        at += k.length;
    }
    return { bytes: out, removed };
}

/** Contenu décodé (concaténé) d'une page. */
export function pageContent(doc: PDFDocument, page: PDFPage): Uint8Array {
    const budget = new DecodeBudget();
    const contents = page.node.Contents();
    const streams: PDFStream[] = [];
    if (contents instanceof PDFStream) streams.push(contents);
    else if (contents instanceof PDFArray) {
        for (let i = 0; i < contents.size(); i++) {
            const s = doc.context.lookup(contents.get(i));
            if (s instanceof PDFStream) streams.push(s);
        }
    }
    const parts = streams.map((s) => decodeStreamSafely(s, budget));
    const total = parts.reduce((sum, p) => sum + p.length + 1, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
        out[at++] = 10;
    }
    return out;
}

/** Retire le texte situé dans les zones, directement dans le flux de la page (aucune trace dans le fichier). */
export function removeTextFromPage(doc: PDFDocument, page: PDFPage, boxes: PdfBox[]): number {
    const original = pageContent(doc, page);
    const { bytes, removed } = stripTextInBoxes(original, boxes);
    if (removed === 0) return 0;
    const ref: PDFRef = doc.context.register(doc.context.flateStream(bytes));
    page.node.set(PDFName.of("Contents"), ref);
    return removed;
}
