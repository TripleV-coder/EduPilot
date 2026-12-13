import { beforeAll, describe, expect, it } from "vitest";
import prisma from "./owner-db";
import { actAs, callRoute, sessionFor, uniqueCode } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";
import { POST as signPost } from "@/app/api/bulletins/sign/route";
import { GET as bulletinGet } from "@/app/api/bulletins/route";
import { GET as councilsGet } from "@/app/api/grades/councils/route";
import { verifyBulletinToken } from "@/lib/bulletins/verification";
import { invalidateClassAverages } from "@/lib/academic/class-averages";

/**
 * Bulletin d'une période passée : il doit rester le même document après le
 * passage en classe supérieure (inscription source COMPLETED, nouvelle
 * inscription ACTIVE l'année suivante). Le QR d'un bulletin signé authentique
 * doit rester « VALID » des années après.
 */
let G: TenantGraph;
type Json = Record<string, unknown>;
const day = (d: string) => new Date(`${d}T08:00:00.000Z`);
const bulletin = () => callRoute(bulletinGet, { path: `/api/bulletins?studentId=${G.ids.student}&periodId=${G.ids.period}` });

beforeAll(async () => {
    G = await seedTenantGraph("bhist");
    await prisma.grade.update({ where: { id: G.ids.grade }, data: { value: 14 } });
    await prisma.classCouncil.create({ data: { classId: G.ids.class, periodId: G.ids.period, validatedById: G.adminId, coefficients: {} } });
});

describe("bulletin d'une période passée après le passage en classe supérieure", () => {
    it("reste identique, et son QR reste authentique", async () => {
        actAs(sessionFor("SCHOOL_ADMIN", G.schoolId, G.adminId));
        const signed = await callRoute(signPost, { method: "POST", path: "/api/bulletins/sign", body: { classId: G.ids.class, periodId: G.ids.period } });
        expect(signed.status).toBe(200);
        const before = (await bulletin()).body as Json & { seal: { state: string; verificationPath: string }; class: { id: string } };
        expect(before.seal.state).toBe("SIGNED");
        const token = before.seal.verificationPath.split("/").pop()!;
        expect((await verifyBulletinToken(token))?.status).toBe("VALID");

        // Passage en classe supérieure : nouvelle année, nouvelle classe, source clôturée
        const nextYear = await prisma.academicYear.create({
            data: { schoolId: G.schoolId, name: uniqueCode("2027"), startDate: day("2026-09-01"), endDate: day("2027-07-31") },
        });
        const level5 = await prisma.classLevel.create({ data: { schoolId: G.schoolId, name: "5e", code: uniqueCode("5E"), level: "SECONDARY_COLLEGE", sequence: 2 } });
        const class5 = await prisma.class.create({ data: { schoolId: G.schoolId, classLevelId: level5.id, name: "5e A" } });
        await prisma.enrollment.updateMany({ where: { studentId: G.ids.student, classId: G.ids.class }, data: { status: "COMPLETED" } });
        await prisma.enrollment.create({ data: { studentId: G.ids.student, classId: class5.id, academicYearId: nextYear.id } });
        invalidateClassAverages();

        const after = (await bulletin()).body as Json & { seal: { state: string }; class: { id: string } };
        expect(after.class.id).toBe(G.ids.class);
        expect(after.generalAverage).toBe(before.generalAverage);
        expect(after.seal.state).toBe("SIGNED");
        expect((await verifyBulletinToken(token))?.status).toBe("VALID");
    });
});

describe("date de fin d'une inscription", () => {
    it("posée par la base dès que l'inscription quitte ACTIVE, retirée si elle redevient ACTIVE", async () => {
        const H = await seedTenantGraph("bend");
        const enrollment = await prisma.enrollment.findFirstOrThrow({ where: { studentId: H.ids.student } });
        expect(enrollment.endedAt).toBeNull();
        const dropped = await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: "DROPPED" } });
        expect(dropped.endedAt).toBeInstanceOf(Date);
        const back = await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: "ACTIVE" } });
        expect(back.endedAt).toBeNull();
    });

    it("un élève parti APRÈS la fin de la période garde son bulletin de cette période", async () => {
        const H = await seedTenantGraph("bdrop");
        await prisma.grade.update({ where: { id: H.ids.grade }, data: { value: 12 } });
        actAs(sessionFor("SCHOOL_ADMIN", H.schoolId, H.adminId));
        const path = `/api/bulletins?studentId=${H.ids.student}&periodId=${H.ids.period}`;
        const before = (await callRoute(bulletinGet, { path })).body as Json;
        // La période se termine le 20/12/2025 ; départ (transfert) bien après
        await prisma.enrollment.updateMany({ where: { studentId: H.ids.student }, data: { status: "TRANSFERRED" } });
        invalidateClassAverages();
        const after = (await callRoute(bulletinGet, { path })).body as Json;
        expect(after.generalAverage).toBe(before.generalAverage);
        expect(after.rank).toBe(before.rank);
        expect(after.classSize).toBe(before.classSize);
    });
});

describe("décision du conseil : hors du bulletin (§9quinquies), toujours sur l'écran du conseil", () => {
    it("l'écran du conseil la propose (17/20 et 3 incidents → avertissement conduite) mais le bulletin ne la porte plus", async () => {
        const K = await seedTenantGraph("bdec");
        await prisma.grade.update({ where: { id: K.ids.grade }, data: { value: 17 } });
        // La fixture crée déjà 1 incident dans la période : 2 de plus = 3 (seuil par défaut)
        for (const d of ["2025-11-10", "2025-11-17"]) {
            await prisma.behaviorIncident.create({ data: { studentId: K.ids.student, incidentType: "LATE", date: day(d), description: "Retard" } });
        }
        invalidateClassAverages();
        actAs(sessionFor("SCHOOL_ADMIN", K.schoolId, K.adminId));
        const b = (await callRoute(bulletinGet, { path: `/api/bulletins?studentId=${K.ids.student}&periodId=${K.ids.period}` })).body as Json;
        const council = (await callRoute(councilsGet, { path: `/api/grades/councils?classId=${K.ids.class}&periodId=${K.ids.period}` })).body as { students?: Array<{ studentId: string; decision: string }>; data?: { students: Array<{ studentId: string; decision: string }> } };
        const rows = council.students ?? council.data?.students ?? [];
        const row = rows.find((r) => r.studentId === K.ids.student);
        expect(row?.decision).toBe("Avertissement conduite");
        // Le bulletin n'imprime ni la décision du conseil, ni la vie scolaire
        expect(b).not.toHaveProperty("councilDecision");
        expect(b).not.toHaveProperty("vieScolaire");
    });
});
