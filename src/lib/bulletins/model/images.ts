/**
 * Images d'un modèle PDF (logo, photo d'identité, tampon, signature scannée) : repérage et retrait réel.
 *
 * Repérage : le flux de dessin de la page est parcouru (et celui de chaque objet de formulaire qu'il peint,
 * jusqu'à 4 niveaux) ; chaque peinture d'image — objet image (« Do ») ou image en ligne (« BI … EI ») — est
 * relevée avec sa zone sur la page. Une image peinte par un objet de formulaire porte la clé de ce formulaire :
 * l'effacer l'efface partout où ce formulaire est peint.
 *
 * Retrait : l'opération de peinture est retirée du flux, et l'objet image lui-même est retiré des ressources
 * (il n'est alors plus recopié dans le bulletin produit). Ce n'est jamais un rectangle blanc posé dessus.
 *
 * Bornes : profondeur des formulaires, nombre d'images et décompression (safe-decode) sont plafonnés ; un nom
 * d'objet introuvable fait refuser le modèle plutôt que de garder une image sans accord.
 */
import { deflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, type PDFDocument, type PDFPage } from "pdf-lib";
import { ID, mul, parseOperations, pageContent, type M } from "./content-stream";
import { DecodeBudget, decodeStreamSafely } from "./safe-decode";
import type { Box } from "./types";

export const MAX_IMAGES = 40;
const MAX_FORM_DEPTH = 4;

export interface PageImage {
    /** Identifiant stable : chemin du flux (« page », « page/Fm1 »…) et rang de la peinture d'image dans ce flux. */
    key: string;
    /** Zone sur la page, origine en haut à gauche (points PDF). */
    box: Box;
    inline: boolean;
}

export class ImageScanError extends Error {}

const GONE = "Une image à effacer n'est plus dans le fichier du modèle : déposez-le de nouveau.";

interface Ctx {
    budget: DecodeBudget;
    images: PageImage[];
    seenKeys: Set<string>;
    pageTop: number;
    pageLeft: number;
}

function xobjectsOf(resources: PDFDict | undefined): PDFDict | undefined {
    if (!resources) return undefined;
    const x = resources.lookup(PDFName.of("XObject"));
    return x instanceof PDFDict ? x : undefined;
}

function subtypeOf(stream: PDFStream): string | null {
    const s = stream.dict.lookup(PDFName.of("Subtype"));
    return s instanceof PDFName ? s.decodeText() : null;
}

/** Zone du carré unité transformé par la matrice, en coordonnées haut-gauche de la page. */
function unitBox(ctm: M, ctx: Ctx): Box {
    const pts = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
    ].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
    const xs = pts.map((p) => p[0] - ctx.pageLeft);
    const ys = pts.map((p) => ctx.pageTop - p[1]);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

function formMatrix(stream: PDFStream): M {
    const m = stream.dict.lookup(PDFName.of("Matrix"));
    if (!(m instanceof PDFArray) || m.size() !== 6) return ID;
    const nums = m.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : NaN));
    return nums.every((n) => Number.isFinite(n)) ? (nums as M) : ID;
}

function push(ctx: Ctx, image: PageImage) {
    // Un formulaire peint plusieurs fois donne la même clé : une seule entrée (la première zone)
    if (ctx.seenKeys.has(image.key)) return;
    ctx.seenKeys.add(image.key);
    if (ctx.images.length >= MAX_IMAGES) throw new ImageScanError(`Le modèle contient plus de ${MAX_IMAGES} images : il ne peut pas servir de modèle.`);
    ctx.images.push(image);
}

function scan(content: Uint8Array, resources: PDFDict | undefined, base: M, path: string, depth: number, ctx: Ctx) {
    let ctm: M = base;
    const stack: M[] = [];
    let rank = 0;
    for (const op of parseOperations(content)) {
        if (op.op === "q") stack.push(ctm);
        else if (op.op === "Q") ctm = stack.pop() ?? base;
        else if (op.op === "cm" && op.nums.length === 6) ctm = mul(op.nums as M, ctm);
        else if (op.op === "BI") push(ctx, { key: `${path}#${rank++}`, box: unitBox(ctm, ctx), inline: true });
        else if (op.op === "Do") {
            const name = op.names[op.names.length - 1];
            const object = name ? xobjectsOf(resources)?.lookup(PDFName.of(name)) : undefined;
            if (!(object instanceof PDFStream)) throw new ImageScanError("Un objet dessiné sur le modèle est introuvable dans le fichier : enregistrez de nouveau le bulletin depuis Word ou Excel.");
            const subtype = subtypeOf(object);
            if (subtype === "Image") push(ctx, { key: `${path}#${rank++}`, box: unitBox(ctm, ctx), inline: false });
            else if (subtype === "Form") {
                if (depth >= MAX_FORM_DEPTH) throw new ImageScanError("Le modèle imbrique trop d'objets de dessin : enregistrez-le de nouveau depuis Word ou Excel.");
                const own = object.dict.lookup(PDFName.of("Resources"));
                scan(decodeStreamSafely(object, ctx.budget), own instanceof PDFDict ? own : resources, mul(formMatrix(object), ctm), `${path}/${name}`, depth + 1, ctx);
            }
        }
    }
}

/** Toutes les images peintes sur la page (lève ImageScanError ou UnsafePdfError si le fichier ne s'y prête pas). */
export function findPageImages(doc: PDFDocument, page: PDFPage): PageImage[] {
    const mb = page.getMediaBox();
    const ctx: Ctx = { budget: new DecodeBudget(), images: [], seenKeys: new Set(), pageTop: mb.y + mb.height, pageLeft: mb.x };
    scan(pageContent(doc, page), page.node.Resources(), ID, "page", 0, ctx);
    return ctx.images;
}

/** Flux sans les peintures d'images de rang `ranks` ; rend aussi les noms d'objets encore peints. */
function stripRanks(content: Uint8Array, resources: PDFDict | undefined, ranks: Set<number>) {
    const parts: Uint8Array[] = [];
    const newline = new Uint8Array([10]);
    const removedNames = new Set<string>();
    const usedNames = new Set<string>();
    let rank = 0;
    let removed = 0;
    for (const op of parseOperations(content)) {
        let isImage = op.op === "BI";
        const name = op.op === "Do" ? op.names[op.names.length - 1] : undefined;
        if (name) {
            const object = xobjectsOf(resources)?.lookup(PDFName.of(name));
            isImage = object instanceof PDFStream && subtypeOf(object) === "Image";
        }
        if (isImage && ranks.has(rank++)) {
            removed++;
            if (name) removedNames.add(name);
            continue;
        }
        if (name) usedNames.add(name);
        parts.push(content.subarray(op.start, op.end), newline);
    }
    const bytes = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let at = 0;
    for (const p of parts) {
        bytes.set(p, at);
        at += p.length;
    }
    return { bytes, removedNames, usedNames, removed };
}

/**
 * Noms peints (après réécriture) par TOUS les flux qui lisent ce dictionnaire de ressources : les pages qui
 * l'utilisent et les formulaires sans ressources propres qu'il contient (ils héritent de celles de l'appelant).
 */
function namesPaintedFrom(doc: PDFDocument, resources: PDFDict, budget: DecodeBudget): Set<string> {
    const used = new Set<string>();
    const scan = (bytes: Uint8Array) => {
        for (const op of parseOperations(bytes)) if (op.op === "Do" && op.names.length) used.add(op.names[op.names.length - 1]);
    };
    for (const page of doc.getPages()) if (page.node.Resources() === resources) scan(pageContent(doc, page));
    const seen = new Set<PDFStream>();
    for (const [, raw] of xobjectsOf(resources)?.entries() ?? []) {
        const object = doc.context.lookup(raw);
        if (!(object instanceof PDFStream) || seen.has(object) || subtypeOf(object) !== "Form") continue;
        seen.add(object);
        if (object.dict.lookup(PDFName.of("Resources")) instanceof PDFDict) continue; // ressources propres : autre dictionnaire
        scan(decodeStreamSafely(object, budget));
    }
    return used;
}

/**
 * Retire de la liste des ressources les objets images qui ne sont plus peints : ils ne seront plus recopiés.
 * Un nom n'est retiré que si AUCUN flux qui partage ce dictionnaire ne le peint encore (un logo gardé reste).
 */
function dropUnused(doc: PDFDocument, resources: PDFDict | undefined, removedNames: Set<string>, budget: DecodeBudget) {
    const xobjects = xobjectsOf(resources);
    if (!xobjects || !resources || removedNames.size === 0) return;
    const stillPainted = namesPaintedFrom(doc, resources, budget);
    for (const name of removedNames) if (!stillPainted.has(name)) xobjects.delete(PDFName.of(name));
}

/**
 * Retire réellement les images dont la clé est donnée : peinture retirée du flux (page ou formulaire) et objet
 * image retiré des ressources. Rend le nombre de peintures retirées ; lève ImageScanError si une clé n'existe plus.
 */
export function removeImagesFromPage(doc: PDFDocument, page: PDFPage, keys: string[]): number {
    if (keys.length === 0) return 0;
    const known = new Set(findPageImages(doc, page).map((i) => i.key));
    if (keys.some((k) => !known.has(k))) throw new ImageScanError(GONE);
    const byPath = new Map<string, Set<number>>();
    for (const key of keys) {
        const at = key.lastIndexOf("#");
        const set = byPath.get(key.slice(0, at)) ?? new Set<number>();
        set.add(Number(key.slice(at + 1)));
        byPath.set(key.slice(0, at), set);
    }
    const budget = new DecodeBudget();
    let removed = 0;
    for (const [path, ranks] of byPath) {
        const segments = path.split("/").slice(1);
        let resources = page.node.Resources();
        if (segments.length === 0) {
            const result = stripRanks(pageContent(doc, page), resources, ranks);
            page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(result.bytes)));
            dropUnused(doc, resources, result.removedNames, budget);
            removed += result.removed;
            continue;
        }
        // Descente jusqu'au formulaire visé ; son flux est réécrit sans l'image
        let ref: PDFRef | null = null;
        let form: PDFStream | null = null;
        for (const name of segments) {
            const raw = xobjectsOf(resources)?.get(PDFName.of(name));
            const object = raw ? doc.context.lookup(raw) : undefined;
            if (!(object instanceof PDFStream)) throw new ImageScanError(GONE);
            ref = raw instanceof PDFRef ? raw : null;
            form = object;
            const own = object.dict.lookup(PDFName.of("Resources"));
            if (own instanceof PDFDict) resources = own;
        }
        if (!form || !ref) throw new ImageScanError("Une image à effacer est dans un objet du modèle qui ne peut pas être modifié : déposez un PDF exporté depuis Word ou Excel.");
        const result = stripRanks(decodeStreamSafely(form, budget), resources, ranks);
        const dict = form.dict.clone(doc.context);
        dict.set(PDFName.of("Filter"), PDFName.of("FlateDecode"));
        dict.delete(PDFName.of("DecodeParms"));
        doc.context.assign(ref, PDFRawStream.of(dict, deflateSync(result.bytes)));
        dropUnused(doc, resources, result.removedNames, budget);
        removed += result.removed;
    }
    return removed;
}
