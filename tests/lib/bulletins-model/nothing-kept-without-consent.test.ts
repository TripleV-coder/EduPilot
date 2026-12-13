/**
 * « Rien gardé sans accord » (DECISIONS §9quinquies, 2026-12-08) : pour tout modèle, vierge ou rempli, les textes
 * non reconnus et TOUTES les images sont présentés à l'école ; une image effacée disparaît réellement du fichier
 * produit ; un dessin dans une case de notes fait refuser le modèle ; un fichier piégé est refusé proprement.
 */
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFOperator, PDFOperatorNames, PDFStream, rgb } from "pdf-lib";
import { PNG } from "pngjs";
import { ingestUpload } from "@/lib/bulletins/model/ingest";
import { ImageScanError, findPageImages } from "@/lib/bulletins/model/images";
import { renderBulletin } from "@/lib/bulletins/model/render";
import { evaluateTemplate } from "@/lib/bulletins/model/status";
import type { TemplateLayout } from "@/lib/bulletins/model/types";
import { buildTemplatePdf, sampleFilled, validated, type FixtureOptions } from "../../helpers/bulletin-fixtures";
import { ANG, FR, MATH, printable } from "../../helpers/bulletin-data";

const SUBJECTS = [
    { id: "s-math", name: "Mathématiques" },
    { id: "s-fr", name: "Français" },
    { id: "s-ang", name: "Anglais" },
];

/** Photo d'identité de test : 37 × 47 pixels (dimensions uniques, retrouvables dans le fichier). */
function photoPng(): Uint8Array {
    const png = new PNG({ width: 37, height: 47 });
    for (let i = 0; i < png.data.length; i += 4) {
        png.data[i] = 120;
        png.data[i + 1] = 80;
        png.data[i + 2] = 60;
        png.data[i + 3] = 255;
    }
    return new Uint8Array(PNG.sync.write(png));
}

/** Modèle de test + photo d'identité à droite des cases de l'élève (portrait, 45 × 55 points). */
async function withPhoto(options: FixtureOptions): Promise<Uint8Array> {
    const { bytes } = await buildTemplatePdf(options);
    const doc = await PDFDocument.load(bytes);
    const page = doc.getPage(0);
    const photo = await doc.embedPng(photoPng());
    page.drawImage(photo, { x: 490, y: page.getHeight() - 140 - 55, width: 45, height: 55 });
    return doc.save();
}

/** Dimensions (en pixels) de chaque objet image du fichier, peint ou non. */
async function imageObjectsIn(pdf: Uint8Array): Promise<string[]> {
    const doc = await PDFDocument.load(pdf);
    const out: string[] = [];
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
        if (!(object instanceof PDFStream)) continue;
        const subtype = object.dict.lookup(PDFName.of("Subtype"));
        if (subtype instanceof PDFName && subtype.decodeText() === "Image") out.push(`${object.dict.lookup(PDFName.of("Width"))}x${object.dict.lookup(PDFName.of("Height"))}`);
    }
    return out;
}

async function ingest(bytes: Uint8Array): Promise<TemplateLayout> {
    const r = await ingestUpload(bytes, SUBJECTS);
    if (!r.ok) throw new Error(r.error);
    return r.layout;
}

const images = (l: TemplateLayout) => (l.textReview?.items ?? []).filter((i) => i.kind === "image");
const texts = (l: TemplateLayout) => (l.textReview?.items ?? []).filter((i) => i.kind !== "image");

describe("modèle VIERGE avec logo et photo : tout est présenté", () => {
    it("le logo est présenté « garder », la photo d'identité « effacer », l'en-tête « garder »", async () => {
        const layout = await ingest(await withPhoto({ printedSubjects: ["Mathématiques", "Français", "Anglais"] }));
        expect(layout.filled).toBe(false);
        const imgs = images(layout);
        expect(imgs).toHaveLength(2);
        const logo = imgs.find((i) => i.box.y < 100)!;
        const photo = imgs.find((i) => i.box.x > 480)!;
        expect(logo.suggested).toBe("keep");
        expect(photo.suggested).toBe("erase");
        expect(photo.reason).toMatch(/photo d'identité/);
        expect(photo.imageKey).toBeTruthy();
        // Texte de l'en-tête : présenté (plus jamais gardé d'office), pré-coché « garder »
        const header = texts(layout).find((t) => /RÉPUBLIQUE/.test(t.text));
        expect(header?.suggested).toBe("keep");
        // Noms de matières exacts et intitulés : jamais présentés
        expect(texts(layout).some((t) => /Mathématiques|Moyenne générale/.test(t.text))).toBe(false);
    });

    it("tant que l'étape n'est pas validée, le modèle reste en brouillon et rien n'est produit", async () => {
        const bytes = await withPhoto({});
        const layout = await ingest(bytes);
        const e = evaluateTemplate({ layout, scope: { cycles: ["SECONDARY_COLLEGE"], classLevelIds: [], series: [], allowBothSecondary: false }, proof: null }, [
            { id: "l", code: "6EME", name: "6e", cycle: "SECONDARY_COLLEGE" },
        ]);
        expect(e.status === "DRAFT" && e.reasons.join(" ")).toMatch(/Textes et images du modèle/);
        const result = await renderBulletin({ kind: "PDF", bytes, layout }, printable());
        expect(result.ok).toBe(false);
    });
});

describe("modèle REMPLI avec photo", () => {
    it("la photo de l'élève d'exemple est pré-cochée « effacer »", async () => {
        const layout = await ingest(await withPhoto({ filled: sampleFilled({ rows: [{ label: "Mathématiques", coef: 4, mi: "8,75", dev1: "7,50", dev2: "9,25", avg: "8,50" }] }) }));
        expect(layout.filled).toBe(true);
        const photo = images(layout).find((i) => i.box.x > 480);
        expect(photo?.suggested).toBe("erase");
    });
});

describe("« effacer » retire réellement l'image du fichier produit", () => {
    it("l'objet image de la photo n'est plus dans le PDF relu ; le logo gardé y est", async () => {
        const bytes = await withPhoto({ printedSubjects: ["Mathématiques", "Français", "Anglais"] });
        expect(await imageObjectsIn(bytes)).toEqual(expect.arrayContaining(["37x47", "40x40"]));
        const layout = validated(await ingest(bytes));
        const result = await renderBulletin({ kind: "PDF", bytes, layout }, printable({ subjects: [MATH, FR, ANG] }));
        expect(result.ok, JSON.stringify(!result.ok && result.refusals)).toBe(true);
        if (!result.ok) return;
        const objects = await imageObjectsIn(result.pdf);
        expect(objects).toContain("40x40");
        expect(objects).not.toContain("37x47");
        // Relu par le repérage : plus aucune image peinte à l'emplacement de la photo
        const doc = await PDFDocument.load(result.pdf);
        const painted = findPageImages(doc, doc.getPage(0));
        expect(painted.some((i) => i.box.x > 480 && i.box.x < 500 && Math.abs(i.box.w - 45) < 1)).toBe(false);
    });

    it("garder la photo (choix de l'école) la laisse dans le fichier", async () => {
        const bytes = await withPhoto({ printedSubjects: ["Mathématiques", "Français", "Anglais"] });
        const detected = await ingest(bytes);
        const kept: TemplateLayout = { ...detected, textReview: { items: detected.textReview!.items.map((i) => (i.kind === "image" ? { ...i, choice: "keep" as const } : i)) } };
        const result = await renderBulletin({ kind: "PDF", bytes, layout: validated(kept) }, printable({ subjects: [MATH, FR, ANG] }));
        expect(result.ok).toBe(true);
        if (result.ok) expect(await imageObjectsIn(result.pdf)).toContain("37x47");
    });
});

describe("dessin dans une case de notes : modèle refusé", () => {
    it("un trait à l'intérieur d'une case de valeur fait refuser le dépôt avec un message clair", async () => {
        const { bytes, truth } = await buildTemplatePdf({ printedSubjects: ["Mathématiques", "Français", "Anglais"] });
        const doc = await PDFDocument.load(bytes);
        const page = doc.getPage(0);
        const col = truth.columns.dev1;
        const row = truth.rows[0];
        const yMid = page.getHeight() - (row.y0 + row.y1) / 2;
        page.drawLine({ start: { x: col.x0 + 6, y: yMid }, end: { x: col.x1 - 6, y: yMid }, thickness: 0.8, color: rgb(0, 0, 0) });
        const r = await ingestUpload(await doc.save(), SUBJECTS);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error).toMatch(/dessin.*case de notes.*Devoir 1/);
    });
});

describe("fichier piégé : refus propre, jamais de plantage", () => {
    it("une image peinte d'après un objet inexistant fait refuser le modèle", async () => {
        const { bytes } = await buildTemplatePdf({});
        const doc = await PDFDocument.load(bytes);
        const page = doc.getPage(0);
        page.pushOperators(PDFOperator.of(PDFOperatorNames.PushGraphicsState), PDFOperator.of(PDFOperatorNames.DrawObject, [PDFName.of("Fantome")]), PDFOperator.of(PDFOperatorNames.PopGraphicsState));
        const trapped = await doc.save();
        const reloaded = await PDFDocument.load(trapped);
        expect(() => findPageImages(reloaded, reloaded.getPage(0))).toThrow(ImageScanError);
        const r = await ingestUpload(trapped, SUBJECTS);
        expect(r.ok).toBe(false);
    });
});
