/**
 * Modèle de bulletin de l'école : ce que l'application a lu sur le document
 * déposé (lecture) et ce qu'elle en a retenu (mise en page).
 *
 * Toutes les coordonnées sont en points PDF (1/72 pouce), origine en HAUT à
 * gauche de la page, y vers le bas. Un modèle image est ramené à une page de
 * même format : une seule convention pour la lecture, l'aperçu et l'écriture.
 */

export interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Mot ou morceau de texte lu sur la page, avec sa position. */
export interface ReadWord {
    text: string;
    box: Box;
    /** Confiance de la reconnaissance de caractères (0 à 1) ; 1 pour un texte PDF. */
    confidence: number;
}

/** Segment tracé (trait de tableau) : horizontal si y0 = y1, vertical si x0 = x1. */
export interface ReadLine {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

/** Rectangle plein de couleur (fond de case). Couleur 0 à 1. */
export interface ReadFill {
    box: Box;
    color: [number, number, number];
}

/** Ce que la lecture rend, quelle que soit la source (PDF ou image). */
export interface ReadPage {
    width: number;
    height: number;
    source: "PDF" | "IMAGE";
    words: ReadWord[];
    lines: ReadLine[];
    fills: ReadFill[];
    /** PDF : zone de chaque tracé peint (traits, courbes, formes), pour repérer un dessin dans une case. */
    marks?: Box[];
    /** PDF : images peintes sur la page (logo, photo, tampon…), avec leur clé dans le fichier. */
    images?: Array<{ key: string; box: Box }>;
}

export type ColumnKind = "subject" | "coef" | "mi" | "dev1" | "dev2" | "avg" | "ignored";

export type FieldKind =
    | "studentName"
    | "lastName"
    | "firstName"
    | "className"
    | "period"
    | "year"
    | "matricule"
    | "generalAverage"
    | "rank"
    | "classSize"
    | "annualAverage"
    | "signature";

export interface LayoutColumn {
    id: string;
    kind: ColumnKind;
    /** Intitulé lu sur le modèle (« Moy. interro. »). */
    label: string;
    x0: number;
    x1: number;
    /** Confiance de la lecture, 0 à 1 ; en dessous de 0,9 la case est « à confirmer ». */
    confidence: number;
    /** Confirmée par la personne sur l'aperçu. */
    confirmed: boolean;
    note?: string;
}

export interface LayoutRow {
    id: string;
    y0: number;
    y1: number;
    /** Matière imprimée sur le modèle (null = ligne vide). */
    printedLabel: string | null;
    /** Matière de l'école reconnue (ou choisie par la personne) ; null = ligne libre. */
    subjectId: string | null;
    /** Confiance du rapprochement matière (1 si la personne l'a choisi). */
    subjectConfidence: number;
}

export interface LayoutField {
    id: string;
    kind: FieldKind;
    label: string;
    box: Box;
    confidence: number;
    confirmed: boolean;
    note?: string;
}

/** Mise en page retenue pour un modèle. */
export interface TemplateLayout {
    version: 1;
    page: { width: number; height: number };
    source: "PDF" | "IMAGE";
    /** Couleur de fond des cases de valeurs (0 à 1) ; blanc si non précisée. */
    cellFill: [number, number, number];
    header: { y0: number; y1: number } | null;
    columns: LayoutColumn[];
    rows: LayoutRow[];
    fields: LayoutField[];
    /** Le document déposé contenait déjà des valeurs (bulletin rempli). */
    filled: boolean;
    /** Avertissements de lecture (colonne en double, plusieurs pages…). */
    warnings: string[];
    /** Zones supplémentaires à nettoyer (texte d'un modèle rempli dans le corps du tableau, hors colonnes reconnues). */
    extraClean?: Box[];
    /** Texte imprimé du modèle (en-tête, intitulés…) : aucune case ne peut le recouvrir. */
    keepOut?: Box[];
    /** Modèle rempli : zone de CHAQUE valeur d'origine de l'exemple ; elle doit rester couverte par une zone nettoyée. */
    sampleValueBoxes?: Array<{ text: string; box: Box }>;
    /**
     * Textes hors des cases de valeurs ET images du modèle (vierge ou rempli), à garder ou à effacer, validés
     * une fois par une personne. Seuls les intitulés reconnus et les matières exactes n'y figurent pas.
     */
    textReview?: { items: ReviewText[]; validated?: { at: string; by: string | null; hash: string } };
    /** Version des règles d'analyse (2 = « rien gardé sans accord », textes et images, 2026-12-08). Absente : à analyser de nouveau. */
    reviewVersion?: number;
}

export const REVIEW_VERSION = 2;

export interface ReviewText {
    id: string;
    /** « text » par défaut ; « image » : un objet image du PDF, retiré réellement du fichier s'il est effacé. */
    kind?: "text" | "image";
    /** Image : clé de l'objet dans le fichier du modèle (voir images.ts). */
    imageKey?: string;
    text: string;
    box: Box;
    suggested: "keep" | "erase";
    choice: "keep" | "erase";
    reason: string;
}

export const FIELD_LABELS: Record<FieldKind, string> = {
    studentName: "Nom et prénoms",
    lastName: "Nom",
    firstName: "Prénoms",
    className: "Classe",
    period: "Période",
    year: "Année scolaire",
    matricule: "Matricule",
    generalAverage: "Moyenne générale",
    rank: "Rang",
    classSize: "Effectif",
    annualAverage: "Moyenne annuelle",
    signature: "Signature, cachet et code de vérification",
};

export const COLUMN_KIND_LABELS: Record<ColumnKind, string> = {
    subject: "Matière",
    coef: "Coefficient",
    mi: "Moyenne des interrogations",
    dev1: "Devoir 1",
    dev2: "Devoir 2",
    avg: "Moyenne de la matière",
    ignored: "Colonne non utilisée (laissée vide)",
};

export function boxRight(b: Box): number {
    return b.x + b.w;
}
export function boxBottom(b: Box): number {
    return b.y + b.h;
}
export function boxCenter(b: Box): { x: number; y: number } {
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}
export function boxContains(outer: Box, px: number, py: number): boolean {
    return px >= outer.x && px <= outer.x + outer.w && py >= outer.y && py <= outer.y + outer.h;
}

/** Case d'une valeur de matière : croisement d'une colonne et d'une ligne, légèrement rentrée. */
export function cellBox(column: LayoutColumn, row: LayoutRow, inset = 0.8): Box {
    return {
        x: column.x0 + inset,
        y: row.y0 + inset,
        w: Math.max(1, column.x1 - column.x0 - 2 * inset),
        h: Math.max(1, row.y1 - row.y0 - 2 * inset),
    };
}
