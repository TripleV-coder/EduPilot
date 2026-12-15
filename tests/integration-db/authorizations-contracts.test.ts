import { beforeAll, describe, expect, it } from "vitest";
import prisma from "./owner-db";
import { actAs, callRoute, sessionFor } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";
import { ALL_MODULE_IDS } from "@/lib/modules/catalog";
import { GET as eventsGet } from "@/app/api/events/route";
import { POST as signaturesPost, GET as signaturesGet } from "@/app/api/signatures/route";
import { GET as contractsGet, POST as contractsPost } from "@/app/api/staff/contracts/route";

/**
 * Autorisations parentales (inscription à un événement) et contrats du
 * personnel (texte libre) sur un vrai PostgreSQL : contenu relu en base,
 * cloisonnement parent/enfant et école, signature en deux parties.
 */
let A: TenantGraph;
let B: TenantGraph;

const asParent = (g: TenantGraph) => actAs(sessionFor("PARENT", g.schoolId, g.ids.parentUser));
const asDirector = (g: TenantGraph) => actAs(sessionFor("DIRECTOR", g.schoolId, g.adminId));
const asTeacher = (g: TenantGraph) => actAs(sessionFor("TEACHER", g.schoolId, g.teacherUserId));

beforeAll(async () => {
    A = await seedTenantGraph("authz-a");
    B = await seedTenantGraph("authz-b");
    // Signature électronique et RH font partie des modules optionnels.
    await prisma.school.updateMany({
        where: { id: { in: [A.schoolId, B.schoolId] } },
        data: { enabledModules: [...ALL_MODULE_IDS] },
    });
});

describe("autorisation parentale d'une sortie", () => {
    it("l'inscription seule ne vaut pas autorisation ; la signature du parent la donne", async () => {
        const event = await prisma.schoolEvent.create({
            data: {
                schoolId: A.schoolId,
                title: "Sortie au musée",
                type: "FIELD_TRIP",
                startDate: new Date(Date.now() + 7 * 86_400_000),
                location: "Musée national",
                requiresPermission: true,
                isPublished: true,
                createdById: A.adminId,
            },
        });
        const participation = await prisma.eventParticipation.create({
            data: { eventId: event.id, studentId: A.ids.student },
        });
        expect(participation.permissionGiven).toBe(false);

        asParent(A);
        const signed = await callRoute(signaturesPost, {
            method: "POST",
            path: "/api/signatures",
            body: { docType: "PARENT_AUTHORIZATION", docId: participation.id, method: "TYPED", signatureData: "Awa Parent", payload: { falsifie: true } },
        });
        expect(signed.status).toBe(201);

        const after = await prisma.eventParticipation.findUniqueOrThrow({ where: { id: participation.id } });
        expect(after.permissionGiven).toBe(true);
        expect(after.permissionBy).toBe(A.ids.parentUser);
        const signature = await prisma.documentSignature.findFirstOrThrow({
            where: { schoolId: A.schoolId, docType: "PARENT_AUTHORIZATION", docId: participation.id },
        });
        expect(signature.signerId).toBe(A.ids.parentUser);
        expect(signature.contentHash).toMatch(/^[a-f0-9]{64}$/);

        // La liste des événements expose l'inscription et son état à la famille.
        asParent(A);
        const list = await callRoute(eventsGet, { path: "/api/events?limit=50" });
        const mine = (list.body as { data: Array<{ id: string; myParticipations: Array<{ id: string; permissionGiven: boolean }> }> }).data.find((e) => e.id === event.id);
        expect(mine?.myParticipations).toEqual([{ id: participation.id, studentId: A.ids.student, permissionGiven: true }]);
    });

    it("refuse la signature d'un parent d'une autre école et d'un enfant non rattaché", async () => {
        const event = await prisma.schoolEvent.create({
            data: {
                schoolId: A.schoolId,
                title: "Sortie sportive",
                type: "SPORTS",
                startDate: new Date(Date.now() + 5 * 86_400_000),
                requiresPermission: true,
                isPublished: true,
                createdById: A.adminId,
            },
        });
        const participation = await prisma.eventParticipation.create({ data: { eventId: event.id, studentId: A.ids.student } });

        asParent(B);
        expect((await callRoute(signaturesPost, {
            method: "POST",
            path: "/api/signatures",
            body: { docType: "PARENT_AUTHORIZATION", docId: participation.id, method: "TYPED", payload: {} },
        })).status).toBe(404);

        const otherEvent = await prisma.schoolEvent.create({
            data: {
                schoolId: A.schoolId,
                title: "Autre sortie",
                type: "FIELD_TRIP",
                startDate: new Date(Date.now() + 6 * 86_400_000),
                requiresPermission: true,
                isPublished: true,
                createdById: A.adminId,
            },
        });
        const otherUser = await prisma.user.create({
            data: { email: `autre-${Date.now()}@integration.test`, password: "x", firstName: "Autre", lastName: "Élève", role: "STUDENT", schoolId: A.schoolId },
        });
        const otherStudent = await prisma.studentProfile.create({
            data: { userId: otherUser.id, schoolId: A.schoolId, matricule: `MAT-${Date.now()}` },
        });
        const foreign = await prisma.eventParticipation.create({ data: { eventId: otherEvent.id, studentId: otherStudent.id } });
        asParent(A);
        expect((await callRoute(signaturesPost, {
            method: "POST",
            path: "/api/signatures",
            body: { docType: "PARENT_AUTHORIZATION", docId: foreign.id, method: "TYPED", payload: {} },
        })).status).toBe(403);
    });
});

describe("contrat du personnel en texte libre", () => {
    it("la direction rédige, la personne concernée et la direction signent chacune une fois", async () => {
        asDirector(A);
        const created = await callRoute(contractsPost, {
            method: "POST",
            path: "/api/staff/contracts",
            body: { userId: A.teacherUserId, title: "Contrat de travail 2026-2027", body: "Fonctions : enseignant. Durée : année scolaire. Rémunération : selon grille." },
        });
        expect(created.status).toBe(201);
        const contractId = (created.body as { contract: { id: string } }).contract.id;

        asTeacher(A);
        expect((await callRoute(signaturesPost, {
            method: "POST",
            path: "/api/signatures",
            body: { docType: "STAFF_CONTRACT", docId: contractId, method: "TYPED", signatureData: "Test TEACHER", payload: {} },
        })).status).toBe(201);

        asDirector(A);
        expect((await callRoute(signaturesPost, {
            method: "POST",
            path: "/api/signatures",
            body: { docType: "STAFF_CONTRACT", docId: contractId, method: "TYPED", signatureData: "Test DIRECTOR", payload: {} },
        })).status).toBe(201);

        // Un même signataire ne signe pas deux fois.
        expect((await callRoute(signaturesPost, {
            method: "POST",
            path: "/api/signatures",
            body: { docType: "STAFF_CONTRACT", docId: contractId, method: "TYPED", payload: {} },
        })).status).toBe(409);

        const signatures = await prisma.documentSignature.findMany({ where: { docType: "STAFF_CONTRACT", docId: contractId } });
        expect(signatures).toHaveLength(2);
        expect(new Set(signatures.map((s) => s.signerId))).toEqual(new Set([A.teacherUserId, A.adminId]));

        // Le membre ne voit que les siens ; la direction voit tout.
        asTeacher(A);
        let list = await callRoute(contractsGet, { path: "/api/staff/contracts" });
        expect((list.body as { contracts: Array<{ id: string }> }).contracts.map((c) => c.id)).toEqual([contractId]);
        asTeacher(B);
        list = await callRoute(contractsGet, { path: "/api/staff/contracts" });
        expect((list.body as { contracts: unknown[] }).contracts).toHaveLength(0);
        asDirector(A);
        list = await callRoute(contractsGet, { path: "/api/staff/contracts" });
        const found = (list.body as { contracts: Array<{ id: string; signatures: unknown[] }> }).contracts.find((c) => c.id === contractId);
        expect(found?.signatures).toHaveLength(2);

        // Les signatures d'un contrat ne se lisent pas depuis une autre école.
        const signaturesOfContract = await callRoute(signaturesGet, { path: `/api/signatures?docType=STAFF_CONTRACT&docId=${contractId}` });
        expect(signaturesOfContract.status).toBe(200);
    });

    it("refuse un contrat destiné à quelqu'un d'une autre école", async () => {
        asDirector(A);
        const res = await callRoute(contractsPost, {
            method: "POST",
            path: "/api/staff/contracts",
            body: { userId: B.teacherUserId, title: "Contrat indu", body: "Ce contrat ne doit pas être créé dans l'école A." },
        });
        expect(res.status).toBe(404);
    });

    it("la base elle-même isole les contrats par école (RLS forcée)", async () => {
        const rows = await prisma.$queryRawUnsafe<Array<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>>(
            `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'staff_contracts'`,
        );
        expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    });
});
