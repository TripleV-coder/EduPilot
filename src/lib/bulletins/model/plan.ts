/**
 * Plan d'écriture d'un bulletin sur un modèle : quelle valeur va dans quelle case,
 * quelles zones nettoyer, et surtout QUAND REFUSER. Aucun bulletin n'est produit
 * si une matière de la classe manque sur le modèle, si une case est introuvable,
 * si une note manque ou si un texte ne tient pas dans sa case. Fonction pure.
 */
import { REANALYSE_MESSAGE, uncoveredOldValues } from "./controls";
import type { PrintableBulletin, PrintableSubject } from "./printable";
import { formatCoefficient, formatFrenchNumber, formatRank } from "./text";
import { cellBox, COLUMN_KIND_LABELS, FIELD_LABELS, type Box, type ColumnKind, type FieldKind, type LayoutColumn, type LayoutField, type LayoutRow, type TemplateLayout } from "./types";

export interface Refusal {
    code: "COLONNE_ABSENTE" | "CASE_INTROUVABLE" | "MATIERE_ABSENTE" | "NOTE_MANQUANTE" | "TEXTE_TROP_LONG" | "DONNEE_MANQUANTE" | "CARACTERE" | "NETTOYAGE";
    message: string;
}

export interface Placement {
    text: string;
    box: Box;
    size: number;
    align: "center" | "left";
    /** Description lisible de la case (« Mathématiques, devoir 2 »). */
    target: string;
}

export type Plan =
    | { ok: true; placements: Placement[]; cleanBoxes: Box[]; sealZone: Box | null; warnings: string[] }
    | { ok: false; refusals: Refusal[] };

export interface PlanOptions {
    /** Largeur d'un texte à une taille donnée (police réellement embarquée). */
    measure: (text: string, size: number) => number;
    /** Caractère disponible dans la police ? */
    hasCharacter?: (char: string) => boolean;
    /** Le bulletin est signé : une zone de signature est nécessaire. */
    withSeal: boolean;
}

const VALUE_KINDS_SECONDARY: ColumnKind[] = ["coef", "mi", "dev1", "dev2", "avg"];
const VALUE_KINDS_PRIMARY: ColumnKind[] = ["coef", "avg"];

const WHICH: Record<string, string> = { coef: "coefficient", mi: "moyenne des interrogations", dev1: "devoir 1", dev2: "devoir 2", avg: "moyenne" };

function fitSize(text: string, box: Box, maxSize: number, measure: PlanOptions["measure"]): number | null {
    const available = box.w - 3;
    for (let size = Math.min(maxSize, 12); size >= 6 - 1e-9; size -= 0.25) {
        if (measure(text, size) <= available) return size;
    }
    return null;
}

/** Zones à nettoyer avant d'écrire : cases de valeurs, cases d'identité et de moyennes. Jamais les intitulés, bordures ni l'en-tête. */
export function cleanBoxesFor(layout: TemplateLayout): Box[] {
    const boxes: Box[] = [];
    const subjectColumn = columnsFor(layout, "subject");
    for (const row of layout.rows) {
        for (const column of layout.columns) if (column.kind !== "subject") boxes.push(cellBox(column, row));
        if (row.printedLabel === null && subjectColumn) boxes.push(cellBox(subjectColumn, row, 1.5));
    }
    for (const f of layout.fields) {
        if (f.kind === "signature" && !layout.filled) continue;
        boxes.push({ x: f.box.x, y: f.box.y, w: f.box.w, h: f.box.h });
    }
    for (const b of layout.extraClean ?? []) boxes.push(b);
    // Une image effacée est retirée du fichier (images.ts), pas recouverte : sa zone n'est pas une zone nettoyée
    for (const item of layout.textReview?.items ?? []) if (item.choice === "erase" && item.kind !== "image") boxes.push(item.box);
    return boxes;
}

export function columnsFor(layout: TemplateLayout, kind: ColumnKind): LayoutColumn | undefined {
    return layout.columns.find((c) => c.kind === kind);
}

/** Ligne du modèle pour chaque matière de la classe (imprimée d'abord, puis lignes vides dans l'ordre). */
export function assignRows(layout: TemplateLayout, subjects: PrintableSubject[]): { byRow: Map<string, PrintableSubject>; missing: PrintableSubject[] } {
    const byRow = new Map<string, PrintableSubject>();
    const placed = new Set<string>();
    for (const s of subjects) {
        const row = layout.rows.find((r) => r.subjectId === s.subjectId);
        if (row && !byRow.has(row.id)) {
            byRow.set(row.id, s);
            placed.add(s.subjectId);
        }
    }
    const blanks = layout.rows.filter((r) => r.printedLabel === null && r.subjectId === null);
    const missing: PrintableSubject[] = [];
    for (const s of subjects) {
        if (placed.has(s.subjectId)) continue;
        const free = blanks.find((r) => !byRow.has(r.id));
        if (free) byRow.set(free.id, s);
        else missing.push(s);
    }
    return { byRow, missing };
}

function field(layout: TemplateLayout, kind: FieldKind): LayoutField | undefined {
    return layout.fields.find((f) => f.kind === kind);
}

export function planBulletin(layout: TemplateLayout, data: PrintableBulletin, options: PlanOptions): Plan {
    const refusals: Refusal[] = [];
    const warnings: string[] = [];
    const placements: Placement[] = [];
    const who = `${data.student.lastName} ${data.student.firstName}`.trim();
    const secondary = data.cycle !== "PRIMARY";
    const valueKinds = secondary ? VALUE_KINDS_SECONDARY : VALUE_KINDS_PRIMARY;

    const refuse = (code: Refusal["code"], message: string) => refusals.push({ code, message });

    // Modèle rempli : chaque ancienne valeur doit être couverte par une zone nettoyée ACTUELLE, et les textes à
    // valider doivent l'avoir été (jamais d'ancienne valeur imprimée sur le bulletin d'un autre élève)
    if (layout.filled) {
        if (layout.sampleValueBoxes === undefined) refuse("NETTOYAGE", REANALYSE_MESSAGE);
        else {
            const old = uncoveredOldValues(layout, cleanBoxesFor(layout));
            if (old.length > 0) refuse("NETTOYAGE", `Une ancienne valeur du bulletin d'exemple (« ${[...new Set(old)].slice(0, 5).join(" ")} ») n'est plus dans une zone à nettoyer.`);
        }
    }
    // Tout modèle : textes et images hors des cases validés une fois par l'école (« rien gardé sans accord »)
    if (layout.reviewVersion === undefined) refuse("NETTOYAGE", REANALYSE_MESSAGE);
    const review = layout.textReview;
    if (review && review.items.length > 0 && !review.validated) refuse("NETTOYAGE", "Les textes et images du modèle n'ont pas encore été validés (garder / effacer).");

    // Texte réellement imprimable dans la police du bulletin
    const checkChars = (text: string, target: string) => {
        if (!options.hasCharacter) return;
        const bad = [...text].find((c) => !options.hasCharacter!(c));
        if (bad) refuse("CARACTERE", `Le caractère « ${bad} » (${target}) ne peut pas être imprimé dans la police du bulletin.`);
    };

    const place = (text: string, box: Box, target: string, align: Placement["align"], maxSize: number) => {
        checkChars(text, target);
        const size = fitSize(text, box, maxSize, options.measure);
        if (size === null) {
            refuse("TEXTE_TROP_LONG", `Le texte « ${text} » ne tient pas dans la case « ${target} » du modèle, même en réduisant la taille.`);
            return;
        }
        placements.push({ text, box, size, align, target });
    };

    // 1. Colonnes nécessaires à ce cycle
    for (const kind of valueKinds) {
        if (!columnsFor(layout, kind)) refuse("COLONNE_ABSENTE", `Le modèle n'a pas de colonne « ${COLUMN_KIND_LABELS[kind]} » : elle est nécessaire pour ${secondary ? "ce cycle" : "le primaire"}.`);
    }

    // 2. Cases d'identité et de bas de bulletin
    const needed: FieldKind[] = ["className", "period", "year", "generalAverage", "rank"];
    for (const kind of needed) if (!field(layout, kind)) refuse("CASE_INTROUVABLE", `Case introuvable sur le modèle : « ${FIELD_LABELS[kind]} ».`);
    const hasName = Boolean(field(layout, "studentName")) || (Boolean(field(layout, "lastName")) && Boolean(field(layout, "firstName")));
    if (!hasName) refuse("CASE_INTROUVABLE", "Case introuvable sur le modèle : « Nom et prénoms ».");
    if (data.annual && !field(layout, "annualAverage")) refuse("CASE_INTROUVABLE", "Case introuvable sur le modèle : « Moyenne annuelle » (dernier bulletin de l'année).");
    if (options.withSeal && !field(layout, "signature")) refuse("CASE_INTROUVABLE", "Zone de signature introuvable sur le modèle.");

    // 3. Matières : une ligne du modèle chacune
    const { byRow, missing } = assignRows(layout, data.subjects);
    for (const s of missing) {
        refuse("MATIERE_ABSENTE", `La matière « ${s.name} » de la classe ${data.className} n'a pas de ligne sur le modèle (matières imprimées non reconnues ou plus de lignes que de matières).`);
    }

    // 4. Données manquantes
    for (const s of data.subjects) {
        if (secondary && s.devoirCount > 2) {
            refuse("DONNEE_MANQUANTE", `${who}, ${s.name} : ${s.devoirCount} devoirs comptés, le bulletin n'a que deux colonnes de devoir.`);
        }
        const required: Array<[string, number | null]> = secondary
            ? [["moyenne des interrogations", s.mi], ["devoir 1", s.dev1], ["devoir 2", s.dev2], ["moyenne", s.average]]
            : [["moyenne", s.average]];
        for (const [label, value] of required) {
            if (value === null || value === undefined) refuse("NOTE_MANQUANTE", `Note manquante : ${who}, ${s.name}, ${label}.`);
        }
    }
    if (data.generalAverage === null) refuse("DONNEE_MANQUANTE", `${who} : moyenne générale non calculable (aucune matière évaluée).`);
    if (data.rank === null) refuse("DONNEE_MANQUANTE", `${who} : rang non calculable.`);
    if (data.classSize === null) refuse("DONNEE_MANQUANTE", `${who} : effectif de la classe inconnu.`);
    if (data.annual) {
        if (data.annual.isProvisional) refuse("DONNEE_MANQUANTE", `${who} : la moyenne annuelle n'est pas définitive (une période n'a pas encore de moyenne).`);
        else if (data.annual.average === null) refuse("DONNEE_MANQUANTE", `${who} : moyenne annuelle non calculable.`);
    }
    if (refusals.length > 0) return { ok: false, refusals };

    // 5. Placement des valeurs de matières
    const rowById = new Map<string, LayoutRow>(layout.rows.map((r) => [r.id, r]));
    const subjectColumn = columnsFor(layout, "subject");
    for (const [rowId, s] of byRow) {
        const row = rowById.get(rowId) as LayoutRow;
        const label = row.printedLabel === null ? "(ligne vide)" : s.name;
        const cellMax = Math.min(10, row.y1 - row.y0 - 3);
        if (row.printedLabel === null) {
            if (subjectColumn) place(s.name, cellBox(subjectColumn, row, 1.5), `${s.name}, matière`, "left", cellMax);
            else refuse("COLONNE_ABSENTE", "Le modèle n'a pas de colonne des matières pour écrire les noms sur les lignes vides.");
        }
        const values: Record<string, string | null> = {
            coef: formatCoefficient(s.coefficient),
            mi: s.mi === null ? null : formatFrenchNumber(s.mi),
            dev1: s.dev1 === null ? null : formatFrenchNumber(s.dev1),
            dev2: s.dev2 === null ? null : formatFrenchNumber(s.dev2),
            avg: s.average === null ? null : formatFrenchNumber(s.average),
        };
        for (const kind of valueKinds) {
            const column = columnsFor(layout, kind) as LayoutColumn;
            const text = values[kind];
            if (text === null) continue;
            place(text, cellBox(column, row), `${label === "(ligne vide)" ? s.name : label}, ${WHICH[kind]}`, "center", cellMax);
        }
    }

    // 6. Identité et bas de bulletin
    const fieldBox = (f: LayoutField) => ({ x: f.box.x, y: f.box.y, w: f.box.w, h: f.box.h });
    const put = (kind: FieldKind, text: string, align: Placement["align"]) => {
        const f = field(layout, kind);
        if (!f) return;
        place(text, fieldBox(f), FIELD_LABELS[kind], align, Math.min(11, f.box.h - 2));
    };
    const fullName = `${data.student.lastName.toUpperCase()} ${data.student.firstName}`.trim();
    if (field(layout, "studentName")) put("studentName", fullName, "left");
    else {
        put("lastName", data.student.lastName.toUpperCase(), "left");
        put("firstName", data.student.firstName, "left");
    }
    put("className", data.className, "left");
    put("period", data.periodName, "left");
    put("year", data.yearName, "left");
    if (field(layout, "matricule")) put("matricule", data.student.matricule, "left");
    put("generalAverage", formatFrenchNumber(data.generalAverage as number), "center");
    if (field(layout, "classSize")) {
        put("rank", formatRank(data.rank as number), "center");
        put("classSize", String(data.classSize), "center");
    } else {
        put("rank", `${formatRank(data.rank as number)} sur ${data.classSize}`, "left");
    }
    if (data.annual) put("annualAverage", formatFrenchNumber(data.annual.average as number), "center");
    if (refusals.length > 0) return { ok: false, refusals };

    // 7. Zones à nettoyer : cases de valeurs uniquement (jamais intitulés, bordures, en-tête)
    const cleanBoxes = cleanBoxesFor(layout);

    const unusedPrinted = layout.rows.filter((r) => r.printedLabel !== null && !byRow.has(r.id));
    for (const r of unusedPrinted) warnings.push(`La ligne « ${r.printedLabel} » du modèle n'est pas une matière de la classe ${data.className} : ses cases restent vides.`);

    const sig = field(layout, "signature");
    return { ok: true, placements, cleanBoxes, sealZone: options.withSeal && sig ? sig.box : null, warnings };
}
