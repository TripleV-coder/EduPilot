import { beforeAll, describe, expect, it } from "vitest";
import prisma from "./owner-db";
import { actAs, callRoute, sessionFor, uniqueCode } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";
import { GET, PUT, DELETE } from "@/app/api/schools/[id]/emecef/route";

/**
 * Réglage e-MECeF d'une école (ADR-0015) : qui peut lire et écrire, état
 * « non configuré » honnête, jeton jamais renvoyé, aucun accès entre écoles.
 */
const TOKEN = "entete.charge-secrete.signature-0042";
let A: TenantGraph;
let B: TenantGraph;
let accountantA: string;

const path = (schoolId: string) => `/api/schools/${schoolId}/emecef`;
const call = (handler: Parameters<typeof callRoute>[0], schoolId: string, method: string, body?: unknown) =>
    callRoute(handler, { method, path: path(schoolId), body, params: { id: schoolId } });

beforeAll(async () => {
    [A, B] = [await seedTenantGraph("EMA-A"), await seedTenantGraph("EMA-B")];
    accountantA = (
        await prisma.user.create({
            data: { email: `${uniqueCode("ema-compta")}@integration.test`, password: "x", firstName: "Compta", lastName: "A", role: "ACCOUNTANT", schoolId: A.schoolId },
        })
    ).id;
});

describe("API du raccordement e-MECeF", () => {
    it("école sans jeton : état « non configuré » ; comptabilité en lecture seule", async () => {
        actAs(sessionFor("ACCOUNTANT", A.schoolId, accountantA));
        const read = await call(GET, A.schoolId, "GET");
        expect(read.status).toBe(200);
        expect(read.body).toMatchObject({ configured: false, settings: null });

        const write = await call(PUT, A.schoolId, "PUT", { ifu: "3201234567890", token: TOKEN, taxGroup: "A" });
        expect(write.status).toBe(403);
    });

    it("la direction enregistre ; la réponse et la lecture ne contiennent jamais le jeton", async () => {
        actAs(sessionFor("DIRECTOR", A.schoolId, A.adminId));
        const bad = await call(PUT, A.schoolId, "PUT", { ifu: "123", token: TOKEN, taxGroup: "A" });
        expect(bad.status).toBe(400);

        const saved = await call(PUT, A.schoolId, "PUT", { ifu: "3201234567890", token: TOKEN, taxGroup: "A" });
        expect(saved.status).toBe(200);
        const savedText = JSON.stringify(saved.body);
        expect(savedText).not.toContain(TOKEN);
        expect(JSON.parse(savedText).settings).toMatchObject({ ifu: "3201234567890", active: true, tokenLast4: "0042" });

        const read = JSON.stringify((await call(GET, A.schoolId, "GET")).body);
        expect(read).not.toContain(TOKEN);
        expect(JSON.parse(read)).toMatchObject({ configured: true });
    });

    it("super-administrateur et autre école : refusés, rien n'est lu ni écrit", async () => {
        actAs(sessionFor("SUPER_ADMIN", null));
        expect((await call(GET, A.schoolId, "GET")).status).toBe(403);
        expect((await call(PUT, A.schoolId, "PUT", { ifu: "3201234567890", token: TOKEN, taxGroup: "B" })).status).toBe(403);

        actAs(sessionFor("SCHOOL_ADMIN", B.schoolId, B.adminId));
        expect((await call(GET, A.schoolId, "GET")).status).toBe(403);
        expect((await call(DELETE, A.schoolId, "DELETE")).status).toBe(403);
        const still = await prisma.emecefSettings.findUniqueOrThrow({ where: { schoolId: A.schoolId } });
        expect(still).toMatchObject({ taxGroup: "A", enabled: true });
    });

    it("parents et enseignants n'ont aucun accès", async () => {
        actAs(sessionFor("PARENT", A.schoolId, A.ids.parentUser));
        expect((await call(GET, A.schoolId, "GET")).status).toBe(403);
        actAs(sessionFor("TEACHER", A.schoolId, A.ids.teacherUser));
        expect((await call(GET, A.schoolId, "GET")).status).toBe(403);
    });

    it("la direction désactive : plus actif, l'historique reste", async () => {
        actAs(sessionFor("DIRECTOR", A.schoolId, A.adminId));
        const res = await call(DELETE, A.schoolId, "DELETE");
        expect(res.status).toBe(200);
        expect((res.body as { settings: unknown }).settings).toMatchObject({ enabled: false, active: false });
    });
});
