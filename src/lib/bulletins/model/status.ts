/**
 * État d'un modèle : BROUILLON ou PROUVÉ, calculé (jamais cru sur parole).
 *
 * PROUVÉ exige :
 *  - une portée valide (cycle, niveaux ou séries) et aucun élément obligatoire manquant pour ces cycles ;
 *  - ET (a) un bulletin d'exemple dont chaque nombre concorde, prouvé pour CETTE mise en page
 *    et pour un cycle couvert par le modèle, OU (b) une confirmation de la personne enregistrée
 *    pour CETTE mise en page (empreinte identique).
 * Toute modification de la mise en page change l'empreinte : la preuve ne la couvre plus.
 */
import { layoutHash, missingRequired } from "./controls";
import type { Cycle, LevelRef, Scope } from "./scope";
import { validateScope } from "./scope";
import type { TemplateLayout } from "./types";

export interface ExampleProof {
    kind: "EXAMPLE";
    ok: boolean;
    layoutHash: string;
    exampleCycle: Cycle;
    mismatches: string[];
    checkedCount: number;
    /** Libellé non personnel de l'exemple (classe, période) pour l'affichage. */
    description: string;
}

export interface Confirmation {
    layoutHash: string;
    at: string;
    by: string | null;
}

export interface ProofReport {
    example?: ExampleProof | null;
    confirmation?: Confirmation | null;
}

export interface EvaluableTemplate {
    layout: TemplateLayout;
    scope: Scope;
    proof: ProofReport | null;
}

export type Evaluation =
    | { status: "PROVEN"; provenBy: "EXAMPLE" | "CONFIRMATION"; hash: string }
    | { status: "DRAFT"; reasons: string[]; hash: string };

/** Cycles que couvre une portée (pour savoir quelles colonnes sont obligatoires). */
export function cyclesOfScope(scope: Scope, levels: LevelRef[]): Cycle[] {
    if (scope.series.length > 0) return ["SECONDARY_LYCEE"];
    if (scope.classLevelIds.length > 0) return [...new Set(scope.classLevelIds.map((id) => levels.find((l) => l.id === id)?.cycle).filter((c): c is Cycle => Boolean(c)))];
    return scope.cycles;
}

export function evaluateTemplate(template: EvaluableTemplate, levels: LevelRef[]): Evaluation {
    const hash = layoutHash(template.layout);
    const reasons: string[] = [];
    const check = validateScope(template.scope, levels);
    if (!check.ok) reasons.push(check.error);
    const cycles = check.ok ? cyclesOfScope(template.scope, levels) : [];
    if (check.ok) {
        const missing = missingRequired(template.layout, cycles);
        for (const m of missing) reasons.push(m);
    }
    if (reasons.length > 0) return { status: "DRAFT", reasons, hash };

    const example = template.proof?.example;
    if (example?.ok && example.layoutHash === hash && cycles.includes(example.exampleCycle)) {
        return { status: "PROVEN", provenBy: "EXAMPLE", hash };
    }
    const confirmation = template.proof?.confirmation;
    if (confirmation && confirmation.layoutHash === hash) return { status: "PROVEN", provenBy: "CONFIRMATION", hash };

    if (example && !example.ok) reasons.push("Le bulletin d'exemple ne concorde pas avec le calcul de l'application (voir les écarts).");
    else if (example?.ok && example.layoutHash !== hash) reasons.push("La mise en page a changé depuis la preuve : confirmez de nouveau les cases.");
    else if (example?.ok && !cycles.includes(example.exampleCycle)) reasons.push("Le bulletin d'exemple est d'un autre cycle que ceux couverts par ce modèle : confirmez les cases.");
    else if (confirmation) reasons.push("La mise en page a changé depuis votre confirmation : confirmez de nouveau les cases.");
    else reasons.push("Pas encore prouvé : déposez un bulletin d'exemple rempli, ou vérifiez l'aperçu et cliquez « C'est bon ».");
    return { status: "DRAFT", reasons, hash };
}
