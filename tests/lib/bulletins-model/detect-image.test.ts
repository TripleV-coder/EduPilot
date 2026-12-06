import { describe, expect, it } from "vitest";
import { renderPdfToPng } from "@/lib/bulletins/model/read-pdf";
import { readImage } from "@/lib/bulletins/model/read-image";
import { detectLayout } from "@/lib/bulletins/model/detect";
import type { SubjectCandidate } from "@/lib/bulletins/model/subjects";
import { buildTemplatePdf, sampleFilled, type FixtureOptions } from "../../helpers/bulletin-fixtures";

const SUBJECTS: SubjectCandidate[] = [
    { id: "s-math", name: "Mathématiques" },
    { id: "s-fr", name: "Français" },
    { id: "s-ang", name: "Anglais" },
];

async function detectFromRaster(options: FixtureOptions) {
    const { bytes, truth } = await buildTemplatePdf(options);
    const raster = await renderPdfToPng(bytes, 2.6);
    const read = await readImage(raster.png, { width: truth.page.width, height: truth.page.height });
    return { ...detectLayout(read.page, SUBJECTS), truth };
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

describe("lecture d'un bulletin image (reconnaissance de caractères locale)", () => {
    it("retrouve colonnes, lignes et cases d'un bulletin vierge photographié", async () => {
        const { layout, truth } = await detectFromRaster({ headers: "full", printedSubjects: ["Mathématiques", "Français", "Anglais"] });
        for (const kind of ["subject", "coef", "mi", "dev1", "dev2", "avg"] as const) {
            const column = layout.columns.find((c) => c.kind === kind);
            expect(column, `colonne ${kind}`).toBeDefined();
            expect(near(column!.x0, truth.columns[kind].x0, 3.5), `${kind}.x0 ${column!.x0} vs ${truth.columns[kind].x0}`).toBe(true);
            expect(near(column!.x1, truth.columns[kind].x1, 3.5), `${kind}.x1`).toBe(true);
        }
        expect(layout.rows.length).toBe(12);
        layout.rows.forEach((row, i) => expect(near(row.y0, truth.rows[i].y0, 3.5) && near(row.y1, truth.rows[i].y1, 3.5), `ligne ${i}`).toBe(true));
        expect(layout.rows.slice(0, 3).map((r) => r.subjectId)).toEqual(["s-math", "s-fr", "s-ang"]);
        for (const kind of ["studentName", "className", "year", "generalAverage", "rank", "annualAverage", "signature"] as const) {
            const field = layout.fields.find((f) => f.kind === kind);
            expect(field, `case ${kind}`).toBeDefined();
            const t = truth.fields[kind];
            expect(near(field!.box.y + field!.box.h / 2, t.y + t.h / 2, 8), `${kind}.y`).toBe(true);
        }
    }, 120_000);

    it("lit les valeurs d'un bulletin rempli (image)", async () => {
        const { layout, sample } = await detectFromRaster({ headers: "abbr", filled: sampleFilled() });
        expect(layout.filled).toBe(true);
        expect(sample.rows[0].cells.avg).toBe("13,25");
        expect(sample.fields.generalAverage).toBe("12,98");
    }, 120_000);
});
