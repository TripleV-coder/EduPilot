/**
 * Textes d'un modèle rempli qui sont HORS des cases reconnues : appréciations, décision du conseil,
 * absences, moyennes de classe, rang par matière, nom de l'élève d'exemple…
 *
 * - Dans une cellule du corps du tableau (hors colonne des matières) : la zone est ajoutée aux
 *   zones à nettoyer.
 * - Ailleurs : une note décimale, un rang, un mot de l'identité de l'élève d'exemple, ou une valeur
 *   écrite après un intitulé qui ne fait pas partie du bulletin (absences, décision, moyenne de la
 *   classe…) ne peut pas être effacé sans risque : le dépôt est REFUSÉ avec la liste précise.
 * Fonction pure.
 */
import { cleanBoxesFor } from "./plan";
import type { Sample } from "./detect";
import { normalizeText } from "./text";
import { boxRight, type Box, type ReadPage, type ReadWord, type TemplateLayout } from "./types";

export interface Strays {
    extraClean: Box[];
    strays: string[];
}

const GRADE_LIKE = /^\d{1,2}[,.]\d{1,2}$/;
const RANK_LIKE = /^\d{1,3}\s?(e|er|ère|ere|eme|ème|ᵉ|ᵉʳ)$/i;
const FILLER = /^[\s.…_\-–—:;·•*/]+$/;

/** Intitulés de renseignements qui ne font pas partie du bulletin décidé (§9quinquies). */
const FORBIDDEN_LABELS = [
    "absences", "absence", "retards", "retard", "incidents", "incident", "sanctions", "appreciation", "appreciations", "appreciation du conseil",
    "appreciation generale", "decision du conseil", "observations", "observation", "moyenne de la classe", "moyenne classe",
    "plus faible moyenne", "plus forte moyenne", "moyenne la plus faible", "moyenne la plus forte", "avis du conseil",
];
const FORBIDDEN_INDEX = FORBIDDEN_LABELS.map((l) => normalizeText(l));

const centerX = (w: ReadWord) => w.box.x + w.box.w / 2;
const centerY = (w: ReadWord) => w.box.y + w.box.h / 2;
const inside = (b: Box, x: number, y: number) => x >= b.x - 0.5 && x <= boxRight(b) + 0.5 && y >= b.y - 0.5 && y <= b.y + b.h + 0.5;

export function findStrays(page: ReadPage, layout: TemplateLayout, sample: Sample): Strays {
    const cleaned = cleanBoxesFor(layout);
    const extraClean: Box[] = [];
    const strays: string[] = [];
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
    const headerBottom = layout.header?.y1 ?? bodyY0;

    const outside = page.words.filter((w) => !cleaned.some((b) => inside(b, centerX(w), centerY(w))));
    for (const w of outside) {
        const x = centerX(w);
        const y = centerY(w);
        const inBody = layout.rows.length > 0 && x >= bodyX0 && x <= bodyX1 && y >= bodyY0 && y <= bodyY1;
        if (inBody && !(subject && x >= subject.x0 && x <= subject.x1)) {
            extraClean.push({ x: w.box.x - 0.5, y: Math.max(bodyY0, w.box.y - 0.5), w: w.box.w + 1, h: w.box.h + 1 });
            continue;
        }
        const inHeader = layout.header !== null && x >= bodyX0 && x <= bodyX1 && y >= layout.header.y0 && y <= headerBottom;
        if (inHeader) continue;
        const text = w.text;
        const isIdentity = identity.has(normalizeText(text));
        if (GRADE_LIKE.test(text) || RANK_LIKE.test(text) || isIdentity) strays.push(`« ${text} » (x ${Math.round(w.box.x)}, y ${Math.round(w.box.y)})`);
    }

    // Valeur écrite après un intitulé qui ne fait pas partie du bulletin
    const lines: ReadWord[][] = [];
    for (const w of [...outside].sort((a, b) => centerY(a) - centerY(b))) {
        const line = lines.find((l) => Math.abs(centerY(l[0]) - centerY(w)) <= Math.max(l[0].box.h, w.box.h) * 0.5);
        if (line) line.push(w);
        else lines.push([w]);
    }
    for (const line of lines) {
        line.sort((a, b) => a.box.x - b.box.x);
        const texts = line.map((w) => w.text);
        const norm = texts.map((t) => normalizeText(t));
        for (let i = 0; i < norm.length; i++) {
            for (let len = 3; len >= 1; len--) {
                const phrase = norm.slice(i, i + len).join(" ");
                if (phrase.length > 0 && FORBIDDEN_INDEX.includes(phrase)) {
                    const rest = texts.slice(i + len).filter((t) => !FILLER.test(t));
                    if (rest.length > 0) strays.push(`« ${texts.slice(i, i + len).join(" ")} : ${rest.join(" ")} »`);
                    i += len - 1;
                    break;
                }
            }
        }
    }
    return { extraClean, strays: [...new Set(strays)] };
}
