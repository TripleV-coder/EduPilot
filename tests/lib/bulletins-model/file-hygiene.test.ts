import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { ingestUpload } from "@/lib/bulletins/model/ingest";
import { everythingIn, renderBulletin } from "@/lib/bulletins/model/render";
import { readPdf } from "@/lib/bulletins/model/read-pdf";
import { detectLayout } from "@/lib/bulletins/model/detect";
import { buildTemplatePdf, sampleFilled } from "../../helpers/bulletin-fixtures";
import { printable } from "../../helpers/bulletin-data";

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
const EXAMPLE_STUDENT = "KOUASSI Jean-Marc";
const OLD_VALUES = ["KOUASSI", "Jean-Marc", "8,75", "7,50", "9,25", "8,50", "6,17", "17,17", "18,00", "16,50", "BJ-2026-00042", "3ème A", "12,98"];

async function ingestOk(bytes: Uint8Array) {
    const result = await ingestUpload(bytes, SUBJECTS);
    if (!result.ok) throw new Error(result.error);
    return result;
}

describe("le fichier produit ne contient AUCUNE valeur de l'exemple (tous les objets, pas seulement la page)", () => {
    it("ni dans les flux (même orphelins), ni dans les objets, les métadonnées, les annotations", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: OLD_ROWS, student: EXAMPLE_STUDENT }), metadataLeak: `${EXAMPLE_STUDENT} 8,75 BJ-2026-00042`, headers: "full" });
        const template = await ingestOk(bytes);
        const result = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: template.layout }, printable());
        expect(result.ok, JSON.stringify(!result.ok && result.refusals)).toBe(true);
        if (!result.ok) return;

        // Relecture du fichier produit avec pdf-lib : TOUS les objets, flux décodés compris
        const everything = await everythingIn(result.pdf);
        for (const old of OLD_VALUES) expect(everything.includes(old), `« ${old} » présent dans le fichier produit`).toBe(false);
        expect(everything).not.toMatch(/KOUASSI/i);
        // Plus d'annotation, de métadonnées ni de catalogue d'origine
        const parsed = await PDFDocument.load(result.pdf, { updateMetadata: false });
        expect(parsed.getPageCount()).toBe(1);
        expect(parsed.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
        expect(parsed.getAuthor() ?? "").toBe("");
        expect(parsed.getProducer()).toBe("EduPilot");
        expect(parsed.catalog.lookup(PDFName.of("Metadata"))).toBeUndefined();
        // Un seul exemplaire de la page : pas de page orpheline derrière
        expect([...parsed.context.enumerateIndirectObjects()].filter(([, o]) => o.constructor.name === "PDFPageLeaf")).toHaveLength(1);
        // Et le PDF relu par pdf.js ne lit que les nouvelles valeurs
        const words = (await readPdf(result.pdf)).page.words.map((w) => w.text);
        expect(words).toContain("ADJOVI");
        for (const old of OLD_VALUES) expect(words).not.toContain(old);
    });

    it("un PDF à plusieurs pages : les pages 2 et suivantes ne laissent aucune trace", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: OLD_ROWS, student: EXAMPLE_STUDENT }) });
        const doc = await PDFDocument.load(bytes);
        const second = doc.addPage([595, 842]);
        second.drawText("DEUXIEME-PAGE-SECRETE 99,99");
        const template = await ingestOk(new Uint8Array(await doc.save()));
        const result = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: template.layout }, printable());
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(await everythingIn(result.pdf)).not.toContain("DEUXIEME-PAGE-SECRETE");
    });
});

describe("dépôt refusé : formulaires, annotations, textes hors des cases", () => {
    it.each(["widget", "freetext"] as const)("annotation « %s » : refus avec la marche à suivre", async (annotation) => {
        const { bytes } = await buildTemplatePdf({ annotation });
        const result = await ingestUpload(bytes, SUBJECTS);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error).toMatch(/formulaire ou des annotations.*à plat/);
    });

    it("un simple lien (annotation de type Link) est accepté, puis retiré du fichier produit", async () => {
        const { bytes } = await buildTemplatePdf({ metadataLeak: "texte-du-lien" });
        const template = await ingestOk(bytes);
        const result = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: template.layout }, printable());
        expect(result.ok).toBe(true);
        if (result.ok) expect(await everythingIn(result.pdf)).not.toContain("texte-du-lien");
    });

    it("appréciation, absences, moyenne de classe écrites hors des cases : refus avec la liste précise", async () => {
        const { bytes } = await buildTemplatePdf({
            filled: sampleFilled({ rows: OLD_ROWS }),
            extraTexts: [
                { text: "Absences : 3", x: 50, yTop: 610 },
                { text: "Appréciation du conseil : Bon travail, continuez", x: 50, yTop: 630 },
                { text: "Moyenne de la classe : 11,25", x: 50, yTop: 650 },
            ],
        });
        const result = await ingestUpload(bytes, SUBJECTS);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toMatch(/Absences : 3/);
        expect(result.error).toMatch(/Appréciation du conseil : Bon travail/);
        expect(result.error).toMatch(/11,25/);
    });

    it("le nom de l'élève d'exemple écrit ailleurs que dans sa case : refus", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: OLD_ROWS }), extraTexts: [{ text: "Titulaire : KOUASSI", x: 50, yTop: 600 }] });
        const result = await ingestUpload(bytes, SUBJECTS);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error).toMatch(/KOUASSI/);
    });

    it("un texte du modèle lié à une valeur par un même affichage serait emporté avec elle : refus", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: OLD_ROWS }), overflow: true });
        const read = await readPdf(bytes);
        expect(read.page.words.map((w) => w.text)).toContain("Visa");
        const result = await ingestUpload(bytes, SUBJECTS);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error).toMatch(/ne permet pas d'effacer proprement/);
    });

    it("un modèle vierge sans texte parasite n'est pas touché par ces contrôles", async () => {
        const { bytes } = await buildTemplatePdf({});
        const result = await ingestUpload(bytes, SUBJECTS);
        expect(result.ok).toBe(true);
        const layout = detectLayout((await readPdf(bytes)).page, SUBJECTS).layout;
        expect(layout.keepOut?.length ?? 0).toBeGreaterThan(10);
    });
});
