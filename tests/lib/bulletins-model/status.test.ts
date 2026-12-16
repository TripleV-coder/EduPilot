import { describe, expect, it } from "vitest";
import { readPdf } from "@/lib/bulletins/model/read-pdf";
import { detectLayout } from "@/lib/bulletins/model/detect";
import { layoutHash } from "@/lib/bulletins/model/controls";
import { evaluateTemplate } from "@/lib/bulletins/model/status";
import type { LevelRef, Scope } from "@/lib/bulletins/model/scope";
import { buildTemplatePdf, validated } from "../../helpers/bulletin-fixtures";

const levels: LevelRef[] = [
    { id: "l5", code: "5EME", name: "5ème", cycle: "SECONDARY_COLLEGE" },
    { id: "l2", code: "2NDE", name: "2nde", cycle: "SECONDARY_LYCEE" },
];
const college: Scope = { cycles: ["SECONDARY_COLLEGE"], classLevelIds: [], series: [], allowBothSecondary: false };

const verified = (l: Awaited<ReturnType<typeof layout>>, cycles: Array<"PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE"> = ["SECONDARY_COLLEGE"]) => ({
    layoutHash: layoutHash(l),
    cycles,
    at: "x",
    items: cycles.map((cycle) => ({ cycle, synthetic: false, description: "5ème A", imageChecked: false })),
});

async function layout() {
    const { bytes } = await buildTemplatePdf({});
    // Étape « textes et images » validée : ce fichier contrôle la preuve, pas cette étape
    return validated(detectLayout((await readPdf(bytes)).page, []).layout);
}

describe("état d'un modèle : prouvé seulement si une preuve couvre cette mise en page", () => {
    it("l'empreinte résiste à la normalisation des décimaux par la base (…4999 devient …5)", async () => {
        const l = await layout();
        const tweak = (x: number) => ({ ...l, fields: l.fields.map((f, i) => (i === 0 ? { ...f, box: { ...f.box, x } } : f)) });
        expect(layoutHash(tweak(354.17499999999995))).toBe(layoutHash(tweak(354.175)));
    });

    it("brouillon sans preuve", async () => {
        const e = evaluateTemplate({ layout: await layout(), scope: college, proof: null }, levels);
        expect(e.status).toBe("DRAFT");
        if (e.status === "DRAFT") expect(e.reasons.join(" ")).toMatch(/Pas encore prouvé/);
    });

    it("brouillon sans portée valide, même confirmé", async () => {
        const l = await layout();
        const e = evaluateTemplate({ layout: l, scope: { ...college, cycles: [] }, proof: { confirmation: { layoutHash: layoutHash(l), at: "x", by: null } } }, levels);
        expect(e.status).toBe("DRAFT");
    });

    it("prouvé par confirmation de la mise en page actuelle", async () => {
        const l = await layout();
        const e = evaluateTemplate({ layout: l, scope: college, proof: { confirmation: { layoutHash: layoutHash(l), at: "x", by: "u" }, verification: verified(l) } }, levels);
        expect(e).toMatchObject({ status: "PROVEN", provenBy: "CONFIRMATION" });
    });

    it("une case déplacée après la confirmation remet le modèle en brouillon", async () => {
        const l = await layout();
        const proof = { confirmation: { layoutHash: layoutHash(l), at: "x", by: "u" } };
        const moved = validated({ ...l, fields: l.fields.map((f, i) => (i === 0 ? { ...f, box: { ...f.box, y: f.box.y + 9 } } : f)) });
        const e = evaluateTemplate({ layout: moved, scope: college, proof }, levels);
        expect(e.status).toBe("DRAFT");
        if (e.status === "DRAFT") expect(e.reasons.join(" ")).toMatch(/changé depuis votre confirmation/);
    });

    it("prouvé par un bulletin d'exemple qui concorde, mais pas s'il y a un écart", async () => {
        const l = await layout();
        const example = { kind: "EXAMPLE" as const, layoutHash: layoutHash(l), exampleCycle: "SECONDARY_COLLEGE" as const, mismatches: [], checkedCount: 30, description: "5ème A" };
        expect(evaluateTemplate({ layout: l, scope: college, proof: { example: { ...example, ok: true }, verification: verified(l) } }, levels)).toMatchObject({ status: "PROVEN", provenBy: "EXAMPLE" });
        expect(evaluateTemplate({ layout: l, scope: college, proof: { example: { ...example, ok: false, mismatches: ["Maths, devoir 2 : 12 sur le bulletin, 13,5 dans l'application."] } } }, levels).status).toBe("DRAFT");
    });

    it("un exemple du collège ne prouve pas un modèle du lycée", async () => {
        const l = await layout();
        const example = { kind: "EXAMPLE" as const, ok: true, layoutHash: layoutHash(l), exampleCycle: "SECONDARY_COLLEGE" as const, mismatches: [], checkedCount: 30, description: "5ème A" };
        const lycee: Scope = { cycles: ["SECONDARY_LYCEE"], classLevelIds: [], series: [], allowBothSecondary: false };
        expect(evaluateTemplate({ layout: l, scope: lycee, proof: { example } }, levels).status).toBe("DRAFT");
    });

    it("une preuve sans essai de production réussi ne suffit pas (ni pour un cycle non essayé)", async () => {
        const l = await layout();
        const confirmation = { layoutHash: layoutHash(l), at: "x", by: "u" };
        const none = evaluateTemplate({ layout: l, scope: college, proof: { confirmation } }, levels);
        expect(none.status).toBe("DRAFT");
        if (none.status === "DRAFT") expect(none.reasons.join(" ")).toMatch(/Essai de production pas encore fait/);
        const both: Scope = { cycles: ["SECONDARY_COLLEGE", "SECONDARY_LYCEE"], classLevelIds: [], series: [], allowBothSecondary: true };
        expect(evaluateTemplate({ layout: l, scope: both, proof: { confirmation, verification: verified(l, ["SECONDARY_COLLEGE"]) } }, levels).status).toBe("DRAFT");
        expect(evaluateTemplate({ layout: l, scope: both, proof: { confirmation, verification: verified(l, ["SECONDARY_COLLEGE", "SECONDARY_LYCEE"]) } }, levels).status).toBe("PROVEN");
        const failed = evaluateTemplate({ layout: l, scope: college, proof: { confirmation, verificationFailure: { layoutHash: layoutHash(l), reasons: ["Collège : texte trop long"] } } }, levels);
        expect(failed.status === "DRAFT" && failed.reasons.join(" ")).toMatch(/essai de production a échoué.*texte trop long/);
    });

    it("jamais prouvé s'il manque un élément obligatoire (modèle de primaire pour le collège)", async () => {
        const { bytes } = await buildTemplatePdf({ primary: true });
        const l = detectLayout((await readPdf(bytes)).page, []).layout;
        const e = evaluateTemplate({ layout: l, scope: college, proof: { confirmation: { layoutHash: layoutHash(l), at: "x", by: "u" } } }, levels);
        expect(e.status).toBe("DRAFT");
    });
});
