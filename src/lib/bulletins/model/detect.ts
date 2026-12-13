/**
 * Détection de la mise en page d'un bulletin à partir de ce qui a été lu
 * (mots positionnés et traits) : colonnes du tableau, lignes de matières,
 * cases d'identité, moyennes, zone de signature.
 *
 * Source unique pour le PDF et pour l'image (la lecture rend la même
 * structure). Rien n'est deviné : chaque case porte une confiance, et ce qui
 * n'est pas reconnu reste absent (avertissement), jamais inventé.
 */
import { FOOTER_KINDS, findLabels, type LabelHit, type LabelKind } from "./labels";
import { matchSubject, type SubjectCandidate } from "./subjects";
import { cleanBoxesFor } from "./plan";
import { reviewImages, reviewTexts } from "./strays";
import { parseFrenchNumber, normalizeText } from "./text";
import {
    boxBottom,
    boxRight,
    type Box,
    type ColumnKind,
    type FieldKind,
    type LayoutColumn,
    type LayoutField,
    type LayoutRow,
    type ReadLine,
    type ReadPage,
    type ReadWord,
    type TemplateLayout,
    COLUMN_KIND_LABELS,
    REVIEW_VERSION,
    cellBox,
} from "./types";

// ─────────────────────────── Géométrie ───────────────────────────

const VALUE_COLUMNS: ColumnKind[] = ["coef", "mi", "dev1", "dev2", "avg"];

function unionBox(boxes: Box[]): Box {
    const x0 = Math.min(...boxes.map((b) => b.x));
    const y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map(boxRight));
    const y1 = Math.max(...boxes.map(boxBottom));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function centerY(b: Box): number {
    return b.y + b.h / 2;
}
function centerX(b: Box): number {
    return b.x + b.w / 2;
}

const isFiller = (text: string) => /^[\s.…_\-–—:;·•*]+$/.test(text);

interface Chunk {
    words: ReadWord[];
    box: Box;
    text: string;
}

function makeChunk(words: ReadWord[]): Chunk {
    return { words, box: unionBox(words.map((w) => w.box)), text: words.map((w) => w.text).join(" ") };
}

interface Segments {
    v: ReadLine[];
    h: ReadLine[];
}

/** Traits verticaux et horizontaux, doublons fusionnés. */
function splitSegments(lines: ReadLine[]): Segments {
    const v: ReadLine[] = [];
    const h: ReadLine[] = [];
    for (const l of lines) {
        const dx = Math.abs(l.x1 - l.x0);
        const dy = Math.abs(l.y1 - l.y0);
        if (dx <= 1 && dy >= 6) v.push({ x0: l.x0, x1: l.x0, y0: Math.min(l.y0, l.y1), y1: Math.max(l.y0, l.y1) });
        else if (dy <= 1 && dx >= 6) h.push({ y0: l.y0, y1: l.y0, x0: Math.min(l.x0, l.x1), x1: Math.max(l.x0, l.x1) });
    }
    return { v, h };
}

/** Découpe les mots en morceaux : même ligne, sans grand blanc ni trait vertical entre eux. */
function buildChunks(words: ReadWord[], vlines: ReadLine[]): Chunk[] {
    const sorted = [...words].filter((w) => w.text.trim().length > 0).sort((a, b) => centerY(a.box) - centerY(b.box));
    const lines: ReadWord[][] = [];
    for (const w of sorted) {
        const line = lines.find((l) => {
            const ref = l[0].box;
            return Math.abs(centerY(ref) - centerY(w.box)) <= Math.max(ref.h, w.box.h) * 0.5;
        });
        if (line) line.push(w);
        else lines.push([w]);
    }
    const chunks: Chunk[] = [];
    for (const line of lines) {
        line.sort((a, b) => a.box.x - b.box.x);
        let current: ReadWord[] = [];
        for (const w of line) {
            const prev = current[current.length - 1];
            if (prev) {
                const gap = w.box.x - boxRight(prev.box);
                const height = Math.max(prev.box.h, w.box.h);
                const cut = vlines.some((l) => l.x0 > boxRight(prev.box) - 0.5 && l.x0 < w.box.x + 0.5 && l.y0 <= centerY(w.box) && l.y1 >= centerY(w.box));
                if (gap > height * 1.3 || cut) {
                    chunks.push(makeChunk(current));
                    current = [];
                }
            }
            current.push(w);
        }
        if (current.length > 0) chunks.push(makeChunk(current));
    }
    return chunks;
}

// ─────────────────────────── Colonnes ───────────────────────────

interface HeaderCandidate {
    kind: LabelKind;
    score: number;
    box: Box;
    text: string;
}

function ocrFactor(words: ReadWord[]): number {
    const avg = words.reduce((s, w) => s + w.confidence, 0) / Math.max(1, words.length);
    return Math.min(1, avg / 0.85);
}

function headerCandidates(chunks: Chunk[]): HeaderCandidate[] {
    const out: HeaderCandidate[] = [];
    const push = (words: ReadWord[], hit: LabelHit) => {
        const sel = words.slice(hit.start, hit.end + 1).filter((w) => !isFiller(w.text));
        if (sel.length === 0) return;
        out.push({ kind: hit.kind, score: hit.score * ocrFactor(sel), box: unionBox(sel.map((w) => w.box)), text: sel.map((w) => w.text).join(" ") });
    };
    for (const chunk of chunks) {
        for (const hit of findLabels(chunk.words.map((w) => w.text), ["column"])) push(chunk.words, hit);
    }
    // En-têtes sur deux lignes (« Moy. » au-dessus de « interro. »)
    for (const a of chunks) {
        for (const b of chunks) {
            if (a === b) continue;
            const gap = b.box.y - boxBottom(a.box);
            if (gap < -1 || gap > Math.max(a.box.h, b.box.h) * 0.9) continue;
            const overlap = Math.min(boxRight(a.box), boxRight(b.box)) - Math.max(a.box.x, b.box.x);
            if (overlap < Math.min(a.box.w, b.box.w) * 0.4) continue;
            const words = [...a.words, ...b.words];
            const hits = findLabels(words.map((w) => w.text), ["column"]).filter((h) => h.start === 0 && h.end === words.length - 1);
            for (const hit of hits) push(words, hit);
        }
    }
    return out;
}

/** Retire les candidats contenus dans un candidat plus large de la même zone. */
function dedupeCandidates(list: HeaderCandidate[]): HeaderCandidate[] {
    return list.filter(
        (c) =>
            !list.some(
                (o) =>
                    o !== c &&
                    o.box.w * o.box.h > c.box.w * c.box.h * 1.01 &&
                    c.box.x >= o.box.x - 0.5 &&
                    boxRight(c.box) <= boxRight(o.box) + 0.5 &&
                    c.box.y >= o.box.y - 0.5 &&
                    boxBottom(c.box) <= boxBottom(o.box) + 0.5,
            ),
    );
}

interface Header {
    items: HeaderCandidate[];
    y0: number;
    y1: number;
}

function findHeader(candidates: HeaderCandidate[]): Header | null {
    let best: Header | null = null;
    let bestScore = 0;
    for (const seed of candidates) {
        const band = { y0: seed.box.y - 4, y1: boxBottom(seed.box) + 4 };
        const items = candidates.filter((c) => centerY(c.box) >= band.y0 && centerY(c.box) <= band.y1);
        const kinds = new Set(items.map((i) => i.kind));
        const valueKinds = VALUE_COLUMNS.filter((k) => kinds.has(k)).length;
        if (valueKinds < 2 || !(kinds.has("avg") || kinds.has("coef"))) continue;
        const score = valueKinds * 10 + (kinds.has("subject") ? 3 : 0) + items.length - seed.box.y / 10000;
        if (score > bestScore) {
            bestScore = score;
            best = { items, y0: Math.min(...items.map((i) => i.box.y)), y1: Math.max(...items.map((i) => boxBottom(i.box))) };
        }
    }
    return best;
}

let idCounter = 0;
const nextId = (prefix: string) => `${prefix}${++idCounter}`;

function buildColumns(header: Header, vlines: ReadLine[], page: ReadPage, warnings: string[]): LayoutColumn[] {
    const bandMid = (header.y0 + header.y1) / 2;
    const xs = [...new Set(vlines.filter((l) => l.y0 <= bandMid + 1 && l.y1 >= bandMid - 1).map((l) => Math.round(l.x0 * 10) / 10))].sort((a, b) => a - b);
    const items = [...header.items].sort((a, b) => a.box.x - b.box.x);

    // Un même intitulé deux fois : le premier garde son rôle (confiance réduite), les autres sont écartés.
    const seen = new Map<LabelKind, number>();
    const columns: LayoutColumn[] = [];
    items.forEach((item, index) => {
        const duplicate = seen.has(item.kind) && item.kind !== "ignored";
        const cx = centerX(item.box);
        const left = [...xs].reverse().find((x) => x < cx - 1 && x <= item.box.x + 1);
        const right = xs.find((x) => x > cx + 1 && x >= boxRight(item.box) - 1);
        let x0: number;
        let x1: number;
        let geometry = 1;
        if (left !== undefined && right !== undefined) {
            x0 = left;
            x1 = right;
        } else {
            const prev = items[index - 1];
            const next = items[index + 1];
            x0 = left ?? (prev ? (boxRight(prev.box) + item.box.x) / 2 : Math.max(0, item.box.x - 6));
            x1 = right ?? (next ? (boxRight(item.box) + next.box.x) / 2 : Math.min(page.width, boxRight(item.box) + 6));
            geometry = 0.85;
        }
        const column: LayoutColumn = {
            id: nextId("c"),
            kind: duplicate ? "ignored" : (item.kind as ColumnKind),
            label: item.text,
            x0,
            x1,
            confidence: Math.min(1, item.score) * geometry,
            confirmed: false,
        };
        if (duplicate) {
            column.note = `Intitulé « ${item.text} » en double : colonne laissée vide.`;
            const firstIndex = seen.get(item.kind) as number;
            columns[firstIndex].confidence = Math.min(columns[firstIndex].confidence, 0.6);
            columns[firstIndex].note = `Plusieurs colonnes « ${columns[firstIndex].label} » : vérifiez laquelle est la bonne.`;
            warnings.push(`Plusieurs colonnes « ${item.text} » : vérifiez les colonnes.`);
        } else {
            seen.set(item.kind, columns.length);
        }
        columns.push(column);
    });

    // Colonne des matières : celle de l'intitulé, sinon l'espace à gauche de la première colonne
    if (!columns.some((c) => c.kind === "subject")) {
        const first = columns[0];
        const leftEdge = xs.find((x) => x < first.x0 - 4);
        if (leftEdge !== undefined) {
            columns.unshift({
                id: nextId("c"),
                kind: "subject",
                label: "(colonne de gauche)",
                x0: leftEdge,
                x1: first.x0,
                confidence: 0.7,
                confirmed: false,
                note: "Pas d'intitulé « Matières » : la colonne de gauche est prise pour la colonne des matières.",
            });
        }
    }
    return columns.sort((a, b) => a.x0 - b.x0);
}

// ─────────────────────────── Lignes ───────────────────────────

function mergeYs(values: number[], tolerance = 1.2): number[] {
    const sorted = [...values].sort((a, b) => a - b);
    const out: number[] = [];
    for (const v of sorted) {
        if (out.length === 0 || v - out[out.length - 1] > tolerance) out.push(v);
    }
    return out;
}

function chunkIsFooter(chunk: Chunk): boolean {
    const hits = findLabels(chunk.words.map((w) => w.text), ["field"]);
    if (hits.some((h) => FOOTER_KINDS.has(h.kind))) return true;
    return /^\s*(total|totaux)\b/i.test(normalizeText(chunk.text));
}

interface BodyRows {
    rows: { y0: number; y1: number }[];
    /** Bas de la zone du tableau (dernière ligne de matière). */
    bottom: number;
}

function buildBodyRows(header: Header, columns: LayoutColumn[], hlines: ReadLine[], chunks: Chunk[]): BodyRows {
    const x0 = Math.min(...columns.map((c) => c.x0));
    const x1 = Math.max(...columns.map((c) => c.x1));
    const span = x1 - x0;
    const spanning = hlines.filter((l) => Math.min(l.x1, x1) - Math.max(l.x0, x0) >= span * 0.6 && l.y0 >= header.y1 - 0.5);
    const ys = mergeYs(spanning.map((l) => l.y0));
    const footerBands = (a: number, b: number) => chunks.some((c) => centerY(c.box) > a && centerY(c.box) < b && centerX(c.box) >= x0 - 2 && centerX(c.box) <= x1 + 2 && chunkIsFooter(c));
    const rows: { y0: number; y1: number }[] = [];
    if (ys.length >= 2) {
        const bands = ys.slice(0, -1).map((y, i) => ({ y0: y, y1: ys[i + 1] })).filter((b) => b.y1 - b.y0 >= 6);
        const heights = bands.map((b) => b.y1 - b.y0).sort((a, b) => a - b);
        const median = heights[Math.floor(heights.length / 2)] ?? 0;
        for (const band of bands) {
            const h = band.y1 - band.y0;
            if (footerBands(band.y0, band.y1)) break;
            if (rows.length > 0 && (h > median * 1.6 || h < median * 0.55)) break;
            rows.push(band);
        }
    } else {
        // Sans traits : une ligne par texte de la colonne des matières
        const subjectColumn = columns.find((c) => c.kind === "subject") ?? columns[0];
        const texts = chunks
            .filter((c) => c.box.y > header.y1 - 1 && centerX(c.box) >= subjectColumn.x0 && centerX(c.box) <= subjectColumn.x1 && !isFiller(c.text))
            .sort((a, b) => a.box.y - b.box.y);
        for (const [i, t] of texts.entries()) {
            if (chunkIsFooter(t)) break;
            const next = texts[i + 1];
            rows.push({ y0: i === 0 ? t.box.y - 2 : rows[i - 1].y1, y1: next ? (boxBottom(t.box) + next.box.y) / 2 : boxBottom(t.box) + 2 });
        }
    }
    return { rows, bottom: rows.length > 0 ? rows[rows.length - 1].y1 : header.y1 };
}

// ─────────────────────────── Cases isolées ───────────────────────────

function nearestObstacleRight(chunks: Chunk[], chunk: Chunk, fromX: number): number | null {
    let best: number | null = null;
    for (const other of chunks) {
        if (other === chunk || isFiller(other.text)) continue;
        if (Math.abs(centerY(other.box) - centerY(chunk.box)) > chunk.box.h * 0.6) continue;
        if (other.box.x > fromX + 1 && (best === null || other.box.x < best)) best = other.box.x;
    }
    return best;
}

function enclosingHorizontals(hlines: ReadLine[], box: Box): { top: number | null; bottom: number | null } {
    const mid = centerX(box);
    const candidates = hlines.filter((l) => l.x0 <= mid && l.x1 >= mid);
    const above = candidates.filter((l) => l.y0 <= box.y + 1 && box.y - l.y0 <= 14).map((l) => l.y0);
    const below = candidates.filter((l) => l.y0 >= boxBottom(box) - 1 && l.y0 - boxBottom(box) <= 14).map((l) => l.y0);
    return { top: above.length ? Math.max(...above) : null, bottom: below.length ? Math.min(...below) : null };
}

function detectFields(chunks: Chunk[], page: ReadPage, seg: Segments, tableBand: { y0: number; y1: number } | null, tableXs: { x0: number; x1: number } | null, labelSink: Box[]): LayoutField[] {
    const found: LayoutField[] = [];
    for (const chunk of chunks) {
        const inTable = tableBand && tableXs && centerY(chunk.box) >= tableBand.y0 && centerY(chunk.box) <= tableBand.y1 && centerX(chunk.box) >= tableXs.x0 - 2 && centerX(chunk.box) <= tableXs.x1 + 2;
        if (inTable) continue;
        const words = chunk.words;
        // Un même intitulé répété dans le morceau fait partie de la valeur (« Trimestre : 1er trimestre »)
        const hits = findLabels(words.map((w) => w.text), ["field"]).filter((h, i, all) => all.findIndex((o) => o.kind === h.kind) === i);
        hits.forEach((hit, index) => {
            const labelWords = words.slice(hit.start, hit.end + 1).filter((w) => !isFiller(w.text));
            if (labelWords.length === 0) return;
            // La ponctuation qui suit l'intitulé (« : ») fait partie de l'intitulé : jamais effacée
            let labelEnd = hit.end;
            while (labelEnd + 1 < words.length && /^[:;–—-]+$/.test(words[labelEnd + 1].text)) labelEnd++;
            const labelBox = unionBox([...labelWords, ...words.slice(hit.end + 1, labelEnd + 1)].map((w) => w.box));
            const kind = hit.kind as FieldKind;
            labelSink.push(labelBox);

            if (kind === "signature") {
                found.push(signatureField(labelBox, chunk, chunks, page, hit.score * ocrFactor(labelWords)));
                return;
            }

            let x0 = boxRight(labelBox) + 2.5;
            let quality = 1;
            let note: string | undefined;
            // Fin de la zone de valeur : prochain intitulé de la ligne, prochain texte, trait vertical, bord de page
            const nextHit = hits[index + 1];
            const stops: number[] = [page.width - 24];
            if (nextHit) stops.push(words[nextHit.start].box.x - 2);
            const obstacle = nearestObstacleRight(chunks, chunk, boxRight(chunk.box) - 0.01);
            if (obstacle !== null) stops.push(obstacle - 2);
            const verticalRight = seg.v.filter((l) => l.x0 > x0 + 4 && l.y0 <= centerY(labelBox) && l.y1 >= centerY(labelBox)).map((l) => l.x0);
            if (verticalRight.length) stops.push(Math.min(...verticalRight) - 0.8);
            // Points de conduite juste après l'intitulé : ils délimitent la case voulue par le modèle
            const leader = words[labelEnd + 1];
            if (leader && /^[.…_]{3,}$/.test(leader.text)) stops.push(boxRight(leader.box) + 1);
            let x1 = Math.min(...stops);
            let top = labelBox.y - 1;
            let bottom = boxBottom(labelBox) + 1;
            const bounds = enclosingHorizontals(seg.h, labelBox);
            if (bounds.top !== null) top = Math.min(top, bounds.top + 0.8);
            if (bounds.bottom !== null) bottom = Math.max(bottom, bounds.bottom - 0.8);

            // Intitulé seul dans sa case (tableau) : la valeur est dans la case voisine de droite
            const leftWall = [...seg.v].filter((l) => l.x0 <= labelBox.x + 1 && l.y0 <= centerY(labelBox) && l.y1 >= centerY(labelBox)).map((l) => l.x0);
            const rightWall = seg.v.filter((l) => l.x0 >= boxRight(labelBox) - 1 && l.y0 <= centerY(labelBox) && l.y1 >= centerY(labelBox)).map((l) => l.x0);
            if (leftWall.length && rightWall.length) {
                const cellRight = Math.min(...rightWall);
                const filled = cellRight - boxRight(labelBox) < 14;
                if (filled) {
                    const nextWalls = seg.v.filter((l) => l.x0 > cellRight + 4 && l.y0 <= centerY(labelBox) && l.y1 >= centerY(labelBox)).map((l) => l.x0);
                    x0 = cellRight + 0.8;
                    x1 = nextWalls.length ? Math.min(...nextWalls) - 0.8 : Math.min(page.width - 24, cellRight + 120);
                    quality = nextWalls.length ? 1 : 0.8;
                }
            }

            if (x1 - x0 < 24) {
                quality = 0.4;
                note = "Pas de place visible pour la valeur à droite de l'intitulé : placez la case.";
                x1 = Math.max(x0 + 24, x1);
            }
            const box: Box = { x: x0, y: top, w: x1 - x0, h: Math.max(6, bottom - top) };
            found.push({
                id: nextId("f"),
                kind,
                label: labelWords.map((w) => w.text).join(" "),
                box,
                confidence: Math.min(1, hit.score * ocrFactor(labelWords)) * quality,
                confirmed: false,
                note,
            });
        });
    }
    return resolveDuplicateFields(found);
}

function signatureField(labelBox: Box, chunk: Chunk, chunks: Chunk[], page: ReadPage, score: number): LayoutField {
    const width = Math.max(150, labelBox.w * 1.5);
    const x = Math.max(8, Math.min(centerX(labelBox) - width / 2, page.width - width - 8));
    let limit = Math.min(page.height - 12, boxBottom(labelBox) + 93);
    for (const other of chunks) {
        if (other === chunk || isFiller(other.text)) continue;
        if (other.box.y > boxBottom(labelBox) && other.box.y < limit && boxRight(other.box) > x && other.box.x < x + width) limit = other.box.y - 2;
    }
    const y = boxBottom(labelBox) + 3;
    const h = limit - y;
    const tooSmall = h < 52;
    return {
        id: nextId("f"),
        kind: "signature",
        label: chunk.words.map((w) => w.text).join(" "),
        box: { x, y, w: width, h: Math.max(30, h) },
        confidence: Math.min(1, score) * (tooSmall ? 0.5 : 1),
        confirmed: false,
        note: tooSmall ? "Espace réduit sous la mention : vérifiez la zone de signature." : undefined,
    };
}

/** Une case par type : si plusieurs intitulés équivalents existent, la case la plus haute est gardée et signalée. */
function resolveDuplicateFields(list: LayoutField[]): LayoutField[] {
    const out: LayoutField[] = [];
    const groups = new Map<FieldKind, LayoutField[]>();
    for (const f of list) groups.set(f.kind, [...(groups.get(f.kind) ?? []), f]);
    for (const [kind, items] of groups) {
        const sorted = [...items].sort((a, b) => b.confidence - a.confidence || a.box.y - b.box.y);
        const [first, ...rest] = sorted;
        if (rest.length > 0) {
            first.confidence = Math.min(first.confidence, 0.6);
            first.note = `Plusieurs intitulés « ${first.label} » trouvés (${kind}) : vérifiez que c'est la bonne case.`;
        }
        out.push(first);
    }
    return out;
}

// ─────────────────────────── Lecture des valeurs d'un bulletin rempli ───────────────────────────

export interface SampleRow {
    rowId: string;
    printedLabel: string | null;
    cells: Partial<Record<ColumnKind, string>>;
}

export interface Sample {
    rows: SampleRow[];
    fields: Partial<Record<FieldKind, string>>;
}

function wordsIn(words: ReadWord[], box: Box): ReadWord[] {
    return words
        .filter((w) => centerX(w.box) >= box.x && centerX(w.box) <= boxRight(box) && centerY(w.box) >= box.y && centerY(w.box) <= boxBottom(box))
        .sort((a, b) => a.box.x - b.box.x);
}

export function wordsText(words: ReadWord[]): string {
    return words
        .filter((w) => !isFiller(w.text))
        .map((w) => w.text)
        .join(" ")
        .trim();
}

/** Valeurs déjà présentes dans les cases du modèle (bulletin rempli). */
export function extractSample(page: ReadPage, layout: TemplateLayout): Sample {
    const rows: SampleRow[] = layout.rows.map((row) => {
        const cells: Partial<Record<ColumnKind, string>> = {};
        for (const col of layout.columns) {
            if (col.kind === "subject" || col.kind === "ignored") continue;
            const text = wordsText(wordsIn(page.words, { x: col.x0, y: row.y0, w: col.x1 - col.x0, h: row.y1 - row.y0 }));
            if (text.length > 0) cells[col.kind] = text;
        }
        return { rowId: row.id, printedLabel: row.printedLabel, cells };
    });
    const fields: Partial<Record<FieldKind, string>> = {};
    for (const f of layout.fields) {
        if (f.kind === "signature") continue;
        const text = wordsText(wordsIn(page.words, f.box));
        if (text.length > 0) fields[f.kind] = text;
    }
    return { rows, fields };
}

function sampleIsFilled(sample: Sample): boolean {
    return sample.rows.some((r) => (["mi", "dev1", "dev2", "avg"] as const).some((k) => r.cells[k] !== undefined && parseFrenchNumber(r.cells[k] as string) !== null));
}

// ─────────────────────────── Point d'entrée ───────────────────────────

export interface DetectionResult {
    layout: TemplateLayout;
    sample: Sample;
    /** Textes d'un modèle rempli qu'on ne peut pas effacer sans risque (le dépôt est alors refusé). */
}

/** Lit la mise en page d'un bulletin à partir de la page lue. */
export function detectLayout(page: ReadPage, subjects: SubjectCandidate[]): DetectionResult {
    idCounter = 0;
    const warnings: string[] = [];
    const seg = splitSegments(page.lines);
    const chunks = buildChunks(page.words, seg.v);

    const header = findHeader(dedupeCandidates(headerCandidates(chunks)));
    let columns: LayoutColumn[] = [];
    let rows: LayoutRow[] = [];
    let headerBand: { y0: number; y1: number } | null = null;
    let tableBand: { y0: number; y1: number } | null = null;
    let tableXs: { x0: number; x1: number } | null = null;

    if (!header) {
        warnings.push("Le tableau des matières n'a pas été reconnu : aucun intitulé de colonne (Coef, Moy…) trouvé.");
    } else {
        columns = buildColumns(header, seg.v, page, warnings);
        const above = seg.h.filter((l) => l.y0 <= header.y0 + 1 && header.y0 - l.y0 <= 14 && l.x1 - l.x0 > 30).map((l) => l.y0);
        const below = seg.h.filter((l) => l.y0 >= header.y1 - 1 && l.y0 - header.y1 <= 16 && l.x1 - l.x0 > 30).map((l) => l.y0);
        headerBand = { y0: above.length ? Math.max(...above) : header.y0 - 2, y1: below.length ? Math.min(...below) : header.y1 + 2 };
        const body = buildBodyRows(headerBand ? { ...header, y1: headerBand.y1 } : header, columns, seg.h, chunks);
        const subjectColumn = columns.find((c) => c.kind === "subject");
        rows = body.rows.map((band) => {
            const labelWords = subjectColumn ? wordsIn(page.words, { x: subjectColumn.x0, y: band.y0, w: subjectColumn.x1 - subjectColumn.x0, h: band.y1 - band.y0 }) : [];
            const printed = wordsText(labelWords);
            const base: LayoutRow = { id: nextId("r"), y0: band.y0, y1: band.y1, printedLabel: printed.length > 0 ? printed : null, subjectId: null, subjectConfidence: 0 };
            if (printed.length > 0) {
                const match = matchSubject(printed, subjects);
                if (match.ok) {
                    base.subjectId = match.subjectId;
                    base.subjectConfidence = match.score;
                }
            }
            return base;
        });
        if (rows.length === 0) warnings.push("Aucune ligne de matière n'a été reconnue sous les intitulés du tableau.");
        // Deux lignes rapprochées de la même matière : ambiguïté, rien n'est deviné
        const used = new Map<string, LayoutRow>();
        for (const r of rows) {
            if (!r.subjectId) continue;
            if (used.has(r.subjectId)) {
                warnings.push(`La matière « ${r.printedLabel} » apparaît sur deux lignes du modèle.`);
                r.subjectId = null;
                r.subjectConfidence = 0;
            } else used.set(r.subjectId, r);
        }
        tableXs = { x0: Math.min(...columns.map((c) => c.x0)), x1: Math.max(...columns.map((c) => c.x1)) };
        tableBand = { y0: headerBand.y0 - 1, y1: body.bottom + 0.5 };
    }

    const labelBoxes: Box[] = [];
    const fields = detectFields(chunks, page, seg, tableBand, tableXs, labelBoxes);

    // Fond des cases : couleur du rectangle plein qui couvre la première cellule de valeur
    let cellFill: [number, number, number] = [1, 1, 1];
    const firstValue = columns.find((c) => VALUE_COLUMNS.includes(c.kind));
    if (firstValue && rows[0]) {
        const cx = (firstValue.x0 + firstValue.x1) / 2;
        const cy = (rows[0].y0 + rows[0].y1) / 2;
        const covering = [...page.fills].reverse().find((f) => cx >= f.box.x && cx <= boxRight(f.box) && cy >= f.box.y && cy <= boxBottom(f.box));
        if (covering) cellFill = covering.color;
    }

    const layout: TemplateLayout = {
        version: 1,
        page: { width: page.width, height: page.height },
        source: page.source,
        cellFill,
        header: headerBand,
        columns,
        rows,
        fields,
        filled: false,
        warnings,
    };
    const sample = extractSample(page, layout);
    layout.filled = sampleIsFilled(sample);
    // « Rien gardé sans accord » : pour TOUT modèle, textes non reconnus et images sont présentés à l'école
    {
        // Textes reconnus avec certitude : intitulés de cases, en-têtes de colonnes, matières imprimées EXACTES
        const recognized: Box[] = [...labelBoxes, ...(header ? header.items.map((i) => i.box) : [])];
        const subjectColumn = columns.find((c) => c.kind === "subject");
        if (subjectColumn) for (const row of rows) if (row.subjectId && row.subjectConfidence >= 1) recognized.push({ x: subjectColumn.x0, y: row.y0, w: subjectColumn.x1 - subjectColumn.x0, h: row.y1 - row.y0 });
        const review = reviewTexts({ page, layout, sample, recognized });
        if (layout.filled) {
            layout.extraClean = review.extraClean;
            layout.sampleValueBoxes = review.sampleValueBoxes;
        }
        const items = [...review.items, ...reviewImages(page, layout)];
        if (items.length > 0) layout.textReview = { items };
        layout.reviewVersion = REVIEW_VERSION;
    }
    // Texte imprimé que les cases ne doivent jamais recouvrir (contrôle des cases posées à la main)
    const cleaned = cleanBoxesFor(layout);
    layout.keepOut = page.words
        .filter((w) => !cleaned.some((b) => centerX(w.box) >= b.x - 0.5 && centerX(w.box) <= boxRight(b) + 0.5 && centerY(w.box) >= b.y - 0.5 && centerY(w.box) <= boxBottom(b) + 0.5))
        .map((w) => w.box);
    return { layout, sample };
}

/**
 * Dessins (traits, formes, images) À L'INTÉRIEUR d'une case de valeur du tableau : ils resteraient sous les notes
 * écrites par l'application, le modèle est donc refusé. Les bordures du tableau et un fond qui couvre toute la
 * case ne sont pas à l'intérieur. Rend un message par case touchée (au plus 3).
 */
export function drawingsInCells(page: ReadPage, layout: TemplateLayout): string[] {
    const marks = [...(page.marks ?? []), ...(page.images ?? []).map((i) => i.box)];
    if (marks.length === 0) return [];
    const problems: string[] = [];
    for (const row of layout.rows) {
        for (const column of layout.columns) {
            if (column.kind === "subject" || column.kind === "ignored") continue;
            const cell = cellBox(column, row, 1.5);
            const hit = marks.some((m) => m.x >= cell.x && m.y >= cell.y && boxRight(m) <= boxRight(cell) && boxBottom(m) <= boxBottom(cell));
            if (!hit) continue;
            problems.push(`ligne « ${row.printedLabel ?? "sans matière"} », colonne « ${COLUMN_KIND_LABELS[column.kind]} »`);
            if (problems.length >= 3) return problems;
        }
    }
    return problems;
}
