/**
 * Étape « Textes du bulletin d'exemple » : tout texte d'un modèle REMPLI qui n'est pas dans une case de valeur
 * ni reconnu avec certitude comme texte du modèle est présenté à l'école, qui choisit « garder » ou « effacer ».
 *
 * Reconnus avec certitude (jamais présentés) : intitulés reconnus (colonnes, cases d'identité, signature),
 * noms des matières imprimés, et texte institutionnel AU-DESSUS du tableau (République, ministère, nom, devise,
 * adresse de l'école) pourvu qu'il ne contienne ni chiffre, ni date, ni mot de l'identité de l'élève d'exemple,
 * ni intitulé non retenu. Tout le reste est présenté ; le texte à chiffre, à date, à identité ou qui suit un
 * intitulé non retenu (naissance, parent, téléphone, mention, absences, appréciation, rang, effectif…) est
 * PRÉ-COCHÉ « effacer ». Les textes « effacer » deviennent des zones nettoyées.
 * Dans le corps du tableau, hors colonne des matières, les mots sont simplement ajoutés aux zones nettoyées.
 * Fonction pure.
 */
import { cleanBoxesFor } from "./plan";
import type { Sample } from "./detect";
import { normalizeText } from "./text";
import { boxBottom, boxRight, type Box, type ReadPage, type ReadWord, type ReviewText, type TemplateLayout } from "./types";

export interface TextReviewResult {
    extraClean: Box[];
    items: ReviewText[];
    sampleValueBoxes: Array<{ text: string; box: Box }>;
}

/** Mots (normalisés) qui annoncent une information hors du bulletin décidé (§9quinquies) ou personnelle. */
const FORBIDDEN_TOKENS = new Set([
    "naissance", "nee", "parent", "parents", "tuteur", "tutrice", "tuteurs", "telephone", "tel", "tels", "mention", "sexe", "absence", "absences", "retard", "retards",
    "appreciation", "appreciations", "decision", "conseil", "observation", "observations", "rang", "effectif", "incident", "incidents", "sanction", "sanctions", "adresse", "contact",
    "lieu", "nationalite", "redoublant", "boursier", "pere", "mere", "email", "mail",
]);

const DATE = /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/;
/** « Né(e) le », « né le », « née le » : la naissance de l'élève. */
const BORN = /\bn[ée]\s*\(e\)|\bn[ée]e?\s+le\b/i;

const centerX = (b: Box) => b.x + b.w / 2;
const centerY = (b: Box) => b.y + b.h / 2;
const inside = (b: Box, x: number, y: number) => x >= b.x - 0.5 && x <= boxRight(b) + 0.5 && y >= b.y - 0.5 && y <= boxBottom(b) + 0.5;

function unionOf(words: ReadWord[]): Box {
    const x0 = Math.min(...words.map((w) => w.box.x));
    const y0 = Math.min(...words.map((w) => w.box.y));
    const x1 = Math.max(...words.map((w) => boxRight(w.box)));
    const y1 = Math.max(...words.map((w) => boxBottom(w.box)));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Morceaux de texte : même ligne, sans grand blanc entre les mots. */
function chunksOf(words: ReadWord[]): ReadWord[][] {
    const lines: ReadWord[][] = [];
    for (const w of [...words].sort((a, b) => centerY(a.box) - centerY(b.box))) {
        const line = lines.find((l) => Math.abs(centerY(l[0].box) - centerY(w.box)) <= Math.max(l[0].box.h, w.box.h) * 0.5);
        if (line) line.push(w);
        else lines.push([w]);
    }
    const out: ReadWord[][] = [];
    for (const line of lines) {
        line.sort((a, b) => a.box.x - b.box.x);
        let current: ReadWord[] = [];
        for (const w of line) {
            const prev = current[current.length - 1];
            if (prev && w.box.x - boxRight(prev.box) > Math.max(prev.box.h, w.box.h) * 1.3) {
                out.push(current);
                current = [];
            }
            current.push(w);
        }
        if (current.length) out.push(current);
    }
    return out;
}

export function reviewTexts(input: { page: ReadPage; layout: TemplateLayout; sample: Sample; recognized: Box[] }): TextReviewResult {
    const { page, layout, sample, recognized } = input;
    const cleaned = cleanBoxesFor(layout);
    const inCleaned = (w: ReadWord) => cleaned.some((b) => inside(b, centerX(w.box), centerY(w.box)));
    const sampleValueBoxes = page.words.filter(inCleaned).map((w) => ({ text: w.text, box: w.box }));

    const identity = new Set<string>();
    for (const kind of ["studentName", "lastName", "firstName", "matricule"] as const) {
        const text = sample.fields[kind];
        if (text) for (const t of normalizeText(text).split(" ")) if (t.length >= 3) identity.add(t);
    }

    const subject = layout.columns.find((c) => c.kind === "subject");
    const bodyX0 = layout.columns.length ? Math.min(...layout.columns.map((c) => c.x0)) : 0;
    const bodyX1 = layout.columns.length ? Math.max(...layout.columns.map((c) => c.x1)) : 0;
    const bodyY0 = layout.rows.length ? layout.rows[0].y0 : 0;
    const bodyY1 = layout.rows.length ? layout.rows[layout.rows.length - 1].y1 : 0;
    const tableTop = layout.header?.y0 ?? null;

    const extraClean: Box[] = [];
    const remaining: ReadWord[] = [];
    for (const w of page.words) {
        if (inCleaned(w)) continue;
        const x = centerX(w.box);
        const y = centerY(w.box);
        const inBody = layout.rows.length > 0 && x >= bodyX0 && x <= bodyX1 && y >= bodyY0 && y <= bodyY1;
        if (inBody && !(subject && x >= subject.x0 && x <= subject.x1)) {
            extraClean.push({ x: w.box.x - 0.5, y: Math.max(bodyY0, w.box.y - 0.5), w: w.box.w + 1, h: w.box.h + 1 });
            continue;
        }
        if (layout.header && x >= bodyX0 && x <= bodyX1 && y >= layout.header.y0 && y <= layout.header.y1) continue;
        remaining.push(w);
    }

    const items: ReviewText[] = [];
    for (const chunk of chunksOf(remaining)) {
        const text = chunk.map((w) => w.text).join(" ");
        const tokens = normalizeText(text).split(" ").filter(Boolean);
        const reasons: string[] = [];
        if (DATE.test(text)) reasons.push("contient une date");
        else if (/\d/.test(text)) reasons.push("contient un chiffre");
        if (tokens.some((t) => identity.has(t))) reasons.push("reprend l'identité de l'élève d'exemple");
        const forbidden = tokens.find((t) => FORBIDDEN_TOKENS.has(t)) ?? (BORN.test(text) ? "né(e) le" : undefined);
        if (forbidden) reasons.push(`suit un intitulé qui ne fait pas partie du bulletin (« ${forbidden} »)`);
        // Tous les mots sont des intitulés ou des matières reconnus : texte du modèle certain
        if (chunk.every((w) => recognized.some((b) => inside(b, centerX(w.box), centerY(w.box))))) continue;
        const box = unionOf(chunk);
        const aboveTable = tableTop !== null && boxBottom(box) <= tableTop + 1;
        // Texte institutionnel certain : au-dessus du tableau, sans aucune des marques ci-dessus
        if (aboveTable && reasons.length === 0) continue;
        const suggested = reasons.length > 0 ? "erase" : "keep";
        items.push({
            id: `t${items.length + 1}`,
            text,
            box: { x: box.x - 0.5, y: box.y - 0.5, w: box.w + 1, h: box.h + 1 },
            suggested,
            choice: suggested,
            reason: reasons.length > 0 ? reasons.join(" ; ") : "texte du modèle non reconnu : à vérifier",
        });
    }
    return { extraClean, items, sampleValueBoxes };
}
