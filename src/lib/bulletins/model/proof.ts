/**
 * Preuve d'un modèle par un bulletin d'exemple déjà rempli : chaque nombre lu sur
 * l'exemple doit concorder avec le calcul de l'application pour le même élève et la
 * même période. Un seul écart et le modèle reste BROUILLON ; les écarts sont listés
 * précisément (« Mathématiques, devoir 2 : 12 sur le bulletin, 13,5 dans l'application »).
 */
import type { Sample } from "./detect";
import type { PrintableBulletin } from "./printable";
import { normalizeText, parseFrenchNumber, parsePeriodOrdinal } from "./text";
import type { ColumnKind, FieldKind, TemplateLayout } from "./types";

export interface ProofCheck {
    label: string;
    ok: boolean;
    message: string;
}

export interface ProofResult {
    ok: boolean;
    checks: ProofCheck[];
    mismatches: string[];
}

const fr = (n: number) => String(Number(n.toFixed(2))).replace(".", ",");
const sameNumber = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);

const COLUMN_NAMES: Record<string, string> = { coef: "coefficient", mi: "moyenne des interrogations", dev1: "devoir 1", dev2: "devoir 2", avg: "moyenne" };

function tokens(text: string): string[] {
    return normalizeText(text).split(" ").filter(Boolean).sort();
}

export function proveAgainst(layout: TemplateLayout, sample: Sample, expected: PrintableBulletin): ProofResult {
    const checks: ProofCheck[] = [];
    const add = (label: string, ok: boolean, message: string) => checks.push({ label, ok, message });
    const secondary = expected.cycle !== "PRIMARY";
    const kinds: ColumnKind[] = secondary ? ["coef", "mi", "dev1", "dev2", "avg"] : ["coef", "avg"];

    // Matières : ligne reconnue par matière
    for (const subject of expected.subjects) {
        const row = layout.rows.find((r) => r.subjectId === subject.subjectId);
        const sampleRow = row ? sample.rows.find((r) => r.rowId === row.id) : undefined;
        if (!row || !sampleRow) {
            add(subject.name, false, `${subject.name} : aucune ligne du bulletin d'exemple n'a été reconnue pour cette matière.`);
            continue;
        }
        const values: Record<string, number | null> = { coef: subject.coefficient, mi: subject.mi, dev1: subject.dev1, dev2: subject.dev2, avg: subject.average };
        for (const kind of kinds) {
            const label = `${subject.name}, ${COLUMN_NAMES[kind]}`;
            const column = layout.columns.find((c) => c.kind === kind);
            const raw = sampleRow.cells[kind];
            if (!column) {
                add(label, false, `${label} : le modèle n'a pas de colonne « ${COLUMN_NAMES[kind]} ».`);
                continue;
            }
            const read = raw === undefined ? null : parseFrenchNumber(raw);
            const want = values[kind];
            if (want === null || want === undefined) {
                add(label, false, `${label} : l'application n'a pas cette note (${raw ?? "case vide"} sur le bulletin).`);
            } else if (read === null) {
                add(label, false, `${label} : valeur illisible sur le bulletin (« ${raw ?? ""} »), ${fr(want)} dans l'application.`);
            } else if (!sameNumber(read, want)) {
                add(label, false, `${label} : ${fr(read)} sur le bulletin, ${fr(want)} dans l'application.`);
            } else add(label, true, `${label} : ${fr(read)}`);
        }
    }
    // Lignes de l'exemple qui portent des notes mais ne correspondent à aucune matière de la classe
    for (const row of layout.rows) {
        const sampleRow = sample.rows.find((r) => r.rowId === row.id);
        const hasNumbers = sampleRow && Object.values(sampleRow.cells).some((v) => parseFrenchNumber(v as string) !== null);
        if (hasNumbers && !expected.subjects.some((s) => s.subjectId === row.subjectId)) {
            add(row.printedLabel ?? "ligne", false, `La ligne « ${row.printedLabel ?? "sans nom"} » du bulletin d'exemple porte des notes mais n'est pas une matière de la classe ${expected.className}.`);
        }
    }

    const numberField = (kind: FieldKind, label: string, want: number | null, integer = false) => {
        const raw = sample.fields[kind];
        if (want === null) return;
        const read = raw === undefined ? null : parseFrenchNumber(integer ? (raw.match(/\d+/)?.[0] ?? "") : raw);
        if (read === null) add(label, false, `${label} : rien de lisible sur le bulletin d'exemple, ${integer ? want : fr(want)} dans l'application.`);
        else if (!sameNumber(read, want)) add(label, false, `${label} : ${integer ? read : fr(read)} sur le bulletin, ${integer ? want : fr(want)} dans l'application.`);
        else add(label, true, `${label} : ${integer ? read : fr(read)}`);
    };
    numberField("generalAverage", "Moyenne générale", expected.generalAverage);
    numberField("rank", "Rang", expected.rank, true);
    if (layout.fields.some((f) => f.kind === "classSize")) numberField("classSize", "Effectif", expected.classSize, true);
    if (sample.fields.annualAverage !== undefined || expected.annual) numberField("annualAverage", "Moyenne annuelle", expected.annual ? expected.annual.average : null);

    // Identité
    const text = (kind: FieldKind, label: string, want: string, loose = false) => {
        const raw = sample.fields[kind];
        if (raw === undefined) return add(label, false, `${label} : rien de lisible sur le bulletin d'exemple, « ${want} » dans l'application.`);
        const a = tokens(raw);
        const b = tokens(want);
        const ok = loose ? b.every((t) => a.includes(t)) || a.every((t) => b.includes(t)) : a.join(" ") === b.join(" ");
        add(label, ok, ok ? `${label} : ${raw}` : `${label} : « ${raw} » sur le bulletin, « ${want} » dans l'application.`);
    };
    if (layout.fields.some((f) => f.kind === "studentName")) text("studentName", "Nom et prénoms", `${expected.student.lastName} ${expected.student.firstName}`);
    else {
        text("lastName", "Nom", expected.student.lastName);
        text("firstName", "Prénoms", expected.student.firstName);
    }
    text("className", "Classe", expected.className);
    // Période : « 1er trimestre » et « T1 » désignent la même période (numéro), sinon comparaison des mots
    const periodRaw = sample.fields.period;
    if (periodRaw !== undefined && expected.periodSequence != null) {
        const read = parsePeriodOrdinal(periodRaw);
        const ok = read === expected.periodSequence;
        add("Période", ok, ok ? `Période : ${periodRaw}` : `Période : « ${periodRaw} » sur le bulletin, « ${expected.periodName} » dans l'application.`);
    } else text("period", "Période", expected.periodName, true);
    text("year", "Année scolaire", expected.yearName);

    const mismatches = checks.filter((c) => !c.ok).map((c) => c.message);
    return { ok: mismatches.length === 0 && checks.length > 0, checks, mismatches };
}
