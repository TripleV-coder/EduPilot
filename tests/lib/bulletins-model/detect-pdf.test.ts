import { describe, expect, it } from "vitest";
import { readPdf } from "@/lib/bulletins/model/read-pdf";
import { detectLayout } from "@/lib/bulletins/model/detect";
import type { SubjectCandidate } from "@/lib/bulletins/model/subjects";
import { buildTemplatePdf, sampleFilled, type FixtureOptions, type HeaderVariant } from "../../helpers/bulletin-fixtures";

const SUBJECTS: SubjectCandidate[] = [
    { id: "s-math", name: "Mathématiques" },
    { id: "s-fr", name: "Français" },
    { id: "s-ang", name: "Anglais" },
    { id: "s-pct", name: "Physique-Chimie-Technologie" },
    { id: "s-svt", name: "Sciences de la Vie et de la Terre" },
    { id: "s-hg", name: "Histoire-Géographie" },
    { id: "s-eps", name: "Éducation Physique et Sportive" },
];

async function detect(options: FixtureOptions) {
    const { bytes, truth } = await buildTemplatePdf(options);
    const read = await readPdf(bytes);
    return { ...detectLayout(read.page, SUBJECTS), truth, read };
}

const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

describe("détection de la mise en page d'un bulletin PDF", () => {
    const variants: HeaderVariant[] = ["abbr", "full", "alt", "stacked", "typo"];

    it.each(variants)("reconnaît chaque colonne exactement (intitulés « %s »)", async (headers) => {
        const { layout, truth } = await detect({ headers });
        for (const kind of ["subject", "coef", "mi", "dev1", "dev2", "avg"] as const) {
            const column = layout.columns.find((c) => c.kind === kind);
            expect(column, `colonne ${kind}`).toBeDefined();
            expect(near(column!.x0, truth.columns[kind].x0), `${kind}.x0 ${column!.x0} vs ${truth.columns[kind].x0}`).toBe(true);
            expect(near(column!.x1, truth.columns[kind].x1), `${kind}.x1`).toBe(true);
        }
        expect(layout.columns.filter((c) => c.kind === "avg")).toHaveLength(1);
    });

    it("trouve les lignes du tableau, trait pour trait", async () => {
        const { layout, truth } = await detect({ rowCount: 12 });
        expect(layout.rows).toHaveLength(12);
        layout.rows.forEach((row, i) => {
            expect(near(row.y0, truth.rows[i].y0)).toBe(true);
            expect(near(row.y1, truth.rows[i].y1)).toBe(true);
        });
        expect(layout.header && near(layout.header.y1, truth.headerBottom)).toBe(true);
    });

    it("trouve les cases d'identité, de moyennes, de rang et la signature", async () => {
        const { layout, truth } = await detect({});
        for (const kind of ["studentName", "className", "period", "year", "matricule", "generalAverage", "rank", "classSize", "annualAverage", "signature"] as const) {
            const field = layout.fields.find((f) => f.kind === kind);
            expect(field, `case ${kind}`).toBeDefined();
            const t = truth.fields[kind];
            // La case détectée commence à l'endroit attendu et le recouvre
            expect(near(field!.box.x, t.x, 8), `${kind}.x ${field!.box.x} vs ${t.x}`).toBe(true);
            expect(near(field!.box.y + field!.box.h / 2, t.y + t.h / 2, 6), `${kind}.y`).toBe(true);
            expect(field!.box.w).toBeGreaterThan(20);
        }
    });

    it("sépare Nom et Prénoms quand le modèle a deux cases", async () => {
        const { layout } = await detect({ labels: "split" });
        expect(layout.fields.find((f) => f.kind === "lastName")).toBeDefined();
        expect(layout.fields.find((f) => f.kind === "firstName")).toBeDefined();
        expect(layout.fields.find((f) => f.kind === "studentName")).toBeUndefined();
    });

    it("lit les intitulés en majuscules", async () => {
        const { layout } = await detect({ labels: "upper" });
        expect(layout.fields.map((f) => f.kind)).toEqual(expect.arrayContaining(["studentName", "className", "year"]));
    });

    it("rapproche les matières imprimées (abréviations béninoises)", async () => {
        const { layout } = await detect({ printedSubjects: ["Maths", "Fr", "Angl", "PCT", "SVT", "HG", "EPS", "Matière inconnue"] });
        const ids = layout.rows.slice(0, 8).map((r) => r.subjectId);
        expect(ids).toEqual(["s-math", "s-fr", "s-ang", "s-pct", "s-svt", "s-hg", "s-eps", null]);
        expect(layout.rows[8].printedLabel).toBeNull();
    });

    it("laisse libres les lignes vides", async () => {
        const { layout } = await detect({ printedSubjects: null });
        expect(layout.rows.every((r) => r.printedLabel === null && r.subjectId === null)).toBe(true);
        expect(layout.filled).toBe(false);
    });

    it("signale une colonne Appréciation à laisser vide", async () => {
        const { layout } = await detect({ appreciationColumn: true });
        expect(layout.columns.find((c) => c.label.toLowerCase().startsWith("appr"))?.kind).toBe("ignored");
    });

    it("primaire : coefficient et moyenne seulement", async () => {
        const { layout } = await detect({ primary: true });
        expect(layout.columns.map((c) => c.kind)).toEqual(["subject", "coef", "avg"]);
    });

    it("détecte un bulletin déjà rempli et en relève les valeurs", async () => {
        const { layout, sample } = await detect({ filled: sampleFilled() });
        expect(layout.filled).toBe(true);
        expect(sample.fields.studentName).toBe("KOUASSI Jean-Marc");
        expect(sample.fields.className).toBe("3ème A");
        expect(sample.fields.generalAverage).toBe("12,98");
        expect(sample.fields.rank).toBe("5e");
        expect(sample.rows[0].printedLabel).toBe("Mathématiques");
        expect(sample.rows[0].cells).toMatchObject({ coef: "4", mi: "13,50", dev1: "12,00", dev2: "14,25", avg: "13,25" });
    });

    it("n'invente rien sur une page sans tableau", async () => {
        const { PDFDocument } = await import("pdf-lib");
        const doc = await PDFDocument.create();
        doc.addPage([595, 842]).drawText("Lettre à la famille");
        const read = await readPdf(await doc.save());
        const { layout } = detectLayout(read.page, SUBJECTS);
        expect(layout.columns).toEqual([]);
        expect(layout.warnings.join(" ")).toMatch(/tableau/);
    });
});
