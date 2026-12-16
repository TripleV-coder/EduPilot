import type { SchoolLevel } from "@prisma/client";
import { OFFICIAL_SERIES, seriesFullLabel } from "@/lib/benin/series";

/**
 * Référentiel canonique des cycles du système éducatif béninois.
 *
 * Source unique, typée par l'enum `SchoolLevel` (prisma) — évite l'incohérence
 * historique du `levelConfig` (clé "COLLEGE" ≠ enum "SECONDARY_COLLEGE").
 *
 * Cycles RÉELS = PRIMARY / SECONDARY_COLLEGE / SECONDARY_LYCEE.
 * `MIXED` n'est pas un cycle : c'est un méta-niveau d'école multi-cycles —
 * remplacé par `School.offeredLevels` (liste des cycles réellement offerts).
 */

export type RealCycle = "PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE";
export type FinalExam = "CEP" | "BEPC" | "BAC";

export interface CycleSeries {
  code: string;
  name: string;
}

export interface LevelCycle {
  level: RealCycle;
  label: string;
  shortLabel: string;
  /** Codes des classes-niveaux du cycle (CI…CM2, 6EME…3EME, 2NDE…TLE). */
  grades: string[];
  /** Examen national de fin de cycle. */
  finalExam: FinalExam;
  /** Séries (lycée uniquement). */
  series?: CycleSeries[];
  order: number;
}

// Séries du lycée (second cycle) — référentiel unique : src/lib/benin/series.ts
export const LYCEE_SERIES: CycleSeries[] = OFFICIAL_SERIES.map((s) => ({
  code: s.code,
  name: seriesFullLabel(s.code),
}));

export const LEVEL_CYCLES: Record<RealCycle, LevelCycle> = {
  PRIMARY: {
    level: "PRIMARY",
    label: "Primaire",
    shortLabel: "Primaire",
    grades: ["CI", "CP", "CE1", "CE2", "CM1", "CM2"],
    finalExam: "CEP",
    order: 1,
  },
  SECONDARY_COLLEGE: {
    level: "SECONDARY_COLLEGE",
    label: "Collège (premier cycle)",
    shortLabel: "Collège",
    grades: ["6EME", "5EME", "4EME", "3EME"],
    finalExam: "BEPC",
    order: 2,
  },
  SECONDARY_LYCEE: {
    level: "SECONDARY_LYCEE",
    label: "Lycée (second cycle)",
    shortLabel: "Lycée",
    grades: ["2NDE", "1ERE", "TLE"],
    finalExam: "BAC",
    series: LYCEE_SERIES,
    order: 3,
  },
};

const REAL_CYCLES: RealCycle[] = ["PRIMARY", "SECONDARY_COLLEGE", "SECONDARY_LYCEE"];

/** Vrai si la valeur d'enum est un cycle réel (≠ MIXED). */
export function isRealCycle(level: SchoolLevel): level is RealCycle {
  return (REAL_CYCLES as string[]).includes(level);
}

/** Les 3 cycles, ordonnés (primaire → collège → lycée). */
export function orderedCycles(): LevelCycle[] {
  return REAL_CYCLES.map((c) => LEVEL_CYCLES[c]);
}

/** Config d'un cycle (null si MIXED ou inconnu). */
export function getCycle(level: SchoolLevel): LevelCycle | null {
  return isRealCycle(level) ? LEVEL_CYCLES[level] : null;
}

export function examForLevel(level: SchoolLevel): FinalExam | null {
  return getCycle(level)?.finalExam ?? null;
}

export function cycleLabel(level: SchoolLevel): string {
  return getCycle(level)?.label ?? "Multi-cycles";
}

/** Cycle auquel appartient un code de classe-niveau (ex. "3EME" → SECONDARY_COLLEGE). */
export function levelForGrade(gradeCode: string): RealCycle | null {
  const code = gradeCode.trim().toUpperCase();
  for (const cycle of REAL_CYCLES) {
    if (LEVEL_CYCLES[cycle].grades.includes(code)) return cycle;
  }
  return null;
}

/** Examens nationaux offerts par un ensemble de cycles (déduplication ordonnée). */
export function examsForOfferedLevels(offered: SchoolLevel[]): FinalExam[] {
  return orderedCycles()
    .filter((c) => offered.includes(c.level))
    .map((c) => c.finalExam);
}

/** Normalise/ordonne une liste de cycles offerts (filtre MIXED et doublons). */
export function normalizeOfferedLevels(offered: SchoolLevel[]): RealCycle[] {
  return REAL_CYCLES.filter((c) => offered.includes(c));
}

/** Sous-secteur d'une école : primaire ou secondaire (collège, lycée) ; « MIXED » si elle mêle les deux. */
export type SubSector = "PRIMARY" | "SECONDARY" | "MIXED";

export function subSectorOf(school: { level: SchoolLevel; offeredLevels: SchoolLevel[] }): SubSector {
  const cycles = normalizeOfferedLevels(school.offeredLevels.length > 0 ? school.offeredLevels : [school.level]);
  const primary = cycles.includes("PRIMARY");
  const secondary = cycles.some((c) => c !== "PRIMARY");
  if (primary && secondary) return "MIXED";
  return primary ? "PRIMARY" : secondary ? "SECONDARY" : "MIXED";
}

/**
 * Même couloir : primaire et secondaire ne se croisent jamais, même entre un site principal et son
 * annexe (décision du 2026-12-15). Une école mixte (interdite par la décision du 2026-09-25 : un
 * espace = un seul sous-secteur) ne partage son couloir avec aucune autre.
 */
export function sameSubSector(
  a: { level: SchoolLevel; offeredLevels: SchoolLevel[] },
  b: { level: SchoolLevel; offeredLevels: SchoolLevel[] },
): boolean {
  const sector = subSectorOf(a);
  return sector !== "MIXED" && sector === subSectorOf(b);
}

/**
 * Chaîne officielle des classes-niveaux du Bénin (primaire → collège → lycée).
 * Sert au passage CM2 → 6ᵉ quand l'école offre les deux cycles (séquence Prisma
 * seule ne suffit pas : chaque cycle peut repartir à 1).
 */
export const BENIN_GRADE_CHAIN: readonly string[] = [
  ...LEVEL_CYCLES.PRIMARY.grades,
  ...LEVEL_CYCLES.SECONDARY_COLLEGE.grades,
  ...LEVEL_CYCLES.SECONDARY_LYCEE.grades,
];

/** Code de la classe-niveau suivante (ex. CM2 → 6EME), ou null en fin de parcours. */
export function nextBeninGrade(gradeCode: string): string | null {
  const code = gradeCode.trim().toUpperCase();
  const index = BENIN_GRADE_CHAIN.indexOf(code);
  if (index < 0 || index >= BENIN_GRADE_CHAIN.length - 1) return null;
  return BENIN_GRADE_CHAIN[index + 1] ?? null;
}
