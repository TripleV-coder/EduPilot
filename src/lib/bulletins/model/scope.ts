/**
 * Quelles classes un modèle de bulletin couvre-t-il ?
 *
 * Trois degrés de précision : série (lycée) > niveau (6e, 5e…, 2nde…, CM2) > cycle
 * (primaire, collège = premier cycle, lycée = second cycle). Le plus précis gagne.
 * Primaire et secondaire ne se mélangent jamais ; collège et lycée ne partagent un
 * modèle que sur choix explicite de l'école. Un même niveau n'a jamais deux modèles
 * au même degré de précision.
 */
import { OFFICIAL_SERIES } from "@/lib/benin/series";

export type Cycle = "PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE";

export const CYCLE_LABELS: Record<Cycle, string> = {
    PRIMARY: "Primaire",
    SECONDARY_COLLEGE: "Premier cycle (collège)",
    SECONDARY_LYCEE: "Second cycle (lycée)",
};

export interface LevelRef {
    id: string;
    code: string;
    name: string;
    cycle: Cycle;
}

export interface Scope {
    cycles: Cycle[];
    classLevelIds: string[];
    /** Séries du lycée, en notation courte (« C », « D », « A1 »…). */
    series: string[];
    /** Choix explicite : un même modèle pour le collège et le lycée. */
    allowBothSecondary: boolean;
}

export type Precision = 1 | 2 | 3;

export const SERIES_CODES: string[] = OFFICIAL_SERIES.map((s) => s.short);

export function precisionOf(scope: Scope): Precision | null {
    if (scope.series.length > 0) return 3;
    if (scope.classLevelIds.length > 0) return 2;
    if (scope.cycles.length > 0) return 1;
    return null;
}

export type ScopeCheck = { ok: true } | { ok: false; error: string };

function cyclesOfLevels(ids: string[], levels: LevelRef[]): Cycle[] | null {
    const out = new Set<Cycle>();
    for (const id of ids) {
        const level = levels.find((l) => l.id === id);
        if (!level) return null;
        out.add(level.cycle);
    }
    return [...out];
}

function secondaryMixOk(cycles: Cycle[], allowBoth: boolean): ScopeCheck {
    if (cycles.includes("PRIMARY") && cycles.length > 1) {
        return { ok: false, error: "Un modèle ne peut pas servir à la fois au primaire et au secondaire : déposez un modèle pour chacun." };
    }
    if (cycles.length > 1 && !allowBothSecondary(cycles, allowBoth)) {
        return { ok: false, error: "Un même modèle pour le collège et le lycée doit être demandé explicitement." };
    }
    return { ok: true };
}

function allowBothSecondary(cycles: Cycle[], allowBoth: boolean): boolean {
    return allowBoth && cycles.length === 2 && cycles.includes("SECONDARY_COLLEGE") && cycles.includes("SECONDARY_LYCEE");
}

/** Vérifie qu'une portée est cohérente (étanchéité des cycles, niveaux de l'école, séries connues). */
export function validateScope(scope: Scope, levels: LevelRef[]): ScopeCheck {
    const precision = precisionOf(scope);
    if (precision === null) return { ok: false, error: "Choisissez un cycle, des niveaux ou une série." };
    if (precision === 3) {
        const unknown = scope.series.filter((s) => !SERIES_CODES.includes(s));
        if (unknown.length) return { ok: false, error: `Série inconnue : ${unknown.join(", ")}.` };
        if (scope.classLevelIds.length > 0) {
            const cycles = cyclesOfLevels(scope.classLevelIds, levels);
            if (!cycles) return { ok: false, error: "Un des niveaux choisis n'existe pas dans cet établissement." };
            if (cycles.some((c) => c !== "SECONDARY_LYCEE")) return { ok: false, error: "Les séries n'existent qu'au lycée (second cycle)." };
        }
        if (scope.cycles.some((c) => c !== "SECONDARY_LYCEE")) return { ok: false, error: "Les séries n'existent qu'au lycée (second cycle)." };
        return { ok: true };
    }
    if (precision === 2) {
        const cycles = cyclesOfLevels(scope.classLevelIds, levels);
        if (!cycles) return { ok: false, error: "Un des niveaux choisis n'existe pas dans cet établissement." };
        return secondaryMixOk(cycles, scope.allowBothSecondary);
    }
    return secondaryMixOk(scope.cycles, scope.allowBothSecondary);
}

/** Niveaux (identifiants) que couvre une portée. */
function coveredLevelIds(scope: Scope, levels: LevelRef[]): Set<string> {
    const precision = precisionOf(scope);
    if (precision === 2) return new Set(scope.classLevelIds);
    if (precision === 3) {
        return new Set(scope.classLevelIds.length > 0 ? scope.classLevelIds : levels.filter((l) => l.cycle === "SECONDARY_LYCEE").map((l) => l.id));
    }
    return new Set(levels.filter((l) => scope.cycles.includes(l.cycle)).map((l) => l.id));
}

/** Deux portées de même précision se chevauchent-elles ? (deux modèles actifs sur un même niveau) */
export function scopesConflict(a: Scope, b: Scope, levels: LevelRef[]): boolean {
    const pa = precisionOf(a);
    if (pa === null || pa !== precisionOf(b)) return false;
    const la = coveredLevelIds(a, levels);
    const sharedLevel = [...coveredLevelIds(b, levels)].some((id) => la.has(id));
    if (!sharedLevel) return false;
    if (pa === 3) return a.series.some((s) => b.series.includes(s));
    return true;
}

/** Série d'une classe d'après son nom (« 2nde C », « Tle D », « 1ère A2 »), ou null. */
export function seriesOfClassName(name: string): string | null {
    const token = name
        .trim()
        .toUpperCase()
        .match(/(?:^|[\s\-_])([A-Z]{1,3}\d?)\s*\d*$/)?.[1];
    return token && SERIES_CODES.includes(token) ? token : null;
}

export interface ClassRef {
    classLevelId: string;
    cycle: Cycle;
    name: string;
}

export type Pick<T> = { ok: true; template: T; precision: Precision } | { ok: false; reason: "NONE" } | { ok: false; reason: "CONFLICT"; error: string };

/**
 * Modèle d'une classe : série > niveau > cycle. `null` (reason NONE) = bulletin standard.
 * Si deux modèles se disputent la même précision (données incohérentes), rien n'est choisi.
 */
export function pickTemplateFor<T extends { scope: Scope; name: string }>(templates: T[], klass: ClassRef): Pick<T> {
    const series = klass.cycle === "SECONDARY_LYCEE" ? seriesOfClassName(klass.name) : null;
    const tiers: Array<{ precision: Precision; matches: (s: Scope) => boolean }> = [
        {
            precision: 3,
            matches: (s) => series !== null && s.series.includes(series) && (s.classLevelIds.length === 0 || s.classLevelIds.includes(klass.classLevelId)),
        },
        { precision: 2, matches: (s) => s.series.length === 0 && s.classLevelIds.includes(klass.classLevelId) },
        { precision: 1, matches: (s) => s.series.length === 0 && s.classLevelIds.length === 0 && s.cycles.includes(klass.cycle) },
    ];
    for (const tier of tiers) {
        const found = templates.filter((t) => tier.matches(t.scope));
        if (found.length === 1) return { ok: true, template: found[0], precision: tier.precision };
        if (found.length > 1) return { ok: false, reason: "CONFLICT", error: `Plusieurs modèles (${found.map((f) => f.name).join(", ")}) couvrent la classe « ${klass.name} » au même degré de précision.` };
    }
    return { ok: false, reason: "NONE" };
}
