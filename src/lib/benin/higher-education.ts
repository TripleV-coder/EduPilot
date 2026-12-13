/**
 * Filières d'études supérieures proposées à l'orientation post-BAC (élèves de Terminale).
 * Distinctes des séries du lycée (orientation post-BEPC) : une recommandation porte l'une OU l'autre,
 * jamais les deux (contrainte en base `orientation_recommendations_one_choice`).
 */
import type { HigherEducationTrack } from "@prisma/client";

export const HIGHER_EDUCATION_TRACKS: ReadonlyArray<{ value: HigherEducationTrack; label: string }> = [
    { value: "UNIV_SCIENCES", label: "FAST : Sciences et Techniques" },
    { value: "UNIV_MEDECINE", label: "FSS : Sciences de la Santé" },
    { value: "UNIV_LETTRES", label: "FLLAC : Lettres, Langues, Arts et Communication" },
    { value: "UNIV_FLASH", label: "FASHS : Sciences Humaines et Sociales" },
    { value: "UNIV_DROIT", label: "FADESP : Droit et Science Politique" },
    { value: "UNIV_ECONOMIE", label: "FASEG : Sciences Économiques et de Gestion" },
    { value: "UNIV_AGRO", label: "FSA : Sciences Agronomiques" },
    { value: "EPAC", label: "EPAC : École Polytechnique d'Abomey-Calavi" },
    { value: "ENS", label: "ENS : École Normale Supérieure" },
    { value: "ENAM", label: "ENAM : Administration et Magistrature" },
    { value: "ENEAM", label: "ENEAM : Économie Appliquée et Management" },
];

export const HIGHER_EDUCATION_TRACK_VALUES = HIGHER_EDUCATION_TRACKS.map((t) => t.value) as [HigherEducationTrack, ...HigherEducationTrack[]];

export function higherEducationLabel(track: string | null | undefined): string | null {
    if (!track) return null;
    return HIGHER_EDUCATION_TRACKS.find((t) => t.value === track)?.label ?? track;
}

/** L'orientation post-BAC ne concerne que la Terminale (dernier niveau du lycée). */
export const POST_BAC_LEVEL_CODE = "TLE";
export function isPostBacLevel(levelCode: string | null | undefined): boolean {
    return (levelCode ?? "").trim().toUpperCase() === POST_BAC_LEVEL_CODE;
}
