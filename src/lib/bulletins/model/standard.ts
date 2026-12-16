/**
 * Bulletin standard simple, pour une école qui n'a pas (encore) déposé son modèle
 * (DECISIONS §9quinquies) : exactement le même contenu qu'un bulletin sur modèle,
 * rien de plus. Le modèle (fond + mise en page) est fabriqué ici, puis passe par la même
 * écriture que les modèles déposés.
 */
import { PDFDocument, rgb } from "pdf-lib";
import { embedFont, type TemplateSource } from "./render";
import type { PrintableBulletin } from "./printable";
import type { Cycle } from "./scope";
import { REVIEW_VERSION, type LayoutColumn, type LayoutField, type LayoutRow, type TemplateLayout } from "./types";

const W = 595.28;
const H = 841.89;

export const MINISTRY_BY_CYCLE: Record<Cycle, string> = {
    PRIMARY: "Ministère des Enseignements Maternel et Primaire",
    SECONDARY_COLLEGE: "Ministère des Enseignements Secondaire, Technique et de la Formation Professionnelle",
    SECONDARY_LYCEE: "Ministère des Enseignements Secondaire, Technique et de la Formation Professionnelle",
};

export interface StandardSchool {
    name: string;
    address?: string | null;
}

export async function buildStandardTemplate(school: StandardSchool, data: PrintableBulletin): Promise<TemplateSource> {
    const secondary = data.cycle !== "PRIMARY";
    const doc = await PDFDocument.create();
    const page = doc.addPage([W, H]);
    const font = await embedFont(doc);
    const black = rgb(0, 0, 0);
    const draw = (text: string, x: number, yTop: number, size: number) => page.drawText(text, { x, y: H - yTop - size * 0.85, size, font, color: black });
    const centered = (text: string, yTop: number, size: number) => draw(text, (W - font.widthOfTextAtSize(text, size)) / 2, yTop, size);
    const hline = (x0: number, x1: number, y: number) => page.drawLine({ start: { x: x0, y: H - y }, end: { x: x1, y: H - y }, thickness: 0.8, color: black });
    const vline = (x: number, y0: number, y1: number) => page.drawLine({ start: { x, y: H - y0 }, end: { x, y: H - y1 }, thickness: 0.8, color: black });

    centered("RÉPUBLIQUE DU BÉNIN", 28, 12);
    centered(MINISTRY_BY_CYCLE[data.cycle], 46, 8.5);
    centered(school.name.toUpperCase(), 64, 13);
    if (school.address) centered(school.address, 82, 8.5);
    centered("BULLETIN DE NOTES", 104, 14);

    let idCounter = 0;
    const fields: LayoutField[] = [];
    const fieldLine = (label: string, kind: LayoutField["kind"], x: number, yTop: number, width: number) => {
        draw(label, x, yTop, 10);
        const labelWidth = font.widthOfTextAtSize(label, 10);
        fields.push({ id: `f${++idCounter}`, kind, label, box: { x: x + labelWidth + 4, y: yTop - 1.5, w: width, h: 14 }, confidence: 1, confirmed: true });
    };
    fieldLine("Année scolaire :", "year", 50, 134, 140);
    fieldLine("Période :", "period", 320, 134, 180);
    fieldLine("Nom et prénoms :", "studentName", 50, 156, 400);
    fieldLine("Classe :", "className", 50, 178, 130);
    fieldLine("Matricule :", "matricule", 320, 178, 170);

    // Tableau : une ligne par matière de la classe
    const count = Math.max(1, data.subjects.length);
    const rowH = Math.min(20, 400 / count);
    const headerTop = 206;
    const headerBottom = headerTop + 28;
    const bottom = headerBottom + count * rowH;
    const spec: Array<{ kind: LayoutColumn["kind"]; label: string; w: number }> = secondary
        ? [
              { kind: "subject", label: "Matières", w: 175 },
              { kind: "coef", label: "Coef", w: 50 },
              { kind: "mi", label: "Moy. interro.", w: 72 },
              { kind: "dev1", label: "Devoir 1", w: 72 },
              { kind: "dev2", label: "Devoir 2", w: 72 },
              { kind: "avg", label: "Moyenne", w: 74 },
          ]
        : [
              { kind: "subject", label: "Matières", w: 285 },
              { kind: "coef", label: "Coef", w: 110 },
              { kind: "avg", label: "Moyenne", w: 120 },
          ];
    const columns: LayoutColumn[] = [];
    let x = 40;
    for (const s of spec) {
        columns.push({ id: `c${columns.length + 1}`, kind: s.kind, label: s.label, x0: x, x1: x + s.w, confidence: 1, confirmed: true });
        x += s.w;
    }
    const left = 40;
    const right = x;
    hline(left, right, headerTop);
    hline(left, right, headerBottom);
    for (let i = 1; i <= count; i++) hline(left, right, headerBottom + i * rowH);
    for (const c of columns) vline(c.x0, headerTop, bottom);
    vline(right, headerTop, bottom);
    for (const c of columns) {
        const width = font.widthOfTextAtSize(c.label, 9);
        draw(c.label, c.x0 + (c.x1 - c.x0 - width) / 2, headerTop + 9, 9);
    }
    const rows: LayoutRow[] = data.subjects.map((s, i) => {
        const y0 = headerBottom + i * rowH;
        const size = Math.min(9, rowH - 5);
        draw(s.name, left + 4, y0 + (rowH - size) / 2, size);
        return { id: `r${i + 1}`, y0, y1: y0 + rowH, printedLabel: s.name, subjectId: s.subjectId, subjectConfidence: 1 };
    });

    // Bas du bulletin
    const base = bottom + 20;
    fieldLine("Moyenne générale :", "generalAverage", 50, base, 70);
    fieldLine("Rang :", "rank", 270, base, 50);
    fieldLine("Effectif :", "classSize", 390, base, 50);
    if (data.annual) fieldLine("Moyenne annuelle :", "annualAverage", 50, base + 24, 70);

    const signatureTop = Math.max(base + 60, 690);
    const label = "Le Chef d'établissement";
    draw(label, 555 - font.widthOfTextAtSize(label, 10), signatureTop, 10);
    const zoneWidth = 150;
    fields.push({ id: `f${++idCounter}`, kind: "signature", label, box: { x: 555 - zoneWidth, y: signatureTop + 16, w: zoneWidth, h: Math.min(90, H - 24 - (signatureTop + 16)) }, confidence: 1, confirmed: true });

    const layout: TemplateLayout = {
        version: 1,
        page: { width: W, height: H },
        source: "PDF",
        cellFill: [1, 1, 1],
        header: { y0: headerTop, y1: headerBottom },
        columns,
        rows,
        fields,
        filled: false,
        // Bulletin produit par l'application : aucun texte ni image d'origine inconnue, rien à présenter
        reviewVersion: REVIEW_VERSION,
        warnings: [],
    };
    return { kind: "PDF", bytes: await doc.save(), layout };
}
