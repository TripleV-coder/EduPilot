import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import prisma from "./owner-db";
import { actAs, callRoute, sessionFor } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";
import { GET as listGet, POST as uploadPost } from "@/app/api/bulletins/templates/route";
import { GET as oneGet, PATCH as onePatch, DELETE as oneDelete } from "@/app/api/bulletins/templates/[id]/route";
import { POST as confirmPost } from "@/app/api/bulletins/templates/[id]/confirm/route";
import { GET as pageGet } from "@/app/api/bulletins/templates/[id]/page/route";
import { GET as pdfGet } from "@/app/api/bulletins/pdf/route";
import { GET as bulletinGet } from "@/app/api/bulletins/route";
import { readPdf } from "@/lib/bulletins/model/read-pdf";
import { buildTemplatePdf, sampleFilled } from "../helpers/bulletin-fixtures";

/**
 * Le bulletin est le modèle de l'école (DECISIONS §9quinquies), sur un vrai PostgreSQL :
 * dépôt, preuve, refus de produire un bulletin depuis un modèle non prouvé, isolation entre
 * écoles, portée par cycle / niveau, bulletin standard sans modèle.
 */
let A: TenantGraph;
let B: TenantGraph;

const day = (d: string) => new Date(`${d}T08:00:00.000Z`);
const asChiefA = () => actAs(sessionFor("SCHOOL_ADMIN", A.schoolId, A.adminId));
const asChiefB = () => actAs(sessionFor("SCHOOL_ADMIN", B.schoolId, B.adminId));
type Json = Record<string, unknown>;

/** Une classe complète : MI, devoir 1 et devoir 2 saisis, et une 2e période (le bulletin n'est pas le dernier de l'année). */
async function completeData(g: TenantGraph, values: { mi: number; dev2: number }) {
    const type = await prisma.evaluationType.create({ data: { schoolId: g.schoolId, name: "Interrogation", code: `IT-${Math.random().toString(36).slice(2, 8)}`, category: "INTERROGATION" } });
    const devoirType = await prisma.evaluationType.findFirstOrThrow({ where: { schoolId: g.schoolId, name: "Devoir" } });
    await prisma.evaluationType.update({ where: { id: devoirType.id }, data: { category: "DEVOIR" } });
    const classSubject = await prisma.classSubject.findUniqueOrThrow({ where: { id: g.ids.classSubject } });
    const interro = await prisma.evaluation.create({ data: { classSubjectId: classSubject.id, periodId: g.ids.period, typeId: type.id, date: day("2025-09-20") } });
    await prisma.grade.create({ data: { evaluationId: interro.id, studentId: g.ids.student, value: values.mi } });
    const devoir2 = await prisma.evaluation.create({ data: { classSubjectId: classSubject.id, periodId: g.ids.period, typeId: devoirType.id, date: day("2025-11-20") } });
    await prisma.grade.create({ data: { evaluationId: devoir2.id, studentId: g.ids.student, value: values.dev2 } });
    await prisma.period.create({ data: { academicYearId: g.ids.year, name: "T2", type: "TRIMESTER", startDate: day("2026-01-05"), endDate: day("2026-03-30"), sequence: 2 } });
}

/** École neuve avec des notes complètes, session ouverte (les plafonds de dépôt sont par école). */
async function freshGraph(prefix: string) {
    const G = await seedTenantGraph(prefix);
    await completeData(G, { mi: 14, dev2: 10 });
    actAs(sessionFor("SCHOOL_ADMIN", G.schoolId, G.adminId));
    return G;
}

function formRequest(file: Uint8Array, name: string, scope?: unknown) {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(file)], "bulletin.pdf", { type: "application/pdf" }));
    form.set("name", name);
    if (scope) form.set("scope", JSON.stringify(scope));
    return new NextRequest("http://localhost:3000/api/bulletins/templates", { method: "POST", body: form });
}

async function upload(file: Uint8Array, name: string, scope?: unknown) {
    const res = await uploadPost(formRequest(file, name, scope), { params: Promise.resolve({}) });
    return { status: res.status, body: (await res.json()) as Json };
}

const college = { cycles: ["SECONDARY_COLLEGE"], classLevelIds: [], series: [], allowBothSecondary: false };
const pdf = (graph: TenantGraph) => callRoute(pdfGet as never, { path: `/api/bulletins/pdf?studentId=${graph.ids.student}&periodId=${graph.ids.period}` });
type DetailBody = { status: string; reasons: string[]; layout: { fields: Array<{ id: string; kind: string; box: { x: number; y: number; w: number; h: number } }>; extraClean?: unknown[]; textReview?: { items: Array<{ id: string; text: string; choice: string; suggested: string }> } } };

/** La personne valide l'étape « Textes et images du modèle » (tout modèle, vierge ou rempli) avec les choix proposés. */
async function validateTexts(id: string) {
    const detail = (await one(id)).body as DetailBody;
    const items = detail.layout.textReview?.items ?? [];
    return callRoute(onePatch as never, { method: "PATCH", path: `/api/bulletins/templates/${id}`, params: { id }, body: { texts: items.map((i) => ({ id: i.id, choice: i.choice })), validateTexts: true } });
}

const one = (id: string) => callRoute(oneGet as never, { path: `/api/bulletins/templates/${id}`, params: { id } });

async function pdfWords(graph: TenantGraph) {
    const response = await pdfGet(new NextRequest(`http://localhost:3000/api/bulletins/pdf?studentId=${graph.ids.student}&periodId=${graph.ids.period}`), { params: Promise.resolve({}) });
    return { status: response.status, source: response.headers.get("x-bulletin-source"), type: response.headers.get("content-type"), bytes: new Uint8Array(await response.arrayBuffer()) };
}

/** Bulletin d'exemple rempli avec les vraies valeurs calculées par l'application pour l'élève de l'école A. */
async function exampleFor(graph: TenantGraph, tweak?: (b: Json) => void) {
    const res = await callRoute(bulletinGet as never, { path: `/api/bulletins?studentId=${graph.ids.student}&periodId=${graph.ids.period}` });
    const b = res.body as { student: { firstName: string; lastName: string; matricule: string }; class: { name: string }; academicYear: string; subjects: Array<{ subjectName: string; coefficient: number; interroAverage: number; devoir1: number; devoir2: number; average: number }>; generalAverage: number; rank: number; classSize: number };
    tweak?.(b as unknown as Json);
    const n = (v: number) => v.toFixed(2).replace(".", ",");
    return sampleFilled({
        student: `${b.student.lastName} ${b.student.firstName}`,
        className: b.class.name,
        year: b.academicYear,
        period: "1er trimestre",
        matricule: b.student.matricule,
        rows: b.subjects.map((s) => ({ label: s.subjectName, coef: s.coefficient, mi: n(s.interroAverage), dev1: n(s.devoir1), dev2: n(s.devoir2), avg: n(s.average) })),
        general: n(b.generalAverage),
        rank: `${b.rank}e`,
        size: String(b.classSize),
        annual: undefined,
    });
}

beforeAll(async () => {
    A = await seedTenantGraph("btpl-a");
    B = await seedTenantGraph("btpl-b");
    await completeData(A, { mi: 14, dev2: 10 });
    await completeData(B, { mi: 16, dev2: 12 });
}, 180_000);

describe("dépôt, preuve et production du bulletin", () => {
    it("le contenu du bulletin consulté se limite à ce qui s'imprime", async () => {
        asChiefA();
        const res = await callRoute(bulletinGet as never, { path: `/api/bulletins?studentId=${A.ids.student}&periodId=${A.ids.period}` });
        expect(res.status).toBe(200);
        const body = res.body as Json;
        for (const interdit of ["vieScolaire", "councilDecision", "appreciation", "classGeneralAverage", "previousGeneralAverage", "design"]) expect(body).not.toHaveProperty(interdit);
        const subject = (body.subjects as Json[])[0];
        expect(subject).toMatchObject({ coefficient: 1, interroAverage: 14, devoir1: 12, devoir2: 10, average: 12 });
        for (const interdit of ["appreciation", "classAverage", "classMin", "classMax", "previousAverage"]) expect(subject).not.toHaveProperty(interdit);
    });

    it("sans modèle : bulletin standard, au même contenu", async () => {
        asChiefA();
        const res = await pdfWords(A);
        expect(res.status).toBe(200);
        expect(res.source).toBe("STANDARD");
        expect(res.type).toBe("application/pdf");
        const words = (await readPdf(res.bytes)).page.words.map((w) => w.text);
        expect(words).toEqual(expect.arrayContaining(["RÉPUBLIQUE", "14,00", "12,00", "10,00"]));
        expect(words.join(" ").toLowerCase()).not.toMatch(/absence|appréciation|décision/);
    });

    it("un bulletin d'exemple qui concorde prouve le modèle ; il sert ensuite à produire le bulletin", async () => {
        asChiefA();
        const { bytes } = await buildTemplatePdf({ filled: await exampleFor(A), headers: "full" });
        const created = await upload(bytes, "Collège (exemple)", college);
        expect(created.status).toBe(201);
        expect((created.body.example as { ok: boolean }).ok).toBe(true);
        // L'exemple concorde, mais tant que les textes du bulletin d'exemple ne sont pas validés : aucun bulletin
        expect(created.body.status).toBe("DRAFT");
        expect(JSON.stringify(created.body.reasons)).toMatch(/Textes et images du modèle/);
        expect((await pdf(A)).status).toBe(409);
        const validatedBody = await validateTexts(created.body.id as string);
        expect(validatedBody.status, JSON.stringify(validatedBody.body)).toBe(200);
        expect((validatedBody.body as Json).status, JSON.stringify((validatedBody.body as Json).reasons)).toBe("PROVEN");
        expect((validatedBody.body as Json).provenBy).toBe("EXAMPLE");

        const res = await pdfWords(A);
        expect(res.status).toBe(200);
        expect(res.source).toBe("MODELE");
        const page = (await readPdf(res.bytes)).page;
        const words = page.words.map((w) => w.text);
        // En-tête du modèle conservé, valeurs de l'élève en place
        expect(words).toEqual(expect.arrayContaining(["RÉPUBLIQUE", "BÉNIN", "COLLÈGE", "14,00", "12,00", "10,00"]));
        await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${created.body.id}`, params: { id: created.body.id as string } });
    }, 120_000);

    it("un écart avec le calcul de l'application est nommé, et aucun bulletin n'est produit", async () => {
        asChiefA();
        const example = await exampleFor(A, (b) => {
            (b.subjects as Array<{ devoir2: number }>)[0].devoir2 = 11;
        });
        const { bytes } = await buildTemplatePdf({ filled: example });
        const created = await upload(bytes, "Exemple erroné", college);
        expect(created.status).toBe(201);
        expect(created.body.status).toBe("DRAFT");
        expect((created.body.example as { mismatches: string[] }).mismatches).toContain("Mathématiques, devoir 2 : 11 sur le bulletin, 10 dans l'application.");

        const refused = await callRoute(pdfGet as never, { path: `/api/bulletins/pdf?studentId=${A.ids.student}&periodId=${A.ids.period}` });
        expect(refused.status).toBe(409);
        expect(JSON.stringify(refused.body)).toMatch(/pas encore prouvé/);
        await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${created.body.id}`, params: { id: created.body.id as string } });
    }, 120_000);

    it("modèle vierge : brouillon, puis « C'est bon » ; déplacer une case le remet en brouillon", async () => {
        asChiefA();
        const { bytes } = await buildTemplatePdf({ printedSubjects: ["Mathématiques"] });
        const created = await upload(bytes, "Collège vierge", college);
        expect(created.status).toBe(201);
        expect(created.body.status).toBe("DRAFT");
        const id = created.body.id as string;
        expect((await pdf(A)).status).toBe(409);

        // Modèle vierge aussi : textes et images présentés une fois (« rien gardé sans accord »)
        const early = await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${id}/confirm`, params: { id } });
        expect(early.status).toBe(422);
        expect(JSON.stringify(early.body)).toMatch(/Textes et images du modèle/);
        expect((await validateTexts(id)).status).toBe(200);
        const confirmed = await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${id}/confirm`, params: { id } });
        expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
        expect((confirmed.body as Json).status).toBe("PROVEN");
        const ok = await pdfWords(A);
        expect(ok.status).toBe(200);
        expect(ok.source).toBe("MODELE");

        const detail = (await one(id)).body as { layout: { fields: Array<{ id: string; kind: string; box: { x: number; y: number; w: number; h: number } }> } };
        const moved = detail.layout.fields.map((f) => ({ id: f.id, kind: f.kind, box: f.kind === "rank" ? { ...f.box, x: f.box.x + 3 } : f.box }));
        const patched = await callRoute(onePatch as never, { method: "PATCH", path: `/api/bulletins/templates/${id}`, params: { id }, body: { fields: moved } });
        expect(patched.status).toBe(200);
        expect((patched.body as Json).status).toBe("DRAFT");
        expect((await pdf(A)).status).toBe(409);
        await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${id}`, params: { id } });
    }, 120_000);

    it("un modèle dont une colonne manque ne peut pas être confirmé", async () => {
        asChiefA();
        const { bytes } = await buildTemplatePdf({ primary: true });
        const created = await upload(bytes, "Modèle de primaire", college);
        expect(created.status).toBe(201);
        const id = created.body.id as string;
        await validateTexts(id);
        const confirmed = await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${id}/confirm`, params: { id } });
        expect(confirmed.status).toBe(422);
        expect(JSON.stringify(confirmed.body)).toMatch(/Devoir 1/);
        await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${id}`, params: { id } });
    }, 120_000);

    it("dépôt refusé : fichier d'un autre type (octets magiques), portée mélangeant primaire et secondaire", async () => {
        asChiefA();
        const fake = await upload(new TextEncoder().encode("<html>pas un bulletin</html>"), "Faux", college);
        expect(fake.status).toBe(422);
        const { bytes } = await buildTemplatePdf({});
        const mixed = await upload(bytes, "Mélange", { cycles: ["PRIMARY", "SECONDARY_COLLEGE"], classLevelIds: [], series: [], allowBothSecondary: true });
        expect(mixed.status).toBe(400);
        expect(String(mixed.body.error)).toMatch(/primaire et au secondaire/);
    }, 120_000);

    it("deux modèles au même degré de précision sur un même niveau : refus ; niveau précis : accepté, et il l'emporte", async () => {
        asChiefA();
        const { bytes } = await buildTemplatePdf({});
        const first = await upload(bytes, "Collège", college);
        expect(first.status).toBe(201);
        const second = await upload(bytes, "Collège bis", college);
        expect(second.status).toBe(409);
        const precise = await upload(bytes, "6e seule", { cycles: [], classLevelIds: [A.ids.classLevel], series: [], allowBothSecondary: false });
        expect(precise.status).toBe(201);
        const list = (await callRoute(listGet as never, { path: "/api/bulletins/templates" })).body as { coverage: Array<{ levelId: string; templateName: string | null; precision: string | null }> };
        const line = list.coverage.find((l) => l.levelId === A.ids.classLevel);
        expect(line).toMatchObject({ templateName: "6e seule", precision: "NIVEAU" });
        for (const t of [first, precise]) await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${t.body.id}`, params: { id: t.body.id as string } });
    }, 180_000);

    it("un enseignant ne dépose pas de modèle", async () => {
        actAs(sessionFor("TEACHER", A.schoolId, A.teacherUserId));
        const { bytes } = await buildTemplatePdf({});
        const res = await uploadPost(formRequest(bytes, "Intrus", college), { params: Promise.resolve({}) });
        expect(res.status).toBe(403);
    });
});

describe("isolation entre écoles", () => {
    let templateId: string;
    beforeAll(async () => {
        asChiefA();
        const { bytes } = await buildTemplatePdf({ filled: await exampleFor(A) });
        const created = await upload(bytes, "Modèle A", college);
        templateId = created.body.id as string;
    }, 120_000);

    it("une autre école ne voit, ne lit, ne modifie ni n'archive le modèle", async () => {
        asChiefB();
        const list = (await callRoute(listGet as never, { path: "/api/bulletins/templates" })).body as { templates: Array<{ id: string }> };
        expect(list.templates.find((t) => t.id === templateId)).toBeUndefined();
        expect((await one(templateId)).status).toBe(404);
        expect((await callRoute(onePatch as never, { method: "PATCH", path: `/api/bulletins/templates/${templateId}`, params: { id: templateId }, body: { name: "Piraté" } })).status).toBe(404);
        expect((await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${templateId}`, params: { id: templateId } })).status).toBe(404);
        expect((await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${templateId}/confirm`, params: { id: templateId } })).status).toBe(404);
        expect((await callRoute(pageGet as never, { path: `/api/bulletins/templates/${templateId}/page`, params: { id: templateId } })).status).toBe(404);
        const row = await prisma.bulletinTemplate.findUniqueOrThrow({ where: { id: templateId } });
        expect(row.name).toBe("Modèle A");
        expect(row.status).not.toBe("ARCHIVED");
    });

    it("le bulletin de l'école B n'utilise jamais le modèle de l'école A, ni l'élève de A son PDF pour B", async () => {
        asChiefB();
        const res = await pdfWords(B);
        expect(res.status).toBe(200);
        expect(res.source).toBe("STANDARD");
        const foreign = await callRoute(pdfGet as never, { path: `/api/bulletins/pdf?studentId=${A.ids.student}&periodId=${A.ids.period}` });
        expect([403, 404]).toContain(foreign.status);
    });

    it("la base elle-même refuse d'écrire un modèle pour une autre école (RLS)", async () => {
        const rows = await prisma.$queryRawUnsafe<Array<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>>(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'bulletin_templates'`);
        expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
        const policies = await prisma.$queryRawUnsafe<Array<{ policyname: string }>>(`SELECT policyname FROM pg_policies WHERE tablename = 'bulletin_templates'`);
        expect(policies.map((p) => p.policyname)).toContain("tenant_isolation");
    });

});

describe("essai de production, accès et plafonds", () => {
    beforeAll(async () => {
        await prisma.bulletinTemplate.updateMany({ where: { schoolId: A.schoolId }, data: { status: "ARCHIVED" } });
    });

    it("« C'est bon » exige un essai de production réussi : sinon refus avec la raison", async () => {
        asChiefA();
        const { bytes } = await buildTemplatePdf({ rowCount: 1, printedSubjects: ["Zzzz"] });
        const created = await upload(bytes, "Une seule ligne, matière inconnue", college);
        expect(created.status).toBe(201);
        const id = created.body.id as string;
        await validateTexts(id);
        const confirmed = await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${id}/confirm`, params: { id } });
        expect(confirmed.status).toBe(422);
        expect(JSON.stringify(confirmed.body)).toMatch(/essai de production a échoué/);
        expect(JSON.stringify(confirmed.body)).toMatch(/Mathématiques/);
        expect((await pdf(A)).status).toBe(409);
        await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${id}`, params: { id } });
    }, 180_000);

    it("l'essai réussi est enregistré dans la preuve (élève réel de l'école)", async () => {
        asChiefA();
        const { bytes } = await buildTemplatePdf({ printedSubjects: ["Mathématiques"] });
        const created = await upload(bytes, "Essai enregistré", college);
        const id = created.body.id as string;
        await validateTexts(id);
        const confirmed = await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${id}/confirm`, params: { id } });
        expect(confirmed.status).toBe(200);
        const row = await prisma.bulletinTemplate.findUniqueOrThrow({ where: { id } });
        const proof = row.proofReport as unknown as { verification: { cycles: string[]; items: Array<{ synthetic: boolean }> } };
        expect(proof.verification.cycles).toEqual(["SECONDARY_COLLEGE"]);
        expect(proof.verification.items[0].synthetic).toBe(false);
        await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${id}`, params: { id } });
    }, 180_000);

    it("aucune exemption pour SUPER_ADMIN : aucun bulletin, quelle que soit l'école de sa session (SEC-04 tranche B)", async () => {
        actAs(sessionFor("SUPER_ADMIN", B.schoolId));
        const json = await callRoute(bulletinGet as never, { path: `/api/bulletins?studentId=${A.ids.student}&periodId=${A.ids.period}` });
        expect([403, 404]).toContain(json.status);
        const file = await callRoute(pdfGet as never, { path: `/api/bulletins/pdf?studentId=${A.ids.student}&periodId=${A.ids.period}` });
        expect([403, 404]).toContain(file.status);
        const klass = await callRoute(pdfGet as never, { path: `/api/bulletins/pdf?classId=${A.ids.class}&periodId=${A.ids.period}` });
        expect([403, 404]).toContain(klass.status);
        // Même « rattaché » à l'école de l'élève : refusé
        actAs(sessionFor("SUPER_ADMIN", A.schoolId));
        expect((await callRoute(bulletinGet as never, { path: `/api/bulletins?studentId=${A.ids.student}&periodId=${A.ids.period}` })).status).toBe(403);
    });

    it("l'école visée est celle de la période : un élève d'une école avec la période d'une autre ne donne rien", async () => {
        asChiefB();
        const res = await callRoute(bulletinGet as never, { path: `/api/bulletins?studentId=${A.ids.student}&periodId=${B.ids.period}` });
        expect([403, 404]).toContain(res.status);
        const pdfRes = await callRoute(pdfGet as never, { path: `/api/bulletins/pdf?studentId=${A.ids.student}&periodId=${B.ids.period}` });
        expect([403, 404]).toContain(pdfRes.status);
    });

    it("plafond de modèles par école", async () => {
        const Q = await seedTenantGraph("btpl-q");
        for (let i = 0; i < 12; i++) {
            await prisma.bulletinTemplate.create({
                data: { schoolId: Q.schoolId, name: `M${i}`, sourceKind: "PDF", fileName: `x${i}`, originalName: "x.pdf", cycles: [], classLevelIds: [], series: [], layout: {} },
            });
        }
        actAs(sessionFor("SCHOOL_ADMIN", Q.schoolId, Q.adminId));
        const { bytes } = await buildTemplatePdf({});
        const res = await upload(bytes, "Un de trop", college);
        expect(res.status).toBe(429);
    }, 120_000);

    it("fuites de l'exemple (moyenne, effectif, naissance, parent, téléphone, mention, rang) : présentées, pré-cochées « effacer », absentes de tous les bulletins", async () => {
        const G = await freshGraph("btpl-l");
        const extra = [
            { text: "Moyenne du trimestre : 14", x: 50, yTop: 610 },
            { text: "Effectif de la classe 41", x: 50, yTop: 630 },
            { text: "Né(e) le 12/03/2010 à Cotonou", x: 50, yTop: 650 },
            { text: "Parent : ADJOVI Paul Tel 97123456", x: 50, yTop: 670 },
            { text: "Mention : Bien", x: 50, yTop: 690 },
            { text: "Rang 3", x: 50, yTop: 710 },
        ];
        const { bytes } = await buildTemplatePdf({ filled: await exampleFor(G), extraTexts: extra });
        const created = await upload(bytes, "Exemple avec fuites", college);
        expect(created.status).toBe(201);
        const id = created.body.id as string;
        const detail = (await one(id)).body as DetailBody;
        const items = detail.layout.textReview?.items ?? [];
        for (const needle of ["Moyenne du trimestre", "Effectif de la classe", "12/03/2010", "Parent : ADJOVI", "Mention : Bien", "Rang 3"]) {
            expect(items.find((i) => i.text.includes(needle))?.choice, needle).toBe("erase");
        }
        expect(created.body.status).toBe("DRAFT");
        expect((await pdf(G)).status).toBe(409);
        const confirmedEarly = await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${id}/confirm`, params: { id } });
        expect(confirmedEarly.status).toBe(422);
        expect(JSON.stringify(confirmedEarly.body)).toMatch(/Textes et images du modèle/);
        const ok = await validateTexts(id);
        expect((ok.body as Json).status, JSON.stringify((ok.body as Json).reasons)).toBe("PROVEN");
        const res = await pdfWords(G);
        expect(res.status).toBe(200);
        const words = (await readPdf(res.bytes)).page.words.map((w) => w.text);
        for (const leak of ["14", "12/03/2010", "Cotonou", "97123456", "Bien", "Paul"]) expect(words, leak).not.toContain(leak);
        await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${id}`, params: { id } });
    }, 240_000);

    it("déplacer une case (PATCH) ne laisse pas l'ancienne valeur de l'exemple sur les bulletins", async () => {
        const G = await freshGraph("btpl-m");
        const { bytes } = await buildTemplatePdf({ filled: sampleFilled({ ...(await exampleFor(G)), student: "KOUASSI Jean-Marc" }) });
        const created = await upload(bytes, "Exemple déplacé", college);
        const id = created.body.id as string;
        const detail = (await one(id)).body as DetailBody;
        const name = detail.layout.fields.find((f) => f.kind === "studentName" || f.kind === "lastName")!;
        const moved = detail.layout.fields.map((f) => ({ id: f.id, kind: f.kind, box: f.id === name.id ? { x: 137, y: 188, w: 200, h: 12 } : f.box }));
        const patched = await callRoute(onePatch as never, { method: "PATCH", path: `/api/bulletins/templates/${id}`, params: { id }, body: { fields: moved } });
        expect(patched.status, JSON.stringify(patched.body)).toBe(200);
        const after = (await one(id)).body as DetailBody;
        expect((after.layout.extraClean ?? []).length).toBeGreaterThan(0);
        // L'exemple n'a pas été prouvé par ses notes (nom d'un autre élève) : on confirme la nouvelle mise en page
        await validateTexts(id);
        const confirmed = await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${id}/confirm`, params: { id } });
        expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
        const res = await pdfWords(G);
        expect(res.status).toBe(200);
        const words = (await readPdf(res.bytes)).page.words.map((w) => w.text);
        expect(words).not.toContain("KOUASSI");
        expect(words).not.toContain("Jean-Marc");
        await callRoute(oneDelete as never, { method: "DELETE", path: `/api/bulletins/templates/${id}`, params: { id } });
    }, 240_000);
});

describe("version de l'empreinte de signature", () => {
    it("une signature v1 reste « signée » tant que l'ancien contenu ne change pas ; la v2 couvre le modèle utilisé", async () => {
        const { sealHashes } = await import("@/lib/bulletins/seal-hashes");
        const { buildBulletinFrom, loadBulletinStudent } = await import("@/lib/bulletins/build-bulletin");
        const C = await seedTenantGraph("btpl-sig");
        await completeData(C, { mi: 14, dev2: 10 });
        const { runAsSystem } = await import("@/lib/db/db-context");
        const bulletin = await runAsSystem("test-empreintes", async () => {
            const student = await loadBulletinStudent(C.ids.student, C.ids.period);
            return (await buildBulletinFrom(student!, C.ids.student, C.ids.period))!;
        });
        const docId = `${C.ids.student}:${C.ids.period}`;
        const stateOf = async () => {
            actAs(sessionFor("SCHOOL_ADMIN", C.schoolId, C.adminId));
            const res = await callRoute(bulletinGet as never, { path: `/api/bulletins?studentId=${C.ids.student}&periodId=${C.ids.period}` });
            return ((res.body as { seal: { state: string } }).seal).state;
        };
        const before = await runAsSystem("test-empreintes", () => sealHashes(C.schoolId, C.ids.student, C.ids.period, bulletin));
        // Signature d'avant la migration : version 1 (ancien contenu)
        const v1 = await prisma.documentSignature.create({ data: { schoolId: C.schoolId, docType: "REPORT_CARD", docId, signerName: "Directeur", signerRole: "DIRECTOR", method: "TYPED", contentHash: before.v1, hashVersion: 1 } });
        expect(await stateOf()).toBe("SIGNED");
        // Un modèle prouvé change le contenu v2 (modèle utilisé) mais PAS l'ancien contenu v1
        actAs(sessionFor("SCHOOL_ADMIN", C.schoolId, C.adminId));
        const { bytes } = await buildTemplatePdf({ printedSubjects: ["Mathématiques"] });
        const created = await upload(bytes, "Modèle de C", college);
        await validateTexts(created.body.id as string);
        await callRoute(confirmPost as never, { method: "POST", path: `/api/bulletins/templates/${created.body.id}/confirm`, params: { id: created.body.id as string } });
        const after = await runAsSystem("test-empreintes", () => sealHashes(C.schoolId, C.ids.student, C.ids.period, bulletin));
        expect(after.v2).not.toBe(before.v2);
        expect(after.v1).toBe(before.v1);
        expect(await stateOf()).toBe("SIGNED");
        // Une signature v2 posée avant le modèle devient « modifiée » : le scellé couvre le modèle utilisé
        await prisma.documentSignature.update({ where: { id: v1.id }, data: { supersededAt: new Date() } });
        await prisma.documentSignature.create({ data: { schoolId: C.schoolId, docType: "REPORT_CARD", docId, signerName: "Directeur", signerRole: "DIRECTOR", method: "TYPED", contentHash: before.v2, hashVersion: 2 } });
        expect(await stateOf()).toBe("MODIFIED");
        // Aucune signature n'a été effacée
        expect(await prisma.documentSignature.count({ where: { schoolId: C.schoolId, docId } })).toBe(2);
    }, 240_000);
});
