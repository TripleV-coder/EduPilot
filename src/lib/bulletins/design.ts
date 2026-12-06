/**
 * Modèles de bulletin (officiel, compact, détaillé) et réglages par école.
 *
 * Fonctions pures : le bulletin affiché applique `resolveDesign(réglages)`,
 * qui garantit des valeurs sûres (couleurs valides, colonnes connues, colonne
 * « moyenne » toujours présente) quoi qu'ait enregistré l'école.
 */
import { z } from "zod";

export const TEMPLATES = ["OFFICIAL", "COMPACT", "DETAILED"] as const;
export type BulletinTemplate = (typeof TEMPLATES)[number];

/** Colonnes du tableau des matières, dans l'ordre d'affichage. */
export const COLUMN_IDS = ["coefficient", "interro", "average", "previous", "classAverage", "minMax", "appreciation"] as const;
export type BulletinColumn = (typeof COLUMN_IDS)[number];

export const COLUMN_LABELS: Record<BulletinColumn, string> = {
    coefficient: "Coefficient",
    interro: "Moyenne des interrogations",
    average: "Moyenne de l'élève",
    previous: "Moyenne de la période précédente",
    classAverage: "Moyenne de la classe",
    minMax: "Plus faible et plus forte moyenne de la classe",
    appreciation: "Appréciation du professeur",
};

export const TEMPLATE_LABELS: Record<BulletinTemplate, { name: string; description: string }> = {
    OFFICIAL: { name: "Officiel", description: "En-tête ministériel, tableau complet : le format habituel des bulletins béninois." },
    COMPACT: { name: "Compact", description: "Une page, colonnes essentielles : coefficient, moyenne et appréciation." },
    DETAILED: { name: "Détaillé", description: "Toutes les colonnes : évolution, moyennes de la classe, plus faible et plus forte moyenne." },
};

export const TEMPLATE_COLUMNS: Record<BulletinTemplate, BulletinColumn[]> = {
    OFFICIAL: ["coefficient", "interro", "average", "classAverage", "appreciation"],
    COMPACT: ["coefficient", "average", "appreciation"],
    DETAILED: ["coefficient", "interro", "average", "previous", "classAverage", "minMax", "appreciation"],
};

export const DEFAULT_PRIMARY_COLOR = "#1d4ed8";
export const DEFAULT_ACCENT_COLOR = "#0f766e";
export const DEFAULT_MINISTRY_HEADER = "RÉPUBLIQUE DU BÉNIN\nMinistère des Enseignements Secondaire, Technique et de la Formation Professionnelle";
/** Primaire : autre ministère (MEMP) — primaire et secondaire sont étanches (DECISIONS §4). */
export const PRIMARY_MINISTRY_HEADER = "RÉPUBLIQUE DU BÉNIN\nMinistère des Enseignements Maternel et Primaire";

/** Le primaire n'a qu'une note sur 20 par matière : pas de colonne « moyenne des interrogations ». */
function defaultColumns(template: BulletinTemplate, schoolLevel: string | null | undefined): BulletinColumn[] {
    const columns = [...TEMPLATE_COLUMNS[template]];
    return schoolLevel === "PRIMARY" ? columns.filter((c) => c !== "interro") : columns;
}

const COLOR = /^#[0-9a-fA-F]{6}$/;

export interface ReportCardSettingsRow {
    template: BulletinTemplate;
    showLogo?: boolean;
    primaryColor?: string | null;
    accentColor?: string | null;
    ministryHeader?: string | null;
    columns?: unknown;
    showAppreciations?: boolean;
    footerText?: string | null;
    showStamp?: boolean;
    signatureFile?: string | null;
    stampFile?: string | null;
}

export interface BulletinDesign {
    template: BulletinTemplate;
    showLogo: boolean;
    primaryColor: string;
    accentColor: string;
    /** null = pas d'en-tête ministériel (le modèle compact n'en imprime pas par défaut). */
    ministryHeader: string | null;
    columns: BulletinColumn[];
    showAppreciations: boolean;
    footerText: string | null;
    showStamp: boolean;
    hasSignatureImage: boolean;
    hasStampImage: boolean;
}

function cleanColumns(value: unknown): BulletinColumn[] | null {
    if (!Array.isArray(value)) return null;
    const wanted = new Set(value.filter((v): v is string => typeof v === "string"));
    const kept = COLUMN_IDS.filter((id) => wanted.has(id));
    return kept.length > 0 ? kept : null;
}

/** Réglages effectifs (valeurs sûres) à partir de la ligne enregistrée, ou du modèle officiel par défaut. */
export function resolveDesign(row: ReportCardSettingsRow | null | undefined, schoolLevel?: string | null): BulletinDesign {
    const template: BulletinTemplate = row && (TEMPLATES as readonly string[]).includes(row.template) ? row.template : "OFFICIAL";
    let columns = cleanColumns(row?.columns) ?? defaultColumns(template, schoolLevel);
    if (!columns.includes("average")) columns = COLUMN_IDS.filter((id) => id === "average" || columns.includes(id));
    const ministry = row?.ministryHeader?.trim();
    return {
        template,
        showLogo: row?.showLogo ?? true,
        primaryColor: row?.primaryColor && COLOR.test(row.primaryColor) ? row.primaryColor.toLowerCase() : DEFAULT_PRIMARY_COLOR,
        accentColor: row?.accentColor && COLOR.test(row.accentColor) ? row.accentColor.toLowerCase() : DEFAULT_ACCENT_COLOR,
        ministryHeader: ministry ? ministry : row ? null : template === "COMPACT" ? null : schoolLevel === "PRIMARY" ? PRIMARY_MINISTRY_HEADER : DEFAULT_MINISTRY_HEADER,
        columns,
        showAppreciations: row?.showAppreciations ?? true,
        footerText: row?.footerText?.trim() || null,
        showStamp: row?.showStamp ?? true,
        hasSignatureImage: Boolean(row?.signatureFile),
        hasStampImage: Boolean(row?.stampFile),
    };
}

const designSchema = z.object({
    template: z.enum(TEMPLATES),
    showLogo: z.boolean(),
    primaryColor: z.string().regex(COLOR, "Couleur attendue au format #RRGGBB").nullable(),
    accentColor: z.string().regex(COLOR, "Couleur attendue au format #RRGGBB").nullable(),
    ministryHeader: z.string().trim().max(400).nullable(),
    columns: z.array(z.enum(COLUMN_IDS)).max(COLUMN_IDS.length).nullable(),
    showAppreciations: z.boolean(),
    footerText: z.string().trim().max(500).nullable(),
    showStamp: z.boolean(),
});

export const designInputSchema = designSchema.partial().strict();
export type DesignInput = z.infer<typeof designInputSchema>;

export function validateDesignInput(input: unknown) {
    return designInputSchema.safeParse(input);
}
