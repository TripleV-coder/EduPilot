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
import { REANALYSE_MESSAGE, layoutHash, missingRequired } from "./controls";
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

/**
 * Essai de production réel : pour chaque cycle couvert, un bulletin a été écrit sur ce modèle (élève réel
 * de l'école si ses notes sont complètes, sinon ses matières avec des notes d'essai : `synthetic`) puis le
 * PDF produit a été relu sans aucun refus. Pour une image, le résultat a aussi été relu par reconnaissance
 * de caractères (valeurs écrites en place, anciennes valeurs disparues).
 */
export interface Verification {
    layoutHash: string;
    cycles: Cycle[];
    at: string;
    items: Array<{ cycle: Cycle; synthetic: boolean; description: string; imageChecked: boolean }>;
}

export interface ProofReport {
    example?: ExampleProof | null;
    confirmation?: Confirmation | null;
    verification?: Verification | null;
    /** Dernier échec de l'essai de production (raisons lisibles), pour la mise en page indiquée. */
    verificationFailure?: { layoutHash: string; reasons: string[] } | null;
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
    // Tout modèle : l'étape « Textes et images du modèle » doit être validée par une personne
    const review = template.layout.textReview;
    if (review && review.items.length > 0 && !(review.validated && review.validated.hash === hash)) {
        reasons.push("Étape « Textes et images du modèle » à valider : choisissez, pour chaque texte et chaque image, de le garder ou de l'effacer.");
    }
    if (template.layout.reviewVersion === undefined || (template.layout.filled && template.layout.sampleValueBoxes === undefined)) reasons.push(REANALYSE_MESSAGE);
    const check = validateScope(template.scope, levels);
    if (!check.ok) reasons.push(check.error);
    const cycles = check.ok ? cyclesOfScope(template.scope, levels) : [];
    if (check.ok) {
        const missing = missingRequired(template.layout, cycles);
        for (const m of missing) reasons.push(m);
    }
    if (reasons.length > 0) return { status: "DRAFT", reasons, hash };

    const example = template.proof?.example;
    const confirmation = template.proof?.confirmation;
    const exampleOk = Boolean(example?.ok && example.layoutHash === hash && cycles.includes(example.exampleCycle));
    const confirmed = Boolean(confirmation && confirmation.layoutHash === hash);
    if (exampleOk || confirmed) {
        // Aucune preuve ne suffit sans essai de production réussi pour CETTE mise en page et tous les cycles couverts
        const verification = template.proof?.verification;
        const verified = verification?.layoutHash === hash && cycles.every((c) => verification.cycles.includes(c));
        if (verified) return { status: "PROVEN", provenBy: exampleOk ? "EXAMPLE" : "CONFIRMATION", hash };
        const failure = template.proof?.verificationFailure;
        if (failure && failure.layoutHash === hash) return { status: "DRAFT", reasons: ["L'essai de production a échoué :", ...failure.reasons], hash };
        return { status: "DRAFT", reasons: ["Essai de production pas encore fait pour cette mise en page."], hash };
    }

    if (example && !example.ok) reasons.push("Le bulletin d'exemple ne concorde pas avec le calcul de l'application (voir les écarts).");
    else if (example?.ok && example.layoutHash !== hash) reasons.push("La mise en page a changé depuis la preuve : confirmez de nouveau les cases.");
    else if (example?.ok && !cycles.includes(example.exampleCycle)) reasons.push("Le bulletin d'exemple est d'un autre cycle que ceux couverts par ce modèle : confirmez les cases.");
    else if (confirmation) reasons.push("La mise en page a changé depuis votre confirmation : confirmez de nouveau les cases.");
    else reasons.push("Pas encore prouvé : déposez un bulletin d'exemple rempli, ou vérifiez l'aperçu et cliquez « C'est bon ».");
    return { status: "DRAFT", reasons, hash };
}
