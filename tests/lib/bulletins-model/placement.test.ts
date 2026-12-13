import { describe, expect, it } from "vitest";
import { readPdf } from "@/lib/bulletins/model/read-pdf";
import { detectLayout } from "@/lib/bulletins/model/detect";
import { layoutProblems } from "@/lib/bulletins/model/controls";
import { buildTemplatePdf } from "../../helpers/bulletin-fixtures";

async function layout() {
    const { bytes } = await buildTemplatePdf({});
    return detectLayout((await readPdf(bytes)).page, []).layout;
}

describe("cases posées ou déplacées à la main", () => {
    it("une mise en page lue par l'application ne pose aucun problème", async () => {
        expect(layoutProblems(await layout())).toEqual([]);
    });

    it("refus d'une case qui recouvre l'en-tête du modèle", async () => {
        const l = await layout();
        const moved = { ...l, fields: l.fields.map((f) => (f.kind === "className" ? { ...f, box: { x: 200, y: 20, w: 150, h: 14 } } : f)) };
        expect(layoutProblems(moved).join(" ")).toMatch(/recouvre du texte imprimé du modèle/);
    });

    it("refus d'une case dans le tableau, ou sur une autre case, ou hors de la page", async () => {
        const l = await layout();
        const inTable = { ...l, fields: l.fields.map((f) => (f.kind === "rank" ? { ...f, box: { x: 200, y: 300, w: 60, h: 14 } } : f)) };
        expect(layoutProblems(inTable).join(" ")).toMatch(/dans le tableau/);
        const year = l.fields.find((f) => f.kind === "year")!;
        const onOther = { ...l, fields: l.fields.map((f) => (f.kind === "period" ? { ...f, box: { ...year.box } } : f)) };
        expect(layoutProblems(onOther).join(" ")).toMatch(/se chevauchent/);
        const outside = { ...l, fields: l.fields.map((f) => (f.kind === "rank" ? { ...f, box: { x: 580, y: 700, w: 60, h: 14 } } : f)) };
        expect(layoutProblems(outside).join(" ")).toMatch(/sort de la page/);
    });

    it("refus de deux colonnes qui se chevauchent", async () => {
        const l = await layout();
        const cols = l.columns.map((c) => (c.kind === "dev1" ? { ...c, x0: c.x0 - 30 } : c));
        expect(layoutProblems({ ...l, columns: cols }).join(" ")).toMatch(/colonnes .* se chevauchent/);
    });
});
