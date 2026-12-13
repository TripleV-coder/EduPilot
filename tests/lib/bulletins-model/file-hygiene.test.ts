import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { ingestUpload } from "@/lib/bulletins/model/ingest";
import { everythingIn, renderBulletin } from "@/lib/bulletins/model/render";
import { readPdf } from "@/lib/bulletins/model/read-pdf";
import { detectLayout } from "@/lib/bulletins/model/detect";
import { buildTemplatePdf, sampleFilled, validated } from "../../helpers/bulletin-fixtures";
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
        const result = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: validated(template.layout) }, printable());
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
        const result = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: validated(template.layout) }, printable());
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
        const result = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: validated(template.layout) }, printable());
        expect(result.ok).toBe(true);
        if (result.ok) expect(await everythingIn(result.pdf)).not.toContain("texte-du-lien");
    });

    it("appréciation, absences, moyenne de classe, naissance, parent, téléphone, mention, rang… : présentés, pré-cochés « effacer », puis effacés", async () => {
        const extra = [
            { text: "Moyenne du trimestre : 14", x: 50, yTop: 610 },
            { text: "Effectif de la classe 41", x: 50, yTop: 630 },
            { text: "Né(e) le 12/03/2010 à Cotonou", x: 50, yTop: 650 },
            { text: "Parent : ADJOVI Paul Tel 97123456", x: 50, yTop: 670 },
            { text: "Mention : Bien", x: 50, yTop: 690 },
            { text: "Rang 3", x: 50, yTop: 710 },
            { text: "Absences : 3", x: 300, yTop: 610 },
            { text: "Appréciation du conseil : Bon travail, continuez", x: 300, yTop: 630 },
            { text: "Titulaire : KOUASSI", x: 300, yTop: 650 },
        ];
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: OLD_ROWS }), extraTexts: extra });
        const template = await ingestOk(bytes);
        const items = template.layout.textReview?.items ?? [];
        for (const needle of ["Moyenne du trimestre", "Effectif de la classe", "Né(e) le 12/03/2010", "Parent : ADJOVI", "Mention : Bien", "Rang 3", "Absences : 3", "Appréciation du conseil", "Titulaire : KOUASSI"]) {
            const item = items.find((i) => i.text.includes(needle));
            expect(item, needle).toBeDefined();
            expect(item!.choice, needle).toBe("erase");
            expect(item!.suggested).toBe("erase");
        }
        // Tant que la personne n'a pas validé l'étape : aucun bulletin
        const blocked = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: template.layout }, printable());
        expect(blocked.ok).toBe(false);
        if (!blocked.ok) expect(blocked.refusals.map((r) => r.message).join(" ")).toMatch(/pas encore été validés/);
        // Validée : plus rien de tout cela, nulle part dans le fichier produit
        const result = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: validated(template.layout) }, printable());
        expect(result.ok, JSON.stringify(!result.ok && result.refusals)).toBe(true);
        if (!result.ok) return;
        const words = (await readPdf(result.pdf)).page.words.map((w) => w.text);
        for (const leak of ["14", "12/03/2010", "Cotonou", "97123456", "Bien", "Paul", "ADJOVI,", "Absences", "KOUASSI", "Bon", "travail,"]) {
            if (leak === "ADJOVI,") continue;
            expect(words, `« ${leak} » sur le bulletin d'un autre élève`).not.toContain(leak);
        }
        const everything = await everythingIn(result.pdf);
        for (const leak of ["97123456", "Cotonou", "12/03/2010", "Bon travail"]) expect(everything.includes(leak), leak).toBe(false);
    });

    it("« garder » : un texte du modèle choisi pour rester reste imprimé", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: OLD_ROWS }), extraTexts: [{ text: "Visa de l'inspection", x: 50, yTop: 610 }] });
        const template = await ingestOk(bytes);
        const item = template.layout.textReview!.items.find((i) => i.text.includes("Visa"))!;
        expect(item.choice).toBe("keep");
        const result = await renderBulletin({ kind: "PDF", bytes: template.bytes, layout: validated(template.layout) }, printable());
        expect(result.ok).toBe(true);
        if (result.ok) expect((await readPdf(result.pdf)).page.words.map((w) => w.text)).toContain("Visa");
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
