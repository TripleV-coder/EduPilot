/**
 * Contrôles d'un modèle (liste verte / rouge de l'écran) et empreinte de sa mise en page.
 *
 * Un modèle est PROUVÉ pour UNE mise en page précise : l'empreinte de cette mise en
 * page est enregistrée avec la preuve ; toute modification (case déplacée, colonne
 * changée) la rend différente et le modèle redevient BROUILLON.
 */
import { createHash } from "node:crypto";
import { cleanBoxesFor } from "./plan";
import type { Cycle } from "./scope";
import { COLUMN_KIND_LABELS, FIELD_LABELS, type ColumnKind, type FieldKind, type TemplateLayout } from "./types";

export interface Control {
    id: string;
    label: string;
    state: "ok" | "warn" | "error";
    detail: string;
}

export const CONFIDENT = 0.9;

function requiredColumns(cycles: Cycle[]): ColumnKind[] {
    return cycles.some((c) => c !== "PRIMARY") ? ["coef", "mi", "dev1", "dev2", "avg"] : ["coef", "avg"];
}

export function buildControls(layout: TemplateLayout, cycles: Cycle[]): Control[] {
    const controls: Control[] = [];
    const secondary = cycles.some((c) => c !== "PRIMARY");
    const primary = cycles.includes("PRIMARY");
    const kinds = new Set<ColumnKind>(requiredColumns(cycles.length ? cycles : ["SECONDARY_COLLEGE"]));
    if (primary && secondary) kinds.add("avg");

    for (const kind of ["coef", "mi", "dev1", "dev2", "avg"] as ColumnKind[]) {
        const column = layout.columns.find((c) => c.kind === kind);
        const required = kinds.has(kind);
        if (!column) {
            controls.push({ id: `col-${kind}`, label: COLUMN_KIND_LABELS[kind], state: required ? "error" : "ok", detail: required ? "Colonne introuvable sur le modèle." : "Non utilisée par ce cycle." });
        } else {
            const sure = column.confirmed || column.confidence >= CONFIDENT;
            controls.push({ id: `col-${kind}`, label: COLUMN_KIND_LABELS[kind], state: sure ? "ok" : "warn", detail: sure ? `Lue sous « ${column.label} ».` : `Lue sous « ${column.label} » avec un doute : à vérifier. ${column.note ?? ""}`.trim() });
        }
    }
    controls.push({
        id: "rows",
        label: "Lignes de matières",
        state: layout.rows.length > 0 ? "ok" : "error",
        detail: layout.rows.length > 0 ? `${layout.rows.length} ligne(s), dont ${layout.rows.filter((r) => r.printedLabel === null).length} vide(s).` : "Aucune ligne de matière reconnue.",
    });
    const unmatched = layout.rows.filter((r) => r.printedLabel !== null && r.subjectId === null);
    if (unmatched.length > 0) {
        controls.push({ id: "rows-unmatched", label: "Matières imprimées non reconnues", state: "warn", detail: `${unmatched.map((r) => `« ${r.printedLabel} »`).join(", ")} : choisissez la matière de l'école correspondante, sinon la ligne reste vide.` });
    }
    const names = layout.fields.some((f) => f.kind === "studentName") || (layout.fields.some((f) => f.kind === "lastName") && layout.fields.some((f) => f.kind === "firstName"));
    controls.push({ id: "field-name", label: FIELD_LABELS.studentName, state: names ? "ok" : "error", detail: names ? "Case reconnue." : "Case introuvable sur le modèle." });
    const fieldList: Array<[FieldKind, boolean]> = [
        ["className", true],
        ["period", true],
        ["year", true],
        ["matricule", false],
        ["generalAverage", true],
        ["rank", true],
        ["classSize", false],
        ["annualAverage", true],
        ["signature", true],
    ];
    for (const [kind, required] of fieldList) {
        const field = layout.fields.find((f) => f.kind === kind);
        if (!field) {
            const optionalNote = kind === "matricule" ? "Pas de case matricule : il ne sera pas imprimé." : kind === "classSize" ? "Pas de case effectif : il sera écrit à la suite du rang (« 3e sur 41 »)." : "Case introuvable sur le modèle.";
            controls.push({ id: `field-${kind}`, label: FIELD_LABELS[kind], state: required ? "error" : "ok", detail: optionalNote });
        } else {
            const sure = field.confirmed || field.confidence >= CONFIDENT;
            controls.push({ id: `field-${kind}`, label: FIELD_LABELS[kind], state: sure ? "ok" : "warn", detail: sure ? "Case reconnue." : `À vérifier. ${field.note ?? ""}`.trim() });
        }
    }
    for (const w of layout.warnings) controls.push({ id: `warn-${controls.length}`, label: "Remarque de lecture", state: "warn", detail: w });
    return controls;
}

/** Éléments obligatoires absents (empêchent toute confirmation). */
export function missingRequired(layout: TemplateLayout, cycles: Cycle[]): string[] {
    return buildControls(layout, cycles).filter((c) => c.state === "error").map((c) => `${c.label} : ${c.detail}`);
}

/** Empreinte de la mise en page : géométrie, rôles, lignes et matières (pas l'état « confirmé »). */
export function layoutHash(layout: TemplateLayout): string {
    // Léger biais : la base normalise les décimaux (…4999 devient …5), l'empreinte ne doit pas changer pour autant
    const round = (n: number) => Math.round(n * 100 + 1e-4) / 100;
    const canon = {
        page: [round(layout.page.width), round(layout.page.height)],
        source: layout.source,
        fill: layout.cellFill.map(round),
        columns: layout.columns.map((c) => [c.kind, round(c.x0), round(c.x1)]),
        rows: layout.rows.map((r) => [round(r.y0), round(r.y1), r.printedLabel, r.subjectId]),
        extra: (layout.extraClean ?? []).map((b) => [round(b.x), round(b.y), round(b.w), round(b.h)]),
        texts: (layout.textReview?.items ?? []).map((t) => [t.id, round(t.box.x), round(t.box.y), round(t.box.w), round(t.box.h), t.choice, ...(t.imageKey ? [t.imageKey] : [])]),
        fields: layout.fields.map((f) => [f.kind, round(f.box.x), round(f.box.y), round(f.box.w), round(f.box.h)]).sort((a, b) => String(a[0]).localeCompare(String(b[0])) || (a[1] as number) - (b[1] as number)),
    };
    return createHash("sha256").update(JSON.stringify(canon)).digest("hex");
}

/** Marque tous les éléments comme confirmés par la personne. */
export function confirmAll(layout: TemplateLayout): TemplateLayout {
    return {
        ...layout,
        columns: layout.columns.map((c) => ({ ...c, confirmed: true })),
        fields: layout.fields.map((f) => ({ ...f, confirmed: true })),
    };
}

const intersects = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, margin = 1) =>
    a.x + margin < b.x + b.w && b.x + margin < a.x + a.w && a.y + margin < b.y + b.h && b.y + margin < a.y + a.h;

/**
 * Cases incohérentes avec le modèle : une case ne recouvre ni le texte imprimé du modèle (en-tête,
 * intitulés), ni une autre case, ni le tableau (hors cellules de valeurs) ; les colonnes ne se chevauchent pas.
 */
export const REANALYSE_MESSAGE = "Ce modèle a été analysé avant un durcissement de l'application : déposez-le de nouveau pour qu'il soit relu.";

/** Anciennes valeurs de l'exemple qu'aucune zone nettoyée ACTUELLE ne couvre plus (case déplacée, colonne changée…). */
export function uncoveredOldValues(layout: TemplateLayout, cleaned: Array<{ x: number; y: number; w: number; h: number }>): string[] {
    return (layout.sampleValueBoxes ?? [])
        .filter((v) => !cleaned.some((b) => v.box.x + v.box.w / 2 >= b.x - 0.5 && v.box.x + v.box.w / 2 <= b.x + b.w + 0.5 && v.box.y + v.box.h / 2 >= b.y - 1 && v.box.y + v.box.h / 2 <= b.y + b.h + 1))
        .map((v) => v.text);
}

export function layoutProblems(layout: TemplateLayout): string[] {
    const problems: string[] = [];
    // Un modèle analysé avant ce contrôle n'est pas vérifié en silence : nouvelle analyse exigée
    if (layout.keepOut === undefined || layout.reviewVersion === undefined || (layout.filled && layout.sampleValueBoxes === undefined)) return [REANALYSE_MESSAGE];
    const keepOut = layout.keepOut ?? [];
    const old = uncoveredOldValues(layout, cleanBoxesFor(layout));
    if (old.length > 0) problems.push(`Une ancienne valeur du bulletin d'exemple (« ${[...new Set(old)].slice(0, 5).join(" ")} ») n'est plus dans une zone à nettoyer : elle s'imprimerait sur tous les bulletins.`);
    if (layout.rows.length > 0) {
        const bodyTop = layout.rows[0].y0;
        const bodyHeight = layout.rows[layout.rows.length - 1].y1 - bodyTop;
        for (const c of layout.columns) {
            if (c.kind === "subject") continue;
            if (keepOut.some((k) => intersects({ x: c.x0, y: bodyTop, w: c.x1 - c.x0, h: bodyHeight }, k))) problems.push(`La colonne « ${c.label} » recouvre du texte imprimé du modèle.`);
        }
    }
    const table =
        layout.header && layout.rows.length > 0 && layout.columns.length > 0
            ? {
                  x: Math.min(...layout.columns.map((c) => c.x0)),
                  y: layout.header.y0,
                  w: Math.max(...layout.columns.map((c) => c.x1)) - Math.min(...layout.columns.map((c) => c.x0)),
                  h: layout.rows[layout.rows.length - 1].y1 - layout.header.y0,
              }
            : null;
    for (const f of layout.fields) {
        const name = FIELD_LABELS[f.kind];
        if (f.box.x < 0 || f.box.y < 0 || f.box.x + f.box.w > layout.page.width + 0.5 || f.box.y + f.box.h > layout.page.height + 0.5) problems.push(`La case « ${name} » sort de la page.`);
        if (keepOut.some((k) => intersects(f.box, k))) problems.push(`La case « ${name} » recouvre du texte imprimé du modèle (en-tête ou intitulé).`);
        if (table && intersects(f.box, table)) problems.push(`La case « ${name} » est dans le tableau des matières.`);
        for (const other of layout.fields) {
            if (other.id < f.id && intersects(f.box, other.box)) problems.push(`Les cases « ${name} » et « ${FIELD_LABELS[other.kind]} » se chevauchent.`);
        }
    }
    const sorted = [...layout.columns].sort((a, b) => a.x0 - b.x0);
    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].x0 < sorted[i - 1].x1 - 1) problems.push(`Les colonnes « ${sorted[i - 1].label} » et « ${sorted[i].label} » se chevauchent.`);
    }
    return [...new Set(problems)];
}
