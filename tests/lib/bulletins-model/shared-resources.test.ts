/**
 * Effacer une image dans un formulaire SANS ressources propres ne doit pas retirer une image gardée
 * qui partage le même dictionnaire (revue de code de la phase 10 : le logo disparaissait, puis tout
 * bulletin était refusé).
 */
import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFOperator, PDFOperatorNames } from "pdf-lib";
import { PNG } from "pngjs";
import { findPageImages, removeImagesFromPage } from "@/lib/bulletins/model/images";

function png(): Uint8Array {
    const image = new PNG({ width: 40, height: 40 });
    image.data.fill(200);
    return new Uint8Array(PNG.sync.write(image));
}

/** Page qui peint le logo directement, plus un formulaire /Fm1 sans /Resources qui peint le même logo. */
async function sharedLogoPdf(): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    const logo = await doc.embedPng(png());
    page.drawImage(logo, { x: 10, y: 10, width: 40, height: 40 });
    const xobjects = page.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    const logoName = xobjects.keys()[0].decodeText();
    const form = doc.context.flateStream(`q 40 0 0 40 200 200 cm /${logoName} Do Q`, {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 300, 300],
    });
    xobjects.set(PDFName.of("Fm1"), doc.context.register(form));
    page.pushOperators(
        PDFOperator.of(PDFOperatorNames.PushGraphicsState),
        PDFOperator.of(PDFOperatorNames.DrawObject, [PDFName.of("Fm1")]),
        PDFOperator.of(PDFOperatorNames.PopGraphicsState),
    );
    return doc.save();
}

describe("effacement d'image et ressources partagées", () => {
    it("effacer l'image du formulaire garde le logo peint par la page", async () => {
        const doc = await PDFDocument.load(await sharedLogoPdf());
        const page = doc.getPage(0);
        const keys = findPageImages(doc, page).map((i) => i.key).sort();
        expect(keys).toEqual(["page#0", "page/Fm1#0"]);

        expect(removeImagesFromPage(doc, page, ["page/Fm1#0"])).toBe(1);

        const reloaded = await PDFDocument.load(await doc.save());
        expect(findPageImages(reloaded, reloaded.getPage(0)).map((i) => i.key)).toEqual(["page#0"]);
    });

    it("effacer le logo de la page alors que le formulaire le peint encore : l'objet reste, le formulaire aussi", async () => {
        const doc = await PDFDocument.load(await sharedLogoPdf());
        const page = doc.getPage(0);
        expect(removeImagesFromPage(doc, page, ["page#0"])).toBe(1);
        const reloaded = await PDFDocument.load(await doc.save());
        expect(findPageImages(reloaded, reloaded.getPage(0)).map((i) => i.key)).toEqual(["page/Fm1#0"]);
    });
});
