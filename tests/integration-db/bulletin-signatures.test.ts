import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import prisma from "./owner-db";
import { actAs, callRoute, sessionFor } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";
import { POST as signPost, GET as signGet } from "@/app/api/bulletins/sign/route";
import { GET as delegationsGet, POST as delegationsPost } from "@/app/api/bulletins/delegations/route";
import { DELETE as delegationDelete } from "@/app/api/bulletins/delegations/[id]/route";
import { GET as settingsGet, PUT as settingsPut } from "@/app/api/bulletins/settings/route";
import { GET as bulletinGet } from "@/app/api/bulletins/route";
import { GET as assetGet } from "@/app/api/bulletins/settings/assets/[kind]/route";
import { verifyBulletinToken } from "@/lib/bulletins/verification";
import { parseVerificationToken } from "@/lib/bulletins/seal";

/**
 * Signature des bulletins (DECISIONS §9ter) sur un vrai PostgreSQL : conseil
 * validé exigé, signataire = chef ou délégué POUR LA PÉRIODE, empreinte qui suit
 * le contenu, page publique sans donnée personnelle, isolation entre écoles.
 */
let A: TenantGraph;
let B: TenantGraph;
let otherPeriodId: string;

const day = (d: string) => new Date(`${d}T08:00:00.000Z`);
const asChief = () => actAs(sessionFor("SCHOOL_ADMIN", A.schoolId, A.adminId));
const asTeacher = () => actAs(sessionFor("TEACHER", A.schoolId, A.teacherUserId));
const signBody = () => ({ classId: A.ids.class, periodId: A.ids.period });
const sign = () => callRoute(signPost, { method: "POST", path: "/api/bulletins/sign", body: signBody() });
const status = () => callRoute(signGet, { path: `/api/bulletins/sign?classId=${A.ids.class}&periodId=${A.ids.period}` });
const bulletin = () => callRoute(bulletinGet, { path: `/api/bulletins?studentId=${A.ids.student}&periodId=${A.ids.period}` });
const grant = (periodId: string) =>
    callRoute(delegationsPost, { method: "POST", path: "/api/bulletins/delegations", body: { delegateId: A.teacherUserId, periodId } });

type Json = Record<string, unknown>;

beforeAll(async () => {
    A = await seedTenantGraph("bsig-a");
    B = await seedTenantGraph("bsig-b");
    const period2 = await prisma.period.create({
        data: { academicYearId: A.ids.year, name: "T2", type: "TRIMESTER", startDate: day("2026-01-05"), endDate: day("2026-03-30"), sequence: 2 },
    });
    otherPeriodId = period2.id;
});

describe("signature des bulletins de la classe", () => {
    it("refuse de signer tant que le conseil de classe n'est pas validé", async () => {
        asChief();
        const res = await sign();
        expect(res.status).toBe(409);
        expect(JSON.stringify(res.body)).toMatch(/conseil de classe/);
        expect(await prisma.documentSignature.count({ where: { schoolId: A.schoolId, docType: "REPORT_CARD", docId: { contains: ":" } } })).toBe(0);
        const st = await status();
        expect(st.status).toBe(200);
        expect((st.body as Json).councilValidated).toBe(false);
    });

    it("refuse sans délégation, même conseil validé", async () => {
        await prisma.classCouncil.create({
            data: { classId: A.ids.class, periodId: A.ids.period, validatedById: A.adminId, coefficients: {} },
        });
        asTeacher();
        const res = await sign();
        expect(res.status).toBe(403);
        const st = (await status()).body as Json;
        expect(st.canSign).toBe(false);
    });

    it("refuse une délégation accordée pour une autre période", async () => {
        asChief();
        expect((await grant(otherPeriodId)).status).toBe(201);
        asTeacher();
        expect((await sign()).status).toBe(403);
    });

    it("accepte le délégué pour la période, puis refuse après révocation", async () => {
        asChief();
        const granted = await grant(A.ids.period);
        expect(granted.status).toBe(201);
        const delegationId = (granted.body as { id: string }).id;
        expect((await grant(A.ids.period)).status).toBe(409);

        asTeacher();
        const res = await sign();
        expect(res.status).toBe(200);
        expect((res.body as Json).via).toBe("DELEGATE");
        expect((res.body as Json).signed).toBe(1);
        const row = await prisma.documentSignature.findFirstOrThrow({
            where: { schoolId: A.schoolId, docId: `${A.ids.student}:${A.ids.period}`, supersededAt: null },
        });
        expect(row.delegationId).toBe(delegationId);
        expect(row.signerId).toBe(A.teacherUserId);

        asChief();
        expect((await callRoute(delegationDelete, { method: "DELETE", path: `/api/bulletins/delegations/${delegationId}`, params: { id: delegationId } })).status).toBe(200);
        const revoked = await prisma.signatureDelegation.findUniqueOrThrow({ where: { id: delegationId } });
        expect(revoked.revokedAt).not.toBeNull();

        // Une modification oblige à re-signer : le délégué révoqué n'y arrive plus
        await prisma.grade.update({ where: { id: A.ids.grade }, data: { value: 9 } });
        asTeacher();
        expect((await sign()).status).toBe(403);
    });

    it("détecte une note modifiée, puis re-signe sans effacer l'ancienne signature", async () => {
        asChief();
        const st = (await status()).body as Json;
        expect(st.modified).toBe(1);
        const shown = (await bulletin()).body as { seal: { state: string } };
        expect(shown.seal.state).toBe("MODIFIED");

        const first = await prisma.documentSignature.findFirstOrThrow({
            where: { schoolId: A.schoolId, docId: `${A.ids.student}:${A.ids.period}`, supersededAt: null },
        });
        const res = await sign();
        expect(res.status).toBe(200);
        expect((res.body as Json).resigned).toBe(1);

        const all = await prisma.documentSignature.findMany({
            where: { schoolId: A.schoolId, docId: `${A.ids.student}:${A.ids.period}` },
            orderBy: { signedAt: "asc" },
        });
        expect(all).toHaveLength(2);
        expect(all[0].id).toBe(first.id);
        expect(all[0].supersededAt).not.toBeNull();
        expect(all[1].supersededAt).toBeNull();
        expect(all[1].contentHash).not.toBe(all[0].contentHash);

        // Une seconde demande sans changement ne signe rien de plus
        const again = await sign();
        expect((again.body as Json).unchanged).toBe(1);
        expect((again.body as Json).signed).toBe(0);
        const seal = ((await bulletin()).body as { seal: { state: string; verificationPath: string } }).seal;
        expect(seal.state).toBe("SIGNED");
        expect(seal.verificationPath).toMatch(/^\/verification\/bulletin\//);
    });
});

describe("page publique de vérification", () => {
    it("valide le scellé sans aucune donnée personnelle, détecte la modification et le remplacement", async () => {
        asChief();
        const seal = ((await bulletin()).body as { seal: { verificationPath: string } }).seal;
        const token = seal.verificationPath.split("/").pop()!;
        const ok = await verifyBulletinToken(token);
        expect(ok?.status).toBe("VALID");
        expect(ok?.schoolName).toContain("École");

        const student = await prisma.user.findUniqueOrThrow({ where: { id: A.ids.studentUser } });
        const profile = await prisma.studentProfile.findUniqueOrThrow({ where: { id: A.ids.student } });
        const dump = JSON.stringify(ok);
        expect(dump).not.toContain(student.firstName);
        expect(dump).not.toContain(student.email);
        expect(dump).not.toContain(profile.matricule);
        expect(dump).not.toContain(A.ids.student);
        const signer = await prisma.user.findUniqueOrThrow({ where: { id: A.adminId } });
        expect(dump).not.toContain(signer.email);

        await prisma.grade.update({ where: { id: A.ids.grade }, data: { value: 11 } });
        expect((await verifyBulletinToken(token))?.status).toBe("MODIFIED");

        // Re-signature : l'ancien code est signalé comme remplacé
        await sign();
        expect((await verifyBulletinToken(token))?.status).toBe("REPLACED");
        const newSeal = ((await bulletin()).body as { seal: { verificationPath: string } }).seal;
        expect((await verifyBulletinToken(newSeal.verificationPath.split("/").pop()!))?.status).toBe("VALID");
    });

    it("refuse un jeton falsifié ou inconnu", async () => {
        expect(await verifyBulletinToken("abc.def")).toBeNull();
        expect(await verifyBulletinToken("")).toBeNull();
        const sigId = (await prisma.documentSignature.findFirstOrThrow({ where: { schoolId: A.schoolId, supersededAt: null, docType: "REPORT_CARD" } })).id;
        expect(parseVerificationToken(`${sigId}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`)).toBeNull();
    });
});

describe("isolation entre écoles", () => {
    it("une autre école ne signe pas, ne révoque pas et ne voit pas les délégations", async () => {
        actAs(sessionFor("SCHOOL_ADMIN", B.schoolId, B.adminId));
        const res = await callRoute(signPost, { method: "POST", path: "/api/bulletins/sign", body: signBody() });
        expect(res.status).toBe(404);
        expect(await callRoute(signGet, { path: `/api/bulletins/sign?classId=${A.ids.class}&periodId=${A.ids.period}` })).toMatchObject({ status: 404 });

        const delegation = await prisma.signatureDelegation.findFirstOrThrow({ where: { schoolId: A.schoolId } });
        const revoke = await callRoute(delegationDelete, { method: "DELETE", path: `/api/bulletins/delegations/${delegation.id}`, params: { id: delegation.id } });
        expect(revoke.status).toBe(404);

        const list = (await callRoute(delegationsGet, { path: "/api/bulletins/delegations" })).body as { delegations: unknown[]; candidates: { id: string }[] };
        const ofA = new Set((await prisma.signatureDelegation.findMany({ where: { schoolId: A.schoolId }, select: { id: true } })).map((d) => d.id));
        expect(ofA.size).toBeGreaterThan(0);
        expect((list.delegations as { id: string }[]).some((d) => ofA.has(d.id))).toBe(false);
        expect(list.candidates.some((c) => c.id === A.teacherUserId)).toBe(false);

        const forged = await callRoute(delegationsPost, {
            method: "POST",
            path: "/api/bulletins/delegations",
            body: { delegateId: A.teacherUserId, periodId: A.ids.period },
        });
        expect(forged.status).toBe(404);
    });

    it("l'image de signature d'une école n'est servie qu'à cette école", async () => {
        const filename = `signature_test_${Date.now()}.png`;
        await prisma.storedFile.create({
            data: {
                type: "signature", storedFilename: filename, originalFilename: "s.png", mimeType: "image/png", size: 8,
                data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), uploaderId: A.adminId, schoolId: A.schoolId,
            },
        });
        await prisma.reportCardSettings.upsert({ where: { schoolId: A.schoolId }, create: { schoolId: A.schoolId, signatureFile: filename }, update: { signatureFile: filename } });

        asChief();
        const own = await assetGet(new NextRequest("http://localhost:3000/api/bulletins/settings/assets/signature"), { params: Promise.resolve({ kind: "signature" }) });
        expect(own.status).toBe(200);
        expect(own.headers.get("content-type")).toBe("image/png");

        actAs(sessionFor("SCHOOL_ADMIN", B.schoolId, B.adminId));
        const foreign = await callRoute(assetGet, { path: "/api/bulletins/settings/assets/signature", params: { kind: "signature" } });
        expect(foreign.status).toBe(404);
    });

    it("le super-administrateur ne signe pas à la place d'une école", async () => {
        actAs(sessionFor("SUPER_ADMIN", A.schoolId));
        expect((await sign()).status).toBe(403);
    });

    it("les réglages de bulletin restent propres à chaque école", async () => {
        asChief();
        const put = await callRoute(settingsPut, { method: "PUT", path: "/api/bulletins/settings", body: { template: "COMPACT", primaryColor: "#112233", footerText: "Merci" } });
        expect(put.status).toBe(200);
        expect(await callRoute(settingsPut, { method: "PUT", path: "/api/bulletins/settings", body: { primaryColor: "rouge" } })).toMatchObject({ status: 400 });

        actAs(sessionFor("SCHOOL_ADMIN", B.schoolId, B.adminId));
        const other = (await callRoute(settingsGet, { path: "/api/bulletins/settings" })).body as { design: { template: string; footerText: string | null } };
        expect(other.design.template).toBe("OFFICIAL");
        expect(other.design.footerText).toBeNull();

        asChief();
        const mine = (await bulletin()).body as { design: { template: string; primaryColor: string } };
        expect(mine.design.template).toBe("COMPACT");
        expect(mine.design.primaryColor).toBe("#112233");
        asTeacher();
        expect((await callRoute(settingsGet, { path: "/api/bulletins/settings" })).status).toBe(403);
    });
});
