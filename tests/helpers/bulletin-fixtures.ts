/**
 * Fabrique de bulletins béninois réalistes pour les tests (pdf-lib) :
 * en-tête « RÉPUBLIQUE DU BÉNIN », ministère, nom de l'école, logo (image),
 * tableau tracé, intitulés variés, matières imprimées ou lignes vides,
 * version vierge ou remplie. Renvoie aussi la « vérité » géométrique des cases
 * (coordonnées en haut à gauche) pour contrôler la détection.
 */
import { PDFDocument, PDFName, StandardFonts, rgb } from "pdf-lib";
import { PNG } from "pngjs";
import { layoutHash } from "@/lib/bulletins/model/controls";
import type { TemplateLayout } from "@/lib/bulletins/model/types";

export const PAGE = { width: 595.28, height: 841.89 };

export type HeaderVariant = "abbr" | "full" | "alt" | "stacked" | "typo";

const HEADERS: Record<HeaderVariant, { subject: string[]; coef: string[]; mi: string[]; dev1: string[]; dev2: string[]; avg: string[] }> = {
    abbr: { subject: ["Matières"], coef: ["Coef"], mi: ["MI"], dev1: ["Dev 1"], dev2: ["Dev 2"], avg: ["Moy."] },
    full: { subject: ["DISCIPLINES"], coef: ["COEFFICIENT"], mi: ["Moy. interro."], dev1: ["Devoir 1"], dev2: ["Devoir 2"], avg: ["Moyenne"] },
    alt: { subject: ["Matière"], coef: ["Coeff."], mi: ["M.I"], dev1: ["D1"], dev2: ["D2"], avg: ["Moy. mat."] },
    stacked: { subject: ["Matières"], coef: ["Coef"], mi: ["Moy.", "interro"], dev1: ["Dev.", "1"], dev2: ["Dev.", "2"], avg: ["Moyenne", "matière"] },
    typo: { subject: ["Matieres"], coef: ["Coéf"], mi: ["Moyenne", "Interrogations"], dev1: ["Devoire 1"], dev2: ["Devoir 2"], avg: ["Moyene"] },
};

export interface FilledRow {
    label: string;
    coef: number | string;
    mi?: string;
    dev1?: string;
    dev2?: string;
    avg: string;
}

export interface FilledData {
    student: string;
    className: string;
    year: string;
    period: string;
    matricule?: string;
    rows: FilledRow[];
    general: string;
    rank: string;
    size: string;
    annual?: string;
}

export interface FixtureOptions {
    headers?: HeaderVariant;
    /** Matières imprimées (null = lignes vides). */
    printedSubjects?: string[] | null;
    rowCount?: number;
    filled?: FilledData;
    /** Primaire : uniquement Coef et Moy. */
    primary?: boolean;
    /** Colonne « Appréciation » supplémentaire (à laisser vide). */
    appreciationColumn?: boolean;
    /** Intitulés des cases d'identité : variante. */
    labels?: "standard" | "upper" | "split";
    ministry?: boolean;
    /** Les valeurs (notes, identité) sont dessinées dans un objet de formulaire (Form XObject), pas dans le flux de la page. */
    valuesInForm?: boolean;
    /** Texte de l'élève d'exemple glissé dans les métadonnées (Info, XMP) et dans une annotation de lien. */
    metadataLeak?: string;
    /** Nom de l'école imprimé sur le bulletin (défaut : constante de test). */
    schoolName?: string;
    /** Annotation de saisie (champ de formulaire ou commentaire) : le PDF est refusé. */
    annotation?: "widget" | "freetext";
    /** Textes libres hors des cases (appréciation, absences…). */
    extraTexts?: Array<{ text: string; x: number; yTop: number }>;
    /** Un affichage de texte qui part d'une case de valeur et déborde jusqu'à un mot du modèle. */
    overflow?: boolean;
}

export interface Truth {
    page: { width: number; height: number };
    columns: Record<string, { x0: number; x1: number }>;
    rows: Array<{ y0: number; y1: number }>;
    headerBottom: number;
    fields: Record<string, { x: number; y: number; w: number; h: number }>;
    tableLeft: number;
    tableRight: number;
    headerTexts: string[];
    school: string;
}

export function logoPng(): Uint8Array {
    const png = new PNG({ width: 40, height: 40 });
    for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 40; x++) {
            const i = (y * 40 + x) * 4;
            const inside = (x - 20) ** 2 + (y - 20) ** 2 < 18 ** 2;
            png.data[i] = inside ? 0 : 255;
            png.data[i + 1] = inside ? 100 : 255;
            png.data[i + 2] = inside ? 60 : 255;
            png.data[i + 3] = 255;
        }
    }
    return new Uint8Array(PNG.sync.write(png));
}

export const SCHOOL_NAME = "COLLÈGE D'ENSEIGNEMENT GÉNÉRAL SAINT-MICHEL";
export const MINISTRY = "MINISTÈRE DES ENSEIGNEMENTS SECONDAIRE, TECHNIQUE ET DE LA FORMATION PROFESSIONNELLE";

export async function buildTemplatePdf(options: FixtureOptions = {}): Promise<{ bytes: Uint8Array; truth: Truth }> {
    const variant = options.headers ?? "abbr";
    const rowCount = options.rowCount ?? 12;
    const doc = await PDFDocument.create();
    const page = doc.addPage([PAGE.width, PAGE.height]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const H = PAGE.height;
    const black = rgb(0, 0, 0);

    const text = (str: string, x: number, yTop: number, size = 9, f = font) => page.drawText(str, { x, y: H - yTop - size * 0.85, size, font: f, color: black });
    const centered = (str: string, yTop: number, size: number, f = bold) => text(str, (PAGE.width - f.widthOfTextAtSize(str, size)) / 2, yTop, size, f);
    const hline = (x0: number, x1: number, yTop: number, thickness = 0.8) => page.drawLine({ start: { x: x0, y: H - yTop }, end: { x: x1, y: H - yTop }, thickness, color: black });
    const vline = (x: number, y0: number, y1: number, thickness = 0.8) => page.drawLine({ start: { x, y: H - y0 }, end: { x, y: H - y1 }, thickness, color: black });

    // En-tête : logo, République, ministère, école
    const logo = await doc.embedPng(logoPng());
    page.drawImage(logo, { x: 40, y: H - 30 - 50, width: 50, height: 50 });
    centered("RÉPUBLIQUE DU BÉNIN", 24, 12);
    // Deux lignes coupées entre deux mots (« … DE LA / FORMATION PROFESSIONNELLE »).
    const cut = MINISTRY.lastIndexOf(" ", 60);
    if (options.ministry !== false) centered(MINISTRY.slice(0, cut), 40, 8);
    if (options.ministry !== false) centered(MINISTRY.slice(cut + 1), 50, 8);
    const schoolName = options.schoolName ?? SCHOOL_NAME;
    centered(schoolName, 66, 11);
    centered("BULLETIN DE NOTES", 100, 14);

    const data = options.filled;
    // Valeurs dessinées dans un Form XObject : le texte n'est pas dans le flux de la page
    const valuesDoc = options.valuesInForm ? await PDFDocument.create() : null;
    const valuesPage = valuesDoc ? valuesDoc.addPage([PAGE.width, PAGE.height]) : null;
    const valuesFont = valuesDoc ? await valuesDoc.embedFont(StandardFonts.Helvetica) : null;
    const valueText = (str: string, x: number, yTop: number, size: number) => {
        if (!valuesPage || !valuesFont) return text(str, x, yTop, size);
        valuesPage.drawText(str, { x, y: H - yTop - size * 0.85, size, font: valuesFont, color: black });
    };
    const label = (s: string) => (options.labels === "upper" ? s.toUpperCase() : s);
    const fields: Truth["fields"] = {};
    const fieldLine = (labelText: string, kind: string, x: number, yTop: number, value: string | undefined, width: number) => {
        text(labelText, x, yTop, 10, bold);
        const labelW = bold.widthOfTextAtSize(labelText, 10);
        if (value) valueText(value, x + labelW + 4, yTop, 10);
        else text(".".repeat(Math.floor(width / 3.2)), x + labelW + 4, yTop, 10);
        fields[kind] = { x: x + labelW + 4, y: yTop - 1, w: width, h: 13 };
    };
    fieldLine(label("Année scolaire :"), "year", 50, 130, data?.year, 150);
    fieldLine(label("Trimestre :"), "period", 330, 130, data?.period, 150);
    if (options.labels === "split") {
        fieldLine(label("Nom :"), "lastName", 50, 152, data?.student.split(" ")[0], 150);
        fieldLine(label("Prénoms :"), "firstName", 330, 152, data?.student.split(" ").slice(1).join(" "), 150);
    } else {
        fieldLine(label("Nom et prénoms :"), "studentName", 50, 152, data?.student, 300);
    }
    fieldLine(label("Classe :"), "className", 50, 174, data?.className, 150);
    fieldLine(label("Matricule :"), "matricule", 330, 174, data?.matricule, 150);

    // Tableau
    const cols = options.primary
        ? [
              { kind: "subject", x0: 40, x1: 280 },
              { kind: "coef", x0: 280, x1: 340 },
              { kind: "avg", x0: 340, x1: 420 },
          ]
        : [
              { kind: "subject", x0: 40, x1: 190 },
              { kind: "coef", x0: 190, x1: 250 },
              { kind: "mi", x0: 250, x1: 310 },
              { kind: "dev1", x0: 310, x1: 362 },
              { kind: "dev2", x0: 362, x1: 414 },
              { kind: "avg", x0: 414, x1: 466 },
          ];
    if (options.appreciationColumn) cols.push({ kind: "appreciation", x0: cols[cols.length - 1].x1, x1: 555 });
    const tableLeft = cols[0].x0;
    const tableRight = cols[cols.length - 1].x1;
    const headerTop = 214;
    const headerBottom = headerTop + 30;
    const rowH = 20;
    const bodyBottom = headerBottom + rowCount * rowH;
    hline(tableLeft, tableRight, headerTop);
    hline(tableLeft, tableRight, headerBottom);
    for (let i = 1; i <= rowCount; i++) hline(tableLeft, tableRight, headerBottom + i * rowH);
    for (const c of [...cols.map((x) => x.x0), tableRight]) vline(c, headerTop, bodyBottom);

    const hv = HEADERS[variant];
    const columnsTruth: Truth["columns"] = {};
    const headerTexts: string[] = [];
    for (const c of cols) {
        columnsTruth[c.kind] = { x0: c.x0, x1: c.x1 };
        const lines = c.kind === "appreciation" ? ["Appréciation"] : (hv as Record<string, string[]>)[c.kind];
        headerTexts.push(lines.join(" "));
        lines.forEach((line, i) => {
            const w = bold.widthOfTextAtSize(line, 8);
            const y = lines.length === 1 ? headerTop + 11 : headerTop + 5 + i * 11;
            text(line, c.x0 + Math.max(2, (c.x1 - c.x0 - w) / 2), y, 8, bold);
        });
    }

    const rows: Truth["rows"] = [];
    for (let i = 0; i < rowCount; i++) {
        const y0 = headerBottom + i * rowH;
        rows.push({ y0, y1: y0 + rowH });
        const printed = options.printedSubjects?.[i];
        const filledRow = data?.rows[i];
        const subjectText = filledRow?.label ?? printed;
        if (subjectText) text(subjectText, 44, y0 + 6, 8);
        const put = (kind: string, value: string | number | undefined) => {
            const c = cols.find((x) => x.kind === kind);
            if (!c || value === undefined) return;
            const s = String(value);
            const w = font.widthOfTextAtSize(s, 9);
            valueText(s, c.x0 + (c.x1 - c.x0 - w) / 2, y0 + 5, 9);
        };
        if (filledRow) {
            put("coef", filledRow.coef);
            put("mi", filledRow.mi);
            put("dev1", filledRow.dev1);
            put("dev2", filledRow.dev2);
            put("avg", filledRow.avg);
        }
    }

    // Pied : moyennes, rang, effectif, moyenne annuelle
    const base = bodyBottom + 22;
    fieldLine(label("Moyenne générale :"), "generalAverage", 50, base, data?.general, 90);
    fieldLine(label("Rang :"), "rank", 300, base, data?.rank, 50);
    fieldLine(label("Effectif :"), "classSize", 410, base, data?.size, 50);
    fieldLine(label("Moyenne annuelle :"), "annualAverage", 50, base + 24, data?.annual, 90);

    // Signature
    text("Le Directeur", 400, 700, 10, bold);
    const sigLabelW = bold.widthOfTextAtSize("Le Directeur", 10);
    fields.signature = { x: 400 + sigLabelW / 2 - 75, y: 715, w: 150, h: 90 };

    for (const extra of options.extraTexts ?? []) text(extra.text, extra.x, extra.yTop, 9);
    if (options.overflow) text(`4${" ".repeat(110)}Visa`, cols[1].x0 + 20, headerBottom + 5 * rowH + 6, 9);
    if (options.metadataLeak) {
        doc.setAuthor(options.metadataLeak);
        doc.setTitle(options.metadataLeak);
        doc.setKeywords([options.metadataLeak]);
        const xmp = doc.context.stream(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:creator>${options.metadataLeak}</dc:creator></x:xmpmeta>`, { Type: "Metadata", Subtype: "XML" });
        doc.catalog.set(PDFName.of("Metadata"), doc.context.register(xmp));
        const link = doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [10, 10, 60, 30], Border: [0, 0, 0], Contents: options.metadataLeak });
        page.node.addAnnot(doc.context.register(link));
    }
    if (options.annotation) {
        const annot = doc.context.obj({ Type: "Annot", Subtype: options.annotation === "widget" ? "Widget" : "FreeText", Rect: [300, 300, 400, 320], Contents: "Saisie de l'élève d'exemple", ...(options.annotation === "widget" ? { FT: "Tx", T: "note", V: "13,50" } : {}) });
        page.node.addAnnot(doc.context.register(annot));
    }
    // Traits de décor hors tableau (pied de page)
    hline(40, PAGE.width - 40, 820, 0.5);
    text("Ce bulletin ne peut être délivré qu'en un seul exemplaire.", 40, 824, 7);

    if (valuesDoc) {
        const [embedded] = await doc.embedPdf(await valuesDoc.save());
        page.drawPage(embedded, { x: 0, y: 0 });
    }
    const bytes = await doc.save();
    return {
        bytes,
        truth: { page: PAGE, columns: columnsTruth, rows, headerBottom, fields, tableLeft, tableRight, headerTexts, school: schoolName },
    };
}

/** Exemple de bulletin rempli, cohérent avec les rangées du modèle. */
export function sampleFilled(overrides: Partial<FilledData> = {}): FilledData {
    return {
        student: "KOUASSI Jean-Marc",
        className: "3ème A",
        year: "2025-2026",
        period: "1er trimestre",
        matricule: "BJ-2026-00042",
        rows: [
            { label: "Mathématiques", coef: 4, mi: "13,50", dev1: "12,00", dev2: "14,25", avg: "13,25" },
            { label: "Français", coef: 4, mi: "11,00", dev1: "10,50", dev2: "12,00", avg: "11,17" },
            { label: "Anglais", coef: 2, mi: "15,00", dev1: "16,00", dev2: "14,00", avg: "15,00" },
        ],
        general: "12,98",
        rank: "5e",
        size: "42",
        annual: "13,10",
        ...overrides,
    };
}

/** La personne a validé l'étape « Textes du bulletin d'exemple » avec les choix proposés (pré-cochés). */
export function validated(layout: TemplateLayout): TemplateLayout {
    if (!layout.textReview || layout.textReview.items.length === 0) return layout;
    return { ...layout, textReview: { ...layout.textReview, validated: { at: "test", by: null, hash: layoutHash(layout) } } };
}
