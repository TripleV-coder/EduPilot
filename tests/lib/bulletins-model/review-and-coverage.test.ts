import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName } from "pdf-lib";
import { ingestUpload } from "@/lib/bulletins/model/ingest";
import { containsToken, renderBulletin, textStringsOf, tokenVariants } from "@/lib/bulletins/model/render";
import { layoutProblems, REANALYSE_MESSAGE } from "@/lib/bulletins/model/controls";
import { evaluateTemplate } from "@/lib/bulletins/model/status";
import { buildTemplatePdf, sampleFilled, validated } from "../../helpers/bulletin-fixtures";
import { printable } from "../../helpers/bulletin-data";
import type { TemplateLayout } from "@/lib/bulletins/model/types";

const SUBJECTS = [
    { id: "s-math", name: "Mathématiques" },
    { id: "s-fr", name: "Français" },
    { id: "s-ang", name: "Anglais" },
];
const OLD_ROWS = [
    { label: "Mathématiques", coef: 4, mi: "8,75", dev1: "7,50", dev2: "9,25", avg: "8,50" },
    { label: "Français", coef: 4, mi: "6,00", dev1: "5,50", dev2: "7,00", avg: "6,17" },
    { label: "Anglais", coef: 2, mi: "17,00", dev1: "18,00", dev2: "16,50", avg: "17,17" },
];

async function filledLayout(): Promise<{ bytes: Uint8Array; layout: TemplateLayout }> {
    const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: OLD_ROWS, student: "KOUASSI Jean-Marc" }) });
    const r = await ingestUpload(bytes, SUBJECTS);
    if (!r.ok) throw new Error(r.error);
    return { bytes: r.bytes, layout: r.layout };
}

describe("déplacer une case ne laisse jamais une ancienne valeur hors d'une zone nettoyée (fuite « KOUASSI Jean-Marc »)", () => {
    it("le modèle rempli garde la zone de CHAQUE valeur d'origine", async () => {
        const { layout } = await filledLayout();
        const texts = (layout.sampleValueBoxes ?? []).map((v) => v.text);
        expect(texts).toEqual(expect.arrayContaining(["KOUASSI", "Jean-Marc", "8,75", "17,17", "12,98"]));
    });

    it("case « nom » déplacée ailleurs : refus par les contrôles de la mise en page ET au rendu", async () => {
        const { bytes, layout } = await filledLayout();
        const name = layout.fields.find((f) => f.kind === "studentName")!;
        const moved: TemplateLayout = { ...layout, fields: layout.fields.map((f) => (f.id === name.id ? { ...f, box: { x: 137, y: 188, w: 200, h: 12 } } : f)) };
        expect(layoutProblems(moved).join(" ")).toMatch(/ancienne valeur du bulletin d'exemple.*KOUASSI/);
        const result = await renderBulletin({ kind: "PDF", bytes, layout: validated(moved) }, printable());
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.refusals.map((r) => r.message).join(" ")).toMatch(/ancienne valeur du bulletin d'exemple/);
    });

    it("une colonne dont le rôle devient « matière » laisse ses anciennes notes à découvert : refus", async () => {
        const { layout } = await filledLayout();
        const cols = layout.columns.map((c) => (c.kind === "dev2" ? { ...c, kind: "subject" as const } : c));
        expect(layoutProblems({ ...layout, columns: cols }).join(" ")).toMatch(/ancienne valeur/);
    });

    it("modèle analysé avant le durcissement (sans zones d'exemple ni texte imprimé) : jamais contrôlé en silence", async () => {
        const { bytes, layout } = await filledLayout();
        const legacy: TemplateLayout = { ...layout };
        delete legacy.sampleValueBoxes;
        delete legacy.keepOut;
        expect(layoutProblems(legacy)).toEqual([REANALYSE_MESSAGE]);
        const result = await renderBulletin({ kind: "PDF", bytes, layout: validated(legacy) }, printable());
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.refusals.map((r) => r.message).join(" ")).toContain("analysé avant");
        const evaluation = evaluateTemplate({ layout: legacy, scope: { cycles: ["SECONDARY_COLLEGE"], classLevelIds: [], series: [], allowBothSecondary: false }, proof: null }, [
            { id: "l", code: "6EME", name: "6e", cycle: "SECONDARY_COLLEGE" },
        ]);
        expect(evaluation.status === "DRAFT" && evaluation.reasons.join(" ")).toContain("analysé avant");
    });

    it("une colonne de valeurs ne peut pas recouvrir le texte imprimé des matières", async () => {
        const { bytes } = await buildTemplatePdf({ printedSubjects: ["Mathématiques", "Français", "Anglais"] });
        const r = await ingestUpload(bytes, SUBJECTS);
        if (!r.ok) throw new Error(r.error);
        const cols = r.layout.columns.map((c) => (c.kind === "coef" ? { ...c, x0: c.x0 - 120 } : c));
        expect(layoutProblems({ ...r.layout, columns: cols }).join(" ")).toMatch(/recouvre du texte imprimé/);
    });
});

describe("bombe de décompression", () => {
    it("un flux de page qui se décompresse en plusieurs centaines de Mo est refusé tout de suite", async () => {
        const { bytes } = await buildTemplatePdf({});
        const doc = await PDFDocument.load(bytes);
        const bomb = deflateSync(Buffer.alloc(200 * 1024 * 1024, 0x20));
        expect(bomb.length).toBeLessThan(2 * 1024 * 1024);
        const stream = doc.context.stream(bomb, { Filter: "FlateDecode" });
        doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(stream));
        const started = Date.now();
        const result = await ingestUpload(new Uint8Array(await doc.save()), SUBJECTS);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error).toMatch(/taille démesurée/);
        expect(Date.now() - started).toBeLessThan(10_000);
    });
});

describe("recherche des anciennes valeurs dans le fichier produit", () => {
    it("variantes d'une même note : 14,50 / 14.50 / 14,5 / 14.5, jamais l'entier seul", () => {
        expect(tokenVariants("14,50").sort()).toEqual(["14,5", "14,50", "14.5", "14.50"].sort());
        expect(tokenVariants("14,00")).not.toContain("14");
        expect(tokenVariants("Cotonou")).toEqual(["Cotonou"]);
    });

    it("chaînes littérales, hexadécimales Latin-1 et UTF-16 ; pas les mots-clés du format", () => {
        const hexLatin = `<${Buffer.from("KOUASSI", "latin1").toString("hex")}>`;
        const hexUtf16 = `<${Buffer.from("Cotonou", "utf16le").swap16().toString("hex")}>`;
        const strings = textStringsOf(`/Parent 3 0 R (Bon travail) Tj ${hexLatin} Tj ${hexUtf16} Tj 14 0 Td`);
        expect(strings).toContain("Bon travail");
        expect(strings).toContain("KOUASSI");
        expect(strings).toContain("Cotonou");
        expect(strings.includes("Parent")).toBe(false);
        expect(containsToken(strings, "14")).toBe(false);
    });

    it("un nombre n'est cherché que s'il n'est pas collé à d'autres chiffres", () => {
        expect(containsToken("note (14,5) fin", "14,5")).toBe(true);
        expect(containsToken("note 114,5", "14,5")).toBe(false);
        expect(containsToken("(14,50)", "14,5")).toBe(false);
    });
});
