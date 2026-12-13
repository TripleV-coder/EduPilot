import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { ingestUpload, sniffUpload } from "@/lib/bulletins/model/ingest";
import { checkCleanable, renderBulletin } from "@/lib/bulletins/model/render";
import { readPdf, renderPdfToPng } from "@/lib/bulletins/model/read-pdf";
import { readImage } from "@/lib/bulletins/model/read-image";
import { detectLayout } from "@/lib/bulletins/model/detect";
import { buildTemplatePdf, sampleFilled, PAGE, validated } from "../../helpers/bulletin-fixtures";
import { printable } from "../../helpers/bulletin-data";

const SUBJECTS = [
    { id: "s-math", name: "Mathématiques" },
    { id: "s-fr", name: "Français" },
    { id: "s-ang", name: "Anglais" },
];

const oldRows = [
    { label: "Mathématiques", coef: 4, mi: "8,75", dev1: "7,50", dev2: "9,25", avg: "8,50" },
    { label: "Français", coef: 4, mi: "6,00", dev1: "5,50", dev2: "7,00", avg: "6,17" },
    { label: "Anglais", coef: 2, mi: "17,00", dev1: "18,00", dev2: "16,50", avg: "17,17" },
];

describe("fichiers dont on ne peut pas effacer proprement les anciennes valeurs", () => {
    it("texte dans un objet de formulaire (Form XObject) : le modèle est REFUSÉ avec une explication", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: oldRows }), valuesInForm: true });
        // Le texte est bien lisible par la machine (c'est le piège)
        const read = await readPdf(bytes);
        expect(read.page.words.map((w) => w.text)).toContain("8,75");
        const layout = detectLayout(read.page, SUBJECTS).layout;
        const check = await checkCleanable(bytes, layout);
        expect(check.ok).toBe(false);
        if (!check.ok) expect(check.error).toMatch(/ne permet pas d'effacer proprement les anciennes valeurs/);
        const ingest = await ingestUpload(bytes, SUBJECTS);
        expect(ingest.ok).toBe(false);
        if (!ingest.ok) expect(ingest.error).toMatch(/bulletin vierge ou un PDF exporté depuis Word ou Excel/);
        // Même si le modèle était déjà enregistré, la génération refuse (relecture du PDF produit)
        const result = await renderBulletin({ kind: "PDF", bytes, layout }, printable());
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.refusals[0].code).toBe("NETTOYAGE");
    });

    it("le même bulletin sans formulaire est accepté", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: oldRows }) });
        const ingest = await ingestUpload(bytes, SUBJECTS);
        expect(ingest.ok).toBe(true);
    });

    it("scan en PDF avec couche de texte invisible : seule l'image est conservée", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: oldRows }) });
        const raster = await renderPdfToPng(bytes, 3);
        const scan = await PDFDocument.create();
        const page = scan.addPage([PAGE.width, PAGE.height]);
        page.drawImage(await scan.embedPng(raster.png), { x: 0, y: 0, width: PAGE.width, height: PAGE.height });
        page.drawText("COUCHE-OCR-INVISIBLE 8,75", { x: 100, y: 500, size: 10, opacity: 0 });
        const scanBytes = await scan.save();
        const read = await readPdf(scanBytes);
        expect(read.hasText).toBe(true);
        expect(read.isScan).toBe(true);
        const ingest = await ingestUpload(scanBytes, SUBJECTS);
        expect(ingest.ok).toBe(true);
        if (!ingest.ok) return;
        expect(ingest.kind).toBe("IMAGE");
        expect(sniffUpload(ingest.bytes)).toBe("PNG");
        expect(Buffer.from(ingest.bytes).includes(Buffer.from("COUCHE-OCR-INVISIBLE"))).toBe(false);
        expect(ingest.layout.columns.map((c) => c.kind)).toEqual(expect.arrayContaining(["coef", "mi", "dev1", "dev2", "avg"]));
    }, 180_000);
});

describe("modèle image : nettoyage par la couleur du fond", () => {
    it("les anciennes valeurs disparaissent de l'image, l'en-tête reste", async () => {
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ rows: oldRows }) });
        const raster = await renderPdfToPng(bytes, 2.6);
        const ingest = await ingestUpload(raster.png, SUBJECTS);
        expect(ingest.ok).toBe(true);
        if (!ingest.ok) return;
        expect(ingest.kind).toBe("IMAGE");
        const { layout } = ingest;
        // Cadre de l'image : la page est ramenée à la largeur A4
        const result = await renderBulletin({ kind: "IMAGE", bytes: ingest.bytes, layout: validated(layout) }, printable());
        expect(result.ok, JSON.stringify(!result.ok && result.refusals)).toBe(true);
        if (!result.ok) return;
        // Le PDF produit ne porte aucune couche de texte ancienne : on relit l'image qu'il affiche
        const produced = await renderPdfToPng(result.pdf, 2.6);
        const words = (await readImage(produced.png, { width: layout.page.width, height: layout.page.height })).page.words.map((w) => w.text);
        for (const old of ["KOUASSI", "8,75", "9,25", "6,17", "17,17", "18,00"]) expect(words, `« ${old} » encore visible`).not.toContain(old);
        expect(words).toContain("ADJOVI");
        expect(words).toContain("RÉPUBLIQUE");
    }, 240_000);
});
