/**
 * Modèles de bulletin d'une école : dépôt, mise en page, portée, preuve, archivage.
 *
 * Tout est propre à l'école (schoolId de la session ; la base double ce contrôle par RLS).
 * Le fichier déposé est stocké comme les autres fichiers (stored_files, type « bulletin-model »)
 * et n'est servi par aucune route générique : seule la route des modèles le lit, après contrôle.
 */
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { randomId } from "@/lib/utils/random-id";
import { loadBulletinStudent, buildBulletinFrom, cycleOfLevel } from "../build-bulletin";
import { buildControls, layoutHash, confirmAll, type Control } from "./controls";
import { ingestUpload, type IngestResult } from "./ingest";
import { toPrintable, type PrintableBulletin } from "./printable";
import { proveAgainst } from "./proof";
import { pickTemplateFor, precisionOf, scopesConflict, seriesOfClassName, validateScope, type Cycle, type LevelRef, type Scope } from "./scope";
import { cyclesOfScope, evaluateTemplate, type ProofReport } from "./status";
import type { Sample } from "./detect";
import { normalizeText } from "./text";
import type { LayoutColumn, LayoutField, TemplateLayout } from "./types";

export const MODEL_FILE_TYPE = "bulletin-model";

export async function loadLevels(schoolId: string): Promise<LevelRef[]> {
    const rows = await prisma.classLevel.findMany({ where: { schoolId }, select: { id: true, code: true, name: true, level: true }, orderBy: [{ sequence: "asc" }] });
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, cycle: cycleOfLevel(r) }));
}

export async function loadSubjects(schoolId: string) {
    return prisma.subject.findMany({ where: { schoolId, deletedAt: null, isActive: true }, select: { id: true, name: true, code: true } });
}

type Row = Awaited<ReturnType<typeof prisma.bulletinTemplate.findFirstOrThrow>>;

export function scopeOf(row: Pick<Row, "cycles" | "classLevelIds" | "series" | "allowBothSecondary">): Scope {
    return {
        cycles: row.cycles.filter((c): c is Cycle => c === "PRIMARY" || c === "SECONDARY_COLLEGE" || c === "SECONDARY_LYCEE"),
        classLevelIds: row.classLevelIds,
        series: row.series,
        allowBothSecondary: row.allowBothSecondary,
    };
}

export const layoutOf = (row: Pick<Row, "layout">): TemplateLayout => row.layout as unknown as TemplateLayout;
const proofOf = (row: Pick<Row, "proofReport">): ProofReport | null => (row.proofReport as unknown as ProofReport | null) ?? null;

export interface TemplateView {
    id: string;
    name: string;
    status: "DRAFT" | "PROVEN" | "ARCHIVED";
    sourceKind: string;
    originalName: string;
    scope: Scope;
    layout: TemplateLayout;
    controls: Control[];
    reasons: string[];
    provenBy: string | null;
    example: { ok: boolean; description: string; mismatches: string[]; checkedCount: number } | null;
    updatedAt: string;
}

/** Vue d'un modèle ; l'état affiché est RECALCULÉ (jamais cru sur la seule valeur enregistrée). */
export function viewOf(row: Row, levels: LevelRef[]): TemplateView {
    const scope = scopeOf(row);
    const layout = layoutOf(row);
    const proof = proofOf(row);
    const evaluation = row.status === "ARCHIVED" ? null : evaluateTemplate({ layout, scope, proof }, levels);
    const cycles = validateScope(scope, levels).ok ? cyclesOfScope(scope, levels) : [];
    const example = proof?.example ?? null;
    return {
        id: row.id,
        name: row.name,
        status: row.status === "ARCHIVED" ? "ARCHIVED" : (evaluation?.status ?? "DRAFT"),
        sourceKind: row.sourceKind,
        originalName: row.originalName,
        scope,
        layout,
        controls: buildControls(layout, cycles),
        reasons: evaluation && evaluation.status === "DRAFT" ? evaluation.reasons : [],
        provenBy: evaluation && evaluation.status === "PROVEN" ? evaluation.provenBy : null,
        example: example ? { ok: example.ok, description: example.description, mismatches: example.mismatches, checkedCount: example.checkedCount } : null,
        updatedAt: row.updatedAt.toISOString(),
    };
}

/** Recalcule l'état et l'enregistre (PROVEN seulement si la preuve couvre la mise en page actuelle). */
async function syncStatus(row: Row, levels: LevelRef[]): Promise<Row> {
    if (row.status === "ARCHIVED") return row;
    const evaluation = evaluateTemplate({ layout: layoutOf(row), scope: scopeOf(row), proof: proofOf(row) }, levels);
    const data =
        evaluation.status === "PROVEN"
            ? { status: "PROVEN" as const, provenBy: evaluation.provenBy, provenHash: evaluation.hash, provenAt: row.provenAt ?? new Date() }
            : { status: "DRAFT" as const, provenBy: null, provenHash: null, provenAt: null };
    return prisma.bulletinTemplate.update({ where: { id: row.id }, data });
}

// ─────────────────────────── Dépôt ───────────────────────────

const scopeSchema = z.object({
    cycles: z.array(z.enum(["PRIMARY", "SECONDARY_COLLEGE", "SECONDARY_LYCEE"])).max(2).default([]),
    classLevelIds: z.array(z.string().min(1).max(100)).max(30).default([]),
    series: z.array(z.string().min(1).max(5)).max(20).default([]),
    allowBothSecondary: z.boolean().default(false),
});
export type ScopeInput = z.infer<typeof scopeSchema>;
export const parseScope = (value: unknown) => scopeSchema.safeParse(value);

async function checkNoConflict(schoolId: string, scope: Scope, levels: LevelRef[], exceptId: string | null): Promise<string | null> {
    const others = await prisma.bulletinTemplate.findMany({ where: { schoolId, status: { not: "ARCHIVED" }, ...(exceptId ? { id: { not: exceptId } } : {}) } });
    for (const other of others) {
        if (scopesConflict(scope, scopeOf(other), levels)) {
            return `Le modèle « ${other.name} » couvre déjà ces classes au même degré de précision. Archivez-le d'abord, ou choisissez d'autres niveaux.`;
        }
    }
    return null;
}

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string; details?: string[] };

/** Élève et période désignés par un bulletin d'exemple rempli ; erreur claire si introuvables ou ambigus. */
async function expectedForExample(schoolId: string, sample: Sample, layout: TemplateLayout): Promise<{ ok: true; printable: PrintableBulletin; description: string } | { ok: false; error: string }> {
    const nameText = sample.fields.studentName ?? [sample.fields.lastName, sample.fields.firstName].filter(Boolean).join(" ");
    if (!nameText) return { ok: false, error: "Le nom de l'élève du bulletin d'exemple n'a pas pu être lu : l'exemple ne peut pas servir de preuve." };
    const tokensOf = (text: string) => normalizeText(text).split(" ").filter(Boolean).sort().join(" ");
    const wanted = tokensOf(nameText);
    const students = await prisma.studentProfile.findMany({ where: { schoolId }, select: { id: true, user: { select: { firstName: true, lastName: true } } }, take: 8000 });
    const matches = students.filter((s) => tokensOf(`${s.user.lastName} ${s.user.firstName}`) === wanted);
    if (matches.length === 0) return { ok: false, error: `Aucun élève de l'école ne s'appelle « ${nameText} » : l'exemple ne peut pas servir de preuve.` };
    if (matches.length > 1) return { ok: false, error: `Plusieurs élèves s'appellent « ${nameText} » : l'exemple ne peut pas servir de preuve.` };
    const studentId = matches[0].id;

    // Période : numéro + type (trimestre / semestre) lus sur l'exemple, année scolaire si présente
    const periodText = normalizeText(sample.fields.period ?? "");
    const ordinals: Array<[RegExp, number]> = [[/\b(1|1er|1ere|premier|premiere|i)\b/, 1], [/\b(2|2e|2eme|deuxieme|second|seconde|ii)\b/, 2], [/\b(3|3e|3eme|troisieme|iii)\b/, 3]];
    const sequence = ordinals.find(([re]) => re.test(periodText))?.[1] ?? null;
    const type = /semestre/.test(periodText) ? "SEMESTER" : /trimestre/.test(periodText) ? "TRIMESTER" : null;
    const yearDigits = (sample.fields.year ?? "").replace(/[^0-9]/g, "");
    if (sequence === null) return { ok: false, error: `La période « ${sample.fields.period ?? ""} » du bulletin d'exemple n'a pas été comprise : l'exemple ne peut pas servir de preuve.` };
    const periods = await prisma.period.findMany({
        where: { academicYear: { schoolId }, sequence, ...(type ? { type } : {}) },
        select: { id: true, name: true, academicYear: { select: { name: true } } },
    });
    const fit = periods.filter((p) => yearDigits.length === 0 || p.academicYear.name.replace(/[^0-9]/g, "") === yearDigits);
    // Seules les périodes où l'élève était inscrit
    const enrolledPeriods: typeof fit = [];
    for (const p of fit) {
        const student = await loadBulletinStudent(studentId, p.id);
        if (student && student.enrollments.length > 0) enrolledPeriods.push(p);
    }
    if (enrolledPeriods.length !== 1) return { ok: false, error: enrolledPeriods.length === 0 ? "Aucune période de l'école ne correspond à celle du bulletin d'exemple pour cet élève." : "Plusieurs périodes correspondent à celle du bulletin d'exemple." };
    const period = enrolledPeriods[0];
    const student = await loadBulletinStudent(studentId, period.id);
    const bulletin = student ? await buildBulletinFrom(student, studentId, period.id) : null;
    if (!bulletin || bulletin.class.schoolId !== schoolId) return { ok: false, error: "Le bulletin de cet élève n'a pas pu être calculé pour cette période." };
    void layout;
    return { ok: true, printable: toPrintable(bulletin), description: `${bulletin.class.name}, ${bulletin.period} ${bulletin.academicYear}` };
}

export async function createTemplate(input: { schoolId: string; userId: string; name: string; data: Uint8Array; originalName: string; scope?: ScopeInput | null }): Promise<ServiceResult<TemplateView>> {
    const [levels, subjects] = await Promise.all([loadLevels(input.schoolId), loadSubjects(input.schoolId)]);
    const scope: Scope = input.scope ? { ...input.scope } : { cycles: [], classLevelIds: [], series: [], allowBothSecondary: false };
    if (precisionOf(scope) !== null) {
        const check = validateScope(scope, levels);
        if (!check.ok) return { ok: false, status: 400, error: check.error };
        const conflict = await checkNoConflict(input.schoolId, scope, levels, null);
        if (conflict) return { ok: false, status: 409, error: conflict };
    }
    const ingest: IngestResult = await ingestUpload(input.data, subjects);
    if (!ingest.ok) return { ok: false, status: 422, error: ingest.error };

    // Preuve par bulletin d'exemple rempli
    let proof: ProofReport = {};
    if (ingest.layout.filled) {
        const expected = await expectedForExample(input.schoolId, ingest.sample, ingest.layout);
        if (expected.ok) {
            const result = proveAgainst(ingest.layout, ingest.sample, expected.printable);
            proof = {
                example: {
                    kind: "EXAMPLE",
                    ok: result.ok,
                    layoutHash: layoutHash(ingest.layout),
                    exampleCycle: expected.printable.cycle,
                    mismatches: result.mismatches,
                    checkedCount: result.checks.length,
                    description: expected.description,
                },
            };
        } else {
            proof = { example: { kind: "EXAMPLE", ok: false, layoutHash: layoutHash(ingest.layout), exampleCycle: "SECONDARY_COLLEGE", mismatches: [expected.error], checkedCount: 0, description: "Exemple non identifié" } };
        }
    }

    const storedFilename = `model_${randomId()}_${Date.now()}.${ingest.kind === "PDF" ? "pdf" : ingest.mime === "image/png" ? "png" : ingest.mime === "image/jpeg" ? "jpg" : "webp"}`;
    await prisma.storedFile.create({
        data: {
            type: MODEL_FILE_TYPE,
            storedFilename,
            originalFilename: input.originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "modele",
            mimeType: ingest.mime,
            size: ingest.bytes.length,
            data: new Uint8Array(ingest.bytes),
            uploaderId: input.userId,
            schoolId: input.schoolId,
        },
    });
    const row = await prisma.bulletinTemplate.create({
        data: {
            schoolId: input.schoolId,
            name: input.name.trim().slice(0, 80) || "Modèle de bulletin",
            sourceKind: ingest.kind,
            fileName: storedFilename,
            originalName: input.originalName.slice(0, 120),
            layout: ingest.layout as unknown as Prisma.InputJsonValue,
            cycles: scope.cycles,
            classLevelIds: scope.classLevelIds,
            series: scope.series,
            allowBothSecondary: scope.allowBothSecondary,
            proofReport: proof as unknown as Prisma.InputJsonValue,
            createdById: input.userId,
            updatedById: input.userId,
        },
    });
    return { ok: true, value: viewOf(await syncStatus(row, levels), levels) };
}

// ─────────────────────────── Modification ───────────────────────────

const boxSchema = z.object({ x: z.number().finite(), y: z.number().finite(), w: z.number().finite().positive(), h: z.number().finite().positive() });
const COLUMN_KINDS = ["subject", "coef", "mi", "dev1", "dev2", "avg", "ignored"] as const;
const FIELD_KINDS = ["studentName", "lastName", "firstName", "className", "period", "year", "matricule", "generalAverage", "rank", "classSize", "annualAverage", "signature"] as const;

export const patchSchema = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    scope: scopeSchema.optional(),
    columns: z.array(z.object({ id: z.string().min(1).max(40), kind: z.enum(COLUMN_KINDS), x0: z.number().finite(), x1: z.number().finite() })).max(20).optional(),
    fields: z.array(z.object({ id: z.string().min(1).max(40), kind: z.enum(FIELD_KINDS), box: boxSchema })).max(40).optional(),
    rows: z.array(z.object({ id: z.string().min(1).max(40), subjectId: z.string().min(1).max(100).nullable() })).max(60).optional(),
});
export type PatchInput = z.infer<typeof patchSchema>;

/** Applique les corrections de la personne (case déplacée, rôle d'une colonne, matière d'une ligne). */
function applyEdits(layout: TemplateLayout, edits: PatchInput, validSubjectIds: Set<string>): { layout: TemplateLayout; error?: string } {
    const { width, height } = layout.page;
    const inPage = (b: { x: number; y: number; w: number; h: number }) => b.x >= 0 && b.y >= 0 && b.x + b.w <= width + 0.5 && b.y + b.h <= height + 0.5;
    let columns = layout.columns;
    let fields = layout.fields;
    let rows = layout.rows;
    if (edits.columns) {
        const byId = new Map(edits.columns.map((c) => [c.id, c]));
        for (const c of edits.columns) if (!(c.x0 >= 0 && c.x1 <= width + 0.5 && c.x1 - c.x0 >= 8)) return { layout, error: "Une colonne sort de la page ou est trop étroite." };
        columns = layout.columns.map((c): LayoutColumn => {
            const e = byId.get(c.id);
            return e ? { ...c, kind: e.kind, x0: e.x0, x1: e.x1, confidence: 1, confirmed: false, note: undefined } : c;
        });
        const seen = new Set<string>();
        for (const c of columns) {
            if (c.kind === "ignored") continue;
            if (seen.has(c.kind)) return { layout, error: "Deux colonnes ont le même rôle." };
            seen.add(c.kind);
        }
    }
    if (edits.fields) {
        const existing = new Map(layout.fields.map((f) => [f.id, f]));
        for (const f of edits.fields) if (!inPage(f.box)) return { layout, error: "Une case sort de la page." };
        const edited = new Map(edits.fields.map((f) => [f.id, f]));
        // Les cases absentes de la liste sont retirées ; celles qui n'existaient pas sont ajoutées (posées à la main)
        fields = edits.fields.map((e): LayoutField => {
            const old = existing.get(e.id);
            const label = old?.label ?? "(placée à la main)";
            return old ? { ...old, kind: e.kind, box: e.box, confidence: 1, confirmed: false, note: undefined } : { id: e.id, kind: e.kind, label, box: e.box, confidence: 1, confirmed: false };
        });
        void edited;
        const kinds = new Set<string>();
        for (const f of fields) {
            if (kinds.has(f.kind)) return { layout, error: `Deux cases « ${f.kind} » : une seule par type.` };
            kinds.add(f.kind);
        }
    }
    if (edits.rows) {
        const byId = new Map(edits.rows.map((r) => [r.id, r]));
        for (const r of edits.rows) if (r.subjectId !== null && !validSubjectIds.has(r.subjectId)) return { layout, error: "Une matière choisie n'existe pas dans cet établissement." };
        rows = layout.rows.map((r) => {
            const e = byId.get(r.id);
            return e ? { ...r, subjectId: e.subjectId, subjectConfidence: e.subjectId ? 1 : 0 } : r;
        });
        const used = new Set<string>();
        for (const r of rows) {
            if (!r.subjectId) continue;
            if (used.has(r.subjectId)) return { layout, error: "Une même matière est choisie sur deux lignes." };
            used.add(r.subjectId);
        }
    }
    return { layout: { ...layout, columns, fields, rows } };
}

export async function updateTemplate(schoolId: string, id: string, userId: string, edits: PatchInput): Promise<ServiceResult<TemplateView>> {
    const row = await prisma.bulletinTemplate.findFirst({ where: { id, schoolId } });
    if (!row) return { ok: false, status: 404, error: "Modèle introuvable." };
    if (row.status === "ARCHIVED") return { ok: false, status: 409, error: "Ce modèle est archivé." };
    const [levels, subjects] = await Promise.all([loadLevels(schoolId), loadSubjects(schoolId)]);

    let scope = scopeOf(row);
    if (edits.scope) {
        scope = { ...edits.scope };
        const check = validateScope(scope, levels);
        if (!check.ok) return { ok: false, status: 400, error: check.error };
        const conflict = await checkNoConflict(schoolId, scope, levels, id);
        if (conflict) return { ok: false, status: 409, error: conflict };
    }
    const applied = applyEdits(layoutOf(row), edits, new Set(subjects.map((s) => s.id)));
    if (applied.error) return { ok: false, status: 400, error: applied.error };

    const updated = await prisma.bulletinTemplate.update({
        where: { id },
        data: {
            ...(edits.name ? { name: edits.name } : {}),
            cycles: scope.cycles,
            classLevelIds: scope.classLevelIds,
            series: scope.series,
            allowBothSecondary: scope.allowBothSecondary,
            layout: applied.layout as unknown as Prisma.InputJsonValue,
            updatedById: userId,
        },
    });
    return { ok: true, value: viewOf(await syncStatus(updated, levels), levels) };
}

/** « C'est bon » : la personne a vérifié l'aperçu, chaque case est confirmée pour la mise en page actuelle. */
export async function confirmTemplate(schoolId: string, id: string, userId: string): Promise<ServiceResult<TemplateView>> {
    const row = await prisma.bulletinTemplate.findFirst({ where: { id, schoolId } });
    if (!row) return { ok: false, status: 404, error: "Modèle introuvable." };
    if (row.status === "ARCHIVED") return { ok: false, status: 409, error: "Ce modèle est archivé." };
    const levels = await loadLevels(schoolId);
    const scope = scopeOf(row);
    const check = validateScope(scope, levels);
    if (!check.ok) return { ok: false, status: 400, error: `Avant de confirmer, indiquez les classes couvertes : ${check.error}` };
    const layout = confirmAll(layoutOf(row));
    const current = evaluateTemplate({ layout, scope, proof: { confirmation: { layoutHash: layoutHash(layout), at: new Date().toISOString(), by: userId } } }, levels);
    if (current.status === "DRAFT") return { ok: false, status: 422, error: "Des éléments obligatoires manquent : corrigez-les avant de confirmer.", details: current.reasons };
    const proof: ProofReport = { ...(proofOf(row) ?? {}), confirmation: { layoutHash: layoutHash(layout), at: new Date().toISOString(), by: userId } };
    const updated = await prisma.bulletinTemplate.update({ where: { id }, data: { layout: layout as unknown as Prisma.InputJsonValue, proofReport: proof as unknown as Prisma.InputJsonValue, updatedById: userId } });
    return { ok: true, value: viewOf(await syncStatus(updated, levels), levels) };
}

/** Archivage : le modèle n'est plus utilisé mais rien n'est effacé (le fichier non plus). */
export async function archiveTemplate(schoolId: string, id: string, userId: string): Promise<ServiceResult<{ id: string }>> {
    const row = await prisma.bulletinTemplate.findFirst({ where: { id, schoolId } });
    if (!row) return { ok: false, status: 404, error: "Modèle introuvable." };
    await prisma.bulletinTemplate.update({ where: { id }, data: { status: "ARCHIVED", provenBy: null, provenHash: null, provenAt: null, updatedById: userId } });
    return { ok: true, value: { id } };
}

export async function listTemplates(schoolId: string): Promise<{ templates: TemplateView[]; levels: LevelRef[] }> {
    const [rows, levels] = await Promise.all([prisma.bulletinTemplate.findMany({ where: { schoolId, status: { not: "ARCHIVED" } }, orderBy: { createdAt: "asc" } }), loadLevels(schoolId)]);
    return { templates: rows.map((r) => viewOf(r, levels)), levels };
}

export async function getTemplate(schoolId: string, id: string): Promise<{ row: Row; view: TemplateView; levels: LevelRef[] } | null> {
    const row = await prisma.bulletinTemplate.findFirst({ where: { id, schoolId } });
    if (!row) return null;
    const levels = await loadLevels(schoolId);
    return { row, view: viewOf(row, levels), levels };
}

/** Octets du fond d'un modèle de CETTE école (jamais d'une autre). */
export async function readTemplateFile(schoolId: string, row: Pick<Row, "fileName">): Promise<{ data: Buffer; mime: string } | null> {
    const file = await prisma.storedFile.findUnique({ where: { storedFilename: row.fileName }, select: { type: true, schoolId: true, mimeType: true, data: true } });
    if (!file || file.type !== MODEL_FILE_TYPE || file.schoolId !== schoolId) return null;
    return { data: Buffer.from(file.data), mime: file.mimeType };
}

// ─────────────────────────── Couverture des classes ───────────────────────────

export interface CoverageLine {
    levelId: string;
    levelName: string;
    cycle: Cycle;
    series: string | null;
    classCount: number;
    templateId: string | null;
    templateName: string | null;
    templateStatus: "DRAFT" | "PROVEN" | null;
    /** Précision du rattachement : série, niveau ou cycle. */
    precision: "SERIE" | "NIVEAU" | "CYCLE" | null;
    conflict: string | null;
}

/** Pour chaque niveau (et série du lycée) de l'école : le modèle utilisé, ou « bulletin standard ». */
export async function coverage(schoolId: string): Promise<CoverageLine[]> {
    const [rows, levels, classes] = await Promise.all([
        prisma.bulletinTemplate.findMany({ where: { schoolId, status: { not: "ARCHIVED" } } }),
        loadLevels(schoolId),
        prisma.class.findMany({ where: { schoolId, deletedAt: null }, select: { name: true, classLevelId: true } }),
    ]);
    const candidates = rows.map((r) => ({ row: r, view: viewOf(r, levels), name: r.name, scope: scopeOf(r) }));
    const lines: CoverageLine[] = [];
    for (const level of levels) {
        const ofLevel = classes.filter((c) => c.classLevelId === level.id);
        const seriesList = level.cycle === "SECONDARY_LYCEE" ? [...new Set(ofLevel.map((c) => seriesOfClassName(c.name)).filter((s): s is string => s !== null))].sort() : [];
        const groups: Array<{ series: string | null; name: string; count: number }> =
            seriesList.length > 0
                ? [
                      ...seriesList.map((s) => ({ series: s, name: ofLevel.find((c) => seriesOfClassName(c.name) === s)!.name, count: ofLevel.filter((c) => seriesOfClassName(c.name) === s).length })),
                      ...(ofLevel.some((c) => seriesOfClassName(c.name) === null) ? [{ series: null, name: level.name, count: ofLevel.filter((c) => seriesOfClassName(c.name) === null).length }] : []),
                  ]
                : [{ series: null, name: ofLevel[0]?.name ?? level.name, count: ofLevel.length }];
        for (const group of groups) {
            const picked = pickTemplateFor(candidates, { classLevelId: level.id, cycle: level.cycle, name: group.series ? group.name : level.cycle === "SECONDARY_LYCEE" ? level.name : group.name });
            lines.push({
                levelId: level.id,
                levelName: level.name,
                cycle: level.cycle,
                series: group.series,
                classCount: group.count,
                templateId: picked.ok ? picked.template.row.id : null,
                templateName: picked.ok ? picked.template.name : null,
                templateStatus: picked.ok ? (picked.template.view.status === "PROVEN" ? "PROVEN" : "DRAFT") : null,
                precision: picked.ok ? (picked.precision === 3 ? "SERIE" : picked.precision === 2 ? "NIVEAU" : "CYCLE") : null,
                conflict: !picked.ok && picked.reason === "CONFLICT" ? picked.error : null,
            });
        }
    }
    return lines;
}
