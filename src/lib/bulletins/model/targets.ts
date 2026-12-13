/** Niveaux (identifiants) qu'une portée de modèle couvre : sert à proposer de vrais élèves pour l'aperçu. */
import type { LevelRef, Scope } from "./scope";

export function coveredLevelIdsOf(scope: Scope, levels: LevelRef[]): string[] {
    if (scope.series.length > 0) {
        return scope.classLevelIds.length > 0 ? scope.classLevelIds : levels.filter((l) => l.cycle === "SECONDARY_LYCEE").map((l) => l.id);
    }
    if (scope.classLevelIds.length > 0) return scope.classLevelIds;
    return levels.filter((l) => scope.cycles.includes(l.cycle)).map((l) => l.id);
}
