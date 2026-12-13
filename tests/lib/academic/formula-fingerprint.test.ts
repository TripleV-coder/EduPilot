import { describe, it, expect } from "vitest";
import { formulaFingerprint } from "@/lib/academic/class-averages";

/** DEF-018 : l'empreinte change dès qu'un élément de la formule change, jamais sinon. */
const base = {
    rules: { rounding: "HUNDREDTH", unjustifiedAbsence: "ZERO" },
    subjects: [
        { id: "cs-maths", coefficient: "4", formula: null },
        { id: "cs-fr", coefficient: "3", formula: "(MI+D1+D2)/3" },
    ],
};

describe("formulaFingerprint", () => {
    it("stable : même contenu, même empreinte, quel que soit l'ordre des clés", () => {
        const reordered = { subjects: base.subjects, rules: { unjustifiedAbsence: "ZERO", rounding: "HUNDREDTH" } };
        expect(formulaFingerprint(base)).toBe(formulaFingerprint(reordered));
        expect(formulaFingerprint(base)).toMatch(/^[0-9a-f]{16}$/);
    });

    it("change si une règle, un coefficient ou une formule change", () => {
        const v = formulaFingerprint(base);
        expect(formulaFingerprint({ ...base, rules: { ...base.rules, unjustifiedAbsence: "EXCLUDE" } })).not.toBe(v);
        expect(formulaFingerprint({ ...base, subjects: [{ ...base.subjects[0], coefficient: "5" }, base.subjects[1]] })).not.toBe(v);
        expect(formulaFingerprint({ ...base, subjects: [base.subjects[0], { ...base.subjects[1], formula: "(MI+2*D1)/3" }] })).not.toBe(v);
    });

    it("un calcul adapté pour un élève donne une version propre à cet élève", () => {
        const adapted = new Map([["cs-fr", "(D1+D2)/2"]]);
        expect(formulaFingerprint({ ...base, adapted })).not.toBe(formulaFingerprint(base));
        expect(formulaFingerprint({ ...base, adapted })).toBe(formulaFingerprint({ ...base, adapted: new Map(adapted) }));
    });
});
