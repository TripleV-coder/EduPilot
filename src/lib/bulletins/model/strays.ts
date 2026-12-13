/**
 * Étape « Textes et images du modèle » (« rien gardé sans accord », DECISIONS §9quinquies, 2026-12-08) : pour
 * TOUT modèle, vierge ou rempli, chaque texte qui n'est pas dans une case de valeur ni reconnu avec certitude,
 * et CHAQUE image (logo, photo, tampon, signature scannée), est présenté à l'école, qui choisit « garder » ou
 * « effacer ».
 *
 * Reconnus avec certitude (jamais présentés) : intitulés reconnus (colonnes, cases d'identité, signature) et noms
 * des matières imprimés. Tout le reste est présenté. Pré-coché « effacer » : le texte à chiffre, à date, à
 * identité ou qui suit un intitulé non retenu (naissance, parent, téléphone, mention, absences, appréciation,
 * rang, effectif…) ; l'image qui ressemble à une photo d'identité (petite, à peu près carrée ou en portrait,
 * à hauteur des cases d'identité) ou qui est dans la zone de signature. Un texte « effacer » devient une zone
 * nettoyée ; une image « effacer » est retirée du fichier (images.ts).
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

const IDENTITY_FIELDS = new Set(["studentName", "lastName", "firstName", "matricule", "className"]);

function overlaps(a: Box, b: Box): boolean {
    return a.x < boxRight(b) && b.x < boxRight(a) && a.y < boxBottom(b) && b.y < boxBottom(a);
}

/** Images du modèle : toutes présentées ; photo d'identité ou signature / cachet scannés pré-cochés « effacer ». */
export function reviewImages(page: ReadPage, layout: TemplateLayout): ReviewText[] {
    const identity = layout.fields.filter((f) => IDENTITY_FIELDS.has(f.kind)).map((f) => f.box);
    const signature = layout.fields.find((f) => f.kind === "signature")?.box;
    const band = identity.length
        ? { y0: Math.min(...identity.map((b) => b.y)) - 40, y1: Math.max(...identity.map((b) => boxBottom(b))) + 40 }
        : null;
    const pageArea = page.width * page.height;
    const where = (b: Box) => {
        const v = centerY(b) < page.height / 3 ? "en haut" : centerY(b) > (2 * page.height) / 3 ? "en bas" : "au milieu";
        const h = centerX(b) < page.width / 3 ? "à gauche" : centerX(b) > (2 * page.width) / 3 ? "à droite" : "au centre";
        return `${v} ${h}`;
    };
    return (page.images ?? []).map((image, index) => {
        const b = image.box;
        const ratio = b.w > 0 ? b.h / b.w : 0;
        const small = b.w * b.h <= pageArea * 0.06;
        const portrait = ratio >= 0.9 && ratio <= 1.7;
        const nearIdentity = band !== null && centerY(b) >= band.y0 && centerY(b) <= band.y1;
        const reasons: string[] = [];
        if (small && portrait && nearIdentity) reasons.push("ressemble à une photo d'identité (petite, à hauteur des cases de l'élève)");
        if (signature && overlaps(b, signature)) reasons.push("dans la zone de signature : l'application y pose la signature, le cachet et le code de l'école");
        const suggested = reasons.length > 0 ? "erase" : "keep";
        return {
            id: `i${index + 1}`,
            kind: "image" as const,
            imageKey: image.key,
            text: `Image de ${Math.round(b.w)} × ${Math.round(b.h)} points, ${where(b)}`,
            box: { x: b.x, y: b.y, w: b.w, h: b.h },
            suggested,
            choice: suggested,
            reason: reasons.length > 0 ? reasons.join(" ; ") : "image du modèle (logo, décor…) : à vérifier",
        };
    });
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
        const suggested = reasons.length > 0 ? "erase" : "keep";
        items.push({
            id: `t${items.length + 1}`,
            text,
            box: { x: box.x - 0.5, y: box.y - 0.5, w: box.w + 1, h: box.h + 1 },
            suggested,
            choice: suggested,
            reason: reasons.length > 0 ? reasons.join(" ; ") : tableTop !== null && boxBottom(box) <= tableTop + 1 ? "texte de l'en-tête (école, ministère…) : à vérifier" : "texte du modèle non reconnu : à vérifier",
        });
    }
    return { extraClean, items, sampleValueBoxes };
}
