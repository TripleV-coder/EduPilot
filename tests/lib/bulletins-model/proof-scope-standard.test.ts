import { describe, expect, it } from "vitest";
import { readPdf } from "@/lib/bulletins/model/read-pdf";
import { detectLayout } from "@/lib/bulletins/model/detect";
import { proveAgainst } from "@/lib/bulletins/model/proof";
import { buildControls, confirmAll, layoutHash, missingRequired } from "@/lib/bulletins/model/controls";
import { pickTemplateFor, precisionOf, scopesConflict, seriesOfClassName, validateScope, type LevelRef, type Scope } from "@/lib/bulletins/model/scope";
import { buildStandardTemplate } from "@/lib/bulletins/model/standard";
import { renderBulletin } from "@/lib/bulletins/model/render";
import { buildTemplatePdf, sampleFilled } from "../../helpers/bulletin-fixtures";
import { ANG, FR, MATH, printable } from "../../helpers/bulletin-data";

const SUBJECTS = [
    { id: "s-math", name: "Mathématiques" },
    { id: "s-fr", name: "Français" },
    { id: "s-ang", name: "Anglais" },
];

async function read(options: Parameters<typeof buildTemplatePdf>[0]) {
    const { bytes } = await buildTemplatePdf(options);
    return detectLayout((await readPdf(bytes)).page, SUBJECTS);
}

const expectedExample = () =>
    printable({
        student: { firstName: "Jean-Marc", lastName: "KOUASSI", matricule: "BJ-2026-00042" },
        className: "3ème A",
        periodName: "1er trimestre",
        periodSequence: 1,
        yearName: "2025-2026",
        generalAverage: 12.98,
        rank: 5,
        classSize: 42,
        annual: { average: 13.1, isProvisional: false },
    });

describe("preuve par un bulletin d'exemple rempli", () => {
    it("concordance totale : le modèle est prouvé", async () => {
        const { layout, sample } = await read({ filled: sampleFilled() });
        const proof = proveAgainst(layout, sample, expectedExample());
        expect(proof.mismatches).toEqual([]);
        expect(proof.ok).toBe(true);
        expect(proof.checks.length).toBeGreaterThan(20);
    });

    it("un écart est détecté et nommé précisément", async () => {
        const { layout, sample } = await read({ filled: sampleFilled({ rows: [{ label: "Mathématiques", coef: 4, mi: "13,50", dev1: "12,00", dev2: "12,00", avg: "13,25" }, ...sampleFilled().rows.slice(1)] }) });
        const proof = proveAgainst(layout, sample, expectedExample());
        expect(proof.ok).toBe(false);
        expect(proof.mismatches).toContain("Mathématiques, devoir 2 : 12 sur le bulletin, 14,25 dans l'application.");
    });

    it("une autre moyenne générale ou un autre élève sont refusés", async () => {
        const { layout, sample } = await read({ filled: sampleFilled({ general: "11,00", student: "ADJOVI Marie" }) });
        const proof = proveAgainst(layout, sample, expectedExample());
        expect(proof.ok).toBe(false);
        expect(proof.mismatches.join(" ")).toMatch(/Moyenne générale : 11 sur le bulletin, 12,98/);
        expect(proof.mismatches.join(" ")).toMatch(/Nom et prénoms/);
    });

    it("un bulletin vierge ne prouve rien", async () => {
        const { layout, sample } = await read({});
        expect(proveAgainst(layout, sample, expectedExample()).ok).toBe(false);
    });
});

describe("contrôles et empreinte de la mise en page", () => {
    it("tout est vert pour un modèle complet du collège", async () => {
        const { layout } = await read({});
        expect(missingRequired(layout, ["SECONDARY_COLLEGE"])).toEqual([]);
        expect(buildControls(layout, ["SECONDARY_COLLEGE"]).filter((c) => c.state === "error")).toEqual([]);
    });

    it("rouge : un modèle de primaire ne peut pas servir au collège", async () => {
        const { layout } = await read({ primary: true });
        expect(missingRequired(layout, ["SECONDARY_COLLEGE"]).join(" ")).toMatch(/Devoir 1/);
        expect(missingRequired(layout, ["PRIMARY"])).toEqual([]);
    });

    it("l'empreinte change quand une case bouge, pas quand on confirme", async () => {
        const { layout } = await read({});
        const hash = layoutHash(layout);
        expect(layoutHash(confirmAll(layout))).toBe(hash);
        const moved = { ...layout, fields: layout.fields.map((f, i) => (i === 0 ? { ...f, box: { ...f.box, x: f.box.x + 5 } } : f)) };
        expect(layoutHash(moved)).not.toBe(hash);
    });
});

describe("modèle par cycle, niveau et série", () => {
    const levels: LevelRef[] = [
        { id: "l-cm2", code: "CM2", name: "CM2", cycle: "PRIMARY" },
        { id: "l-6", code: "6EME", name: "6ème", cycle: "SECONDARY_COLLEGE" },
        { id: "l-5", code: "5EME", name: "5ème", cycle: "SECONDARY_COLLEGE" },
        { id: "l-2", code: "2NDE", name: "2nde", cycle: "SECONDARY_LYCEE" },
        { id: "l-t", code: "TLE", name: "Tle", cycle: "SECONDARY_LYCEE" },
    ];
    const scope = (s: Partial<Scope>): Scope => ({ cycles: [], classLevelIds: [], series: [], allowBothSecondary: false, ...s });
    const templates = [
        { name: "Primaire", scope: scope({ cycles: ["PRIMARY"] }) },
        { name: "Collège", scope: scope({ cycles: ["SECONDARY_COLLEGE"] }) },
        { name: "5e seule", scope: scope({ classLevelIds: ["l-5"] }) },
        { name: "Lycée", scope: scope({ cycles: ["SECONDARY_LYCEE"] }) },
        { name: "Tle D", scope: scope({ series: ["D"], classLevelIds: ["l-t"] }) },
        { name: "Lycée C", scope: scope({ series: ["C"] }) },
    ];
    const pick = (cls: { classLevelId: string; cycle: LevelRef["cycle"]; name: string }) => {
        const r = pickTemplateFor(templates, cls);
        return r.ok ? r.template.name : r.reason;
    };

    it("choisit le bon modèle : série > niveau > cycle", () => {
        expect(pick({ classLevelId: "l-5", cycle: "SECONDARY_COLLEGE", name: "5ème B" })).toBe("5e seule");
        expect(pick({ classLevelId: "l-6", cycle: "SECONDARY_COLLEGE", name: "6ème A" })).toBe("Collège");
        expect(pick({ classLevelId: "l-2", cycle: "SECONDARY_LYCEE", name: "2nde C" })).toBe("Lycée C");
        expect(pick({ classLevelId: "l-t", cycle: "SECONDARY_LYCEE", name: "Tle D" })).toBe("Tle D");
        expect(pick({ classLevelId: "l-t", cycle: "SECONDARY_LYCEE", name: "Tle A1" })).toBe("Lycée");
        expect(pick({ classLevelId: "l-cm2", cycle: "PRIMARY", name: "CM2" })).toBe("Primaire");
    });

    it("niveau sans modèle : bulletin standard (aucun modèle trouvé)", () => {
        const only = [{ name: "Collège", scope: scope({ cycles: ["SECONDARY_COLLEGE"] }) }];
        const r = pickTemplateFor(only, { classLevelId: "l-cm2", cycle: "PRIMARY", name: "CM2" });
        expect(r).toEqual({ ok: false, reason: "NONE" });
    });

    it("jamais un modèle du collège pour une classe du primaire ou du lycée", () => {
        const only = [{ name: "Collège", scope: scope({ cycles: ["SECONDARY_COLLEGE"] }) }];
        expect(pickTemplateFor(only, { classLevelId: "l-2", cycle: "SECONDARY_LYCEE", name: "2nde C" }).ok).toBe(false);
    });

    it("refuse les mélanges primaire / secondaire et collège / lycée non demandé", () => {
        expect(validateScope(scope({ cycles: ["PRIMARY", "SECONDARY_COLLEGE"], allowBothSecondary: true }), levels).ok).toBe(false);
        expect(validateScope(scope({ classLevelIds: ["l-cm2", "l-6"] }), levels).ok).toBe(false);
        expect(validateScope(scope({ cycles: ["SECONDARY_COLLEGE", "SECONDARY_LYCEE"] }), levels).ok).toBe(false);
        expect(validateScope(scope({ cycles: ["SECONDARY_COLLEGE", "SECONDARY_LYCEE"], allowBothSecondary: true }), levels).ok).toBe(true);
        expect(validateScope(scope({ series: ["C"], classLevelIds: ["l-6"] }), levels).ok).toBe(false);
        expect(validateScope(scope({ series: ["Z9"] }), levels).ok).toBe(false);
        expect(validateScope(scope({}), levels).ok).toBe(false);
    });

    it("refuse deux modèles au même degré de précision sur un même niveau", () => {
        expect(scopesConflict(scope({ cycles: ["SECONDARY_COLLEGE"] }), scope({ cycles: ["SECONDARY_COLLEGE"] }), levels)).toBe(true);
        expect(scopesConflict(scope({ classLevelIds: ["l-5", "l-6"] }), scope({ classLevelIds: ["l-5"] }), levels)).toBe(true);
        expect(scopesConflict(scope({ series: ["C"] }), scope({ series: ["C", "D"], classLevelIds: ["l-t"] }), levels)).toBe(true);
        // précisions différentes : le plus précis gagne, pas de conflit
        expect(scopesConflict(scope({ cycles: ["SECONDARY_COLLEGE"] }), scope({ classLevelIds: ["l-5"] }), levels)).toBe(false);
        expect(scopesConflict(scope({ series: ["C"] }), scope({ series: ["D"] }), levels)).toBe(false);
        expect(precisionOf(scope({ series: ["C"] }))).toBe(3);
    });

    it("lit la série dans le nom de la classe", () => {
        expect(seriesOfClassName("2nde C")).toBe("C");
        expect(seriesOfClassName("Tle D")).toBe("D");
        expect(seriesOfClassName("1ère A2")).toBe("A2");
        expect(seriesOfClassName("Tle F1 2")).toBe("F1");
        expect(seriesOfClassName("3ème")).toBeNull();
    });
});

describe("bulletin standard (école sans modèle)", () => {
    it("produit le même contenu, au primaire comme au secondaire", async () => {
        for (const cycle of ["SECONDARY_COLLEGE", "PRIMARY"] as const) {
            const data = printable({ cycle, subjects: cycle === "PRIMARY" ? [{ ...MATH, mi: null, dev1: null, dev2: null, devoirCount: 0 }, { ...FR, mi: null, dev1: null, dev2: null, devoirCount: 0 }] : [MATH, FR, ANG], annual: { average: 13.1, isProvisional: false } });
            const source = await buildStandardTemplate({ name: "Collège Saint-Michel" }, data);
            const result = await renderBulletin(source, data);
            expect(result.ok, JSON.stringify(!result.ok && result.refusals)).toBe(true);
            if (!result.ok) return;
            const words = (await readPdf(result.pdf)).page.words.map((w) => w.text);
            expect(words).toContain("RÉPUBLIQUE");
            expect(words).toContain("13,25");
            expect(words).toContain("12,86");
            expect(words).toContain("13,10");
            expect(words).toContain("ADJOVI");
            expect(words.includes("13,50")).toBe(cycle !== "PRIMARY");
        }
    });
});
