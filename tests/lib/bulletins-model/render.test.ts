import { beforeAll, describe, expect, it } from "vitest";
import { readPdf } from "@/lib/bulletins/model/read-pdf";
import { detectLayout } from "@/lib/bulletins/model/detect";
import { renderBulletin, type TemplateSource } from "@/lib/bulletins/model/render";
import type { SubjectCandidate } from "@/lib/bulletins/model/subjects";
import type { TemplateLayout } from "@/lib/bulletins/model/types";
import { buildTemplatePdf, sampleFilled, SCHOOL_NAME, validated, type FixtureOptions, type Truth } from "../../helpers/bulletin-fixtures";
import { ANG, FR, MATH, printable } from "../../helpers/bulletin-data";

const SUBJECTS: SubjectCandidate[] = [
    { id: "s-math", name: "Mathématiques" },
    { id: "s-fr", name: "Français" },
    { id: "s-ang", name: "Anglais" },
];

async function template(options: FixtureOptions): Promise<{ source: TemplateSource; truth: Truth; layout: TemplateLayout; bytes: Uint8Array }> {
    const { bytes, truth } = await buildTemplatePdf(options);
    const { layout: detected } = detectLayout((await readPdf(bytes)).page, SUBJECTS);
    // Modèle rempli : la personne a validé l'étape « Textes du bulletin d'exemple »
    const layout = validated(detected);
    return { source: { kind: "PDF", bytes, layout }, truth, layout, bytes };
}

const center = (w: { box: { x: number; y: number; w: number; h: number } }) => ({ x: w.box.x + w.box.w / 2, y: w.box.y + w.box.h / 2 });

describe("écriture d'un bulletin sur le modèle de l'école", () => {
    let blank: Awaited<ReturnType<typeof template>>;
    beforeAll(async () => {
        blank = await template({ printedSubjects: null });
    });

    it("écrit chaque valeur dans le rectangle attendu (virgule française)", async () => {
        const result = await renderBulletin(blank.source, printable());
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const { page } = await readPdf(result.pdf);
        const at = (kind: string, row: number) => {
            const col = blank.truth.columns[kind];
            const r = blank.truth.rows[row];
            return page.words.filter((w) => center(w).x >= col.x0 && center(w).x <= col.x1 && center(w).y >= r.y0 && center(w).y <= r.y1).map((w) => w.text).join(" ");
        };
        expect(at("subject", 0)).toBe("Mathématiques");
        expect(at("coef", 0)).toBe("4");
        expect(at("mi", 0)).toBe("13,50");
        expect(at("dev1", 0)).toBe("12,00");
        expect(at("dev2", 0)).toBe("14,25");
        expect(at("avg", 0)).toBe("13,25");
        expect(at("subject", 1)).toBe("Français");
        expect(at("avg", 2)).toBe("15,00");
        expect(at("avg", 3)).toBe("");
        const inField = (kind: string) => {
            const f = blank.truth.fields[kind];
            return page.words.filter((w) => center(w).x >= f.x && center(w).x <= f.x + f.w && center(w).y >= f.y && center(w).y <= f.y + f.h).map((w) => w.text).join(" ");
        };
        expect(inField("studentName")).toBe("ADJOVI Marie-Claire");
        expect(inField("className")).toBe("5ème B");
        expect(inField("period")).toBe("2e trimestre");
        expect(inField("year")).toBe("2026-2027");
        expect(inField("generalAverage")).toBe("12,86");
        expect(inField("rank")).toBe("3e");
        expect(inField("classSize")).toBe("41");
    });

    it("conserve l'en-tête, le logo et les traits du modèle à l'identique", async () => {
        const result = await renderBulletin(blank.source, printable());
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const original = (await readPdf(blank.bytes)).page;
        const produced = (await readPdf(result.pdf)).page;
        const headerWords = (p: typeof original) => p.words.filter((w) => w.box.y < 110).map((w) => `${w.text}@${Math.round(w.box.x)},${Math.round(w.box.y)}`);
        expect(headerWords(produced)).toEqual(headerWords(original));
        expect(headerWords(produced).join(" ")).toContain("RÉPUBLIQUE");
        expect(produced.words.map((w) => w.text).join(" ")).toContain(SCHOOL_NAME.split(" ")[0]);
        expect(produced.lines.length).toBe(original.lines.length);
    });

    it("efface un bulletin déjà rempli avant d'écrire : plus aucune ancienne valeur", async () => {
        const oldRows = [
            { label: "Mathématiques", coef: 4, mi: "8,75", dev1: "7,50", dev2: "9,25", avg: "8,50" },
            { label: "Français", coef: 4, mi: "6,00", dev1: "5,50", dev2: "7,00", avg: "6,17" },
            { label: "Anglais", coef: 2, mi: "17,00", dev1: "18,00", dev2: "16,50", avg: "17,17" },
        ];
        const filled = await template({ filled: sampleFilled({ matricule: "BJ-2026-00042", rows: oldRows }), headers: "full" });
        expect(filled.layout.filled).toBe(true);
        const before = (await readPdf(filled.bytes)).page.words.map((w) => w.text);
        expect(before).toContain("KOUASSI");
        const result = await renderBulletin(filled.source, printable({ subjects: [MATH, FR, ANG] }));
        expect(result.ok, JSON.stringify(!result.ok && result.refusals)).toBe(true);
        if (!result.ok) return;
        const after = (await readPdf(result.pdf)).page.words.map((w) => w.text);
        for (const old of ["KOUASSI", "Jean-Marc", "8,75", "7,50", "9,25", "8,50", "6,17", "17,17", "18,00", "16,50", "12,98", "5e", "42", "13,10", "BJ-2026-00042", "2025-2026", "1er", "3ème"]) {
            expect(after, `ancienne valeur « ${old} » encore présente`).not.toContain(old);
        }
        expect(after).toContain("ADJOVI");
        // Le texte ancien n'est plus dans le fichier non plus (pas seulement masqué)
        const { PDFDocument, PDFRawStream, decodePDFRawStream } = await import("pdf-lib");
        const parsed = await PDFDocument.load(result.pdf);
        let streams = "";
        for (const [, object] of parsed.context.enumerateIndirectObjects()) {
            if (object instanceof PDFRawStream) streams += Buffer.from(decodePDFRawStream(object).decode()).toString("latin1");
        }
        for (const old of ["8,75", "9,25", "6,17", "17,17"]) expect(streams.includes(old), `« ${old} » encore dans le flux du PDF`).toBe(false);
    });

    it("réduit un texte long, ne déborde jamais", async () => {
        const result = await renderBulletin(blank.source, printable({ student: { firstName: "Jean-Baptiste-Emmanuel-Koffi", lastName: "Adjovi-Houngbedji", matricule: "x" } }));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const size = result.placements.find((p) => p.target === "Nom et prénoms")!.size;
        expect(size).toBeLessThan(11);
        for (const p of result.placements) expect(p.size).toBeGreaterThanOrEqual(6);
    });

    it("refuse un texte qui ne tient pas, même réduit", async () => {
        const result = await renderBulletin(blank.source, printable({ student: { firstName: "X".repeat(120), lastName: "Y".repeat(60), matricule: "x" } }));
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.refusals[0].code).toBe("TEXTE_TROP_LONG");
        expect(result.refusals[0].message).toMatch(/Nom et prénoms/);
    });

    it("refuse si une note manque, en nommant l'élève et la matière", async () => {
        const result = await renderBulletin(blank.source, printable({ subjects: [MATH, { ...FR, dev2: null }, ANG] }));
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.refusals.map((r) => r.message)).toContain("Note manquante : Adjovi Marie-Claire, Français, devoir 2.");
    });

    it("refuse si une matière de la classe n'a pas de ligne sur le modèle", async () => {
        const many = Array.from({ length: 14 }, (_, i) => ({ ...MATH, subjectId: `m${i}`, name: `Matière ${i}` }));
        const result = await renderBulletin(blank.source, printable({ subjects: many }));
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.refusals.some((r) => r.code === "MATIERE_ABSENTE" && r.message.includes("Matière 12"))).toBe(true);
    });

    it("matières imprimées : chaque valeur va sur la ligne de sa matière, quel que soit l'ordre", async () => {
        const printed = await template({ printedSubjects: ["Français", "Maths", "Angl"], headers: "alt" });
        const result = await renderBulletin(printed.source, printable({ subjects: [MATH, FR, ANG] }));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const { page } = await readPdf(result.pdf);
        const avgOf = (row: number) => {
            const col = printed.truth.columns.avg;
            const r = printed.truth.rows[row];
            return page.words.filter((w) => center(w).x >= col.x0 && center(w).x <= col.x1 && center(w).y >= r.y0 && center(w).y <= r.y1).map((w) => w.text).join("");
        };
        expect(avgOf(0)).toBe("11,17");
        expect(avgOf(1)).toBe("13,25");
        expect(avgOf(2)).toBe("15,00");
    });

    it("refuse si une matière imprimée du modèle n'est pas reconnue et qu'il n'y a pas de ligne libre", async () => {
        const printed = await template({ printedSubjects: ["Français", "Maths", "Angl", "Zzzz", "Yyyy", "Xxxx", "Wwww", "Vvvv", "Uuuu", "Tttt", "Ssss", "Rrrr"] });
        const result = await renderBulletin(printed.source, printable({ subjects: [MATH, FR, ANG, { ...MATH, subjectId: "s-x", name: "Dessin" }] }));
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.refusals[0].code).toBe("MATIERE_ABSENTE");
    });

    it("primaire : coefficient et moyenne seulement", async () => {
        const primary = await template({ primary: true, printedSubjects: null });
        const result = await renderBulletin(primary.source, printable({ cycle: "PRIMARY", subjects: [{ ...MATH, mi: null, dev1: null, dev2: null, devoirCount: 0 }] }, "PRIMARY"));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const words = (await readPdf(result.pdf)).page.words.map((w) => w.text);
        expect(words).toContain("13,25");
        expect(words).not.toContain("13,50");
    });

    it("refuse si le modèle n'a pas la colonne nécessaire (collège sur un modèle de primaire)", async () => {
        const primary = await template({ primary: true });
        const result = await renderBulletin(primary.source, printable());
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.refusals.map((r) => r.message).join(" ")).toMatch(/Devoir 1/);
    });

    it("n'imprime jamais les absences, appréciations ni moyennes de classe", async () => {
        const result = await renderBulletin(blank.source, printable());
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const text = (await readPdf(result.pdf)).page.words.map((w) => w.text.toLowerCase()).join(" ");
        expect(text).not.toMatch(/absence|retard|incident|appréciation|décision/);
    });

    it("dernier bulletin de l'année : moyenne annuelle ; refus si elle est provisoire", async () => {
        const ok = await renderBulletin(blank.source, printable({ annual: { average: 13.1, isProvisional: false } }));
        expect(ok.ok).toBe(true);
        if (ok.ok) expect((await readPdf(ok.pdf)).page.words.map((w) => w.text)).toContain("13,10");
        const provisional = await renderBulletin(blank.source, printable({ annual: { average: 13.1, isProvisional: true } }));
        expect(provisional.ok).toBe(false);
    });
});
