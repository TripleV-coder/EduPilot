import { beforeAll, describe, expect, it } from "vitest";
import type { Session } from "next-auth";
import ownerDb from "./owner-db";
import { actAs, callRoute, createSchool, sessionFor, uniqueCode } from "./helpers";
import { POST as transfer } from "@/app/api/students/[id]/transfer/route";

/**
 * Transfert inter-sites (2026-11-30, revue du même jour) : même réseau
 * obligatoire, fiche ET compte de l'élève basculés (sinon l'école d'accueil ne
 * le voyait pas), refus tant que de l'argent est en route vers l'école d'origine.
 */
let orgSource: string;
let orgTarget: string;
let outsider: string;
let targetClass: string;
let outsiderClass: string;
let networkAdmin: Session;

const email = (who: string) => `${uniqueCode(who)}@integration.test`.toLowerCase();

async function schoolIn(prefix: string, organizationId: string | null) {
    const school = await createSchool(prefix);
    if (organizationId) await ownerDb.school.update({ where: { id: school.id }, data: { organizationId } });
    await ownerDb.academicYear.create({
        data: { schoolId: school.id, name: uniqueCode("AN"), startDate: new Date("2026-09-01"), endDate: new Date("2027-07-31"), isCurrent: true },
    });
    return school.id;
}

async function classIn(schoolId: string) {
    // Code unique par école : plusieurs élèves du test dans la même école
    const level = await ownerDb.classLevel.create({ data: { schoolId, name: "6e", code: uniqueCode("6EME"), level: "SECONDARY_COLLEGE", sequence: 7 } });
    return (await ownerDb.class.create({ data: { schoolId, classLevelId: level.id, name: uniqueCode("6A") } })).id;
}

async function enrolledStudent(schoolId: string) {
    const user = await ownerDb.user.create({ data: { email: email("eleve"), password: "x", firstName: "Koffi", lastName: "Agbo", role: "STUDENT", schoolId } });
    const profile = await ownerDb.studentProfile.create({ data: { userId: user.id, schoolId, matricule: uniqueCode("MAT") } });
    const klass = await classIn(schoolId);
    const year = await ownerDb.academicYear.findFirstOrThrow({ where: { schoolId, isCurrent: true } });
    await ownerDb.enrollment.create({ data: { studentId: profile.id, classId: klass, academicYearId: year.id, status: "ACTIVE" } });
    return { profileId: profile.id, userId: user.id };
}

const post = (studentId: string, targetSchoolId: string, targetClassId: string) =>
    callRoute(transfer, {
        method: "POST",
        path: `/api/students/${studentId}/transfer`,
        params: { id: studentId },
        body: { targetSchoolId, targetClassId, reason: "Affectation après CEP" },
    });

beforeAll(async () => {
    const organization = await ownerDb.organization.create({ data: { name: "Réseau test", code: uniqueCode("ORG") } });
    orgSource = await schoolIn("IT-TR-SRC", organization.id);
    orgTarget = await schoolIn("IT-TR-DST", organization.id);
    outsider = await schoolIn("IT-TR-OUT", null);
    targetClass = await classIn(orgTarget);
    outsiderClass = await classIn(outsider);
    const admin = await ownerDb.user.create({
        data: { email: email("reseau"), password: "x", firstName: "Chef", lastName: "Réseau", role: "NETWORK_ADMIN", schoolId: orgSource },
    });
    const base = sessionFor("NETWORK_ADMIN", orgSource, admin.id);
    networkAdmin = { ...base, user: { ...base.user, accessibleSchoolIds: [orgSource, orgTarget, outsider] } };
}, 120_000);

describe("POST /api/students/[id]/transfer", () => {
    it("bascule la fiche ET le compte de l'élève, clôture l'ancienne inscription", async () => {
        const { profileId, userId } = await enrolledStudent(orgSource);
        actAs(networkAdmin);
        const res = await post(profileId, orgTarget, targetClass);
        expect(res.status).toBe(200);

        expect((await ownerDb.studentProfile.findUniqueOrThrow({ where: { id: profileId } })).schoolId).toBe(orgTarget);
        expect((await ownerDb.user.findUniqueOrThrow({ where: { id: userId } })).schoolId).toBe(orgTarget);
        const enrollments = await ownerDb.enrollment.findMany({ where: { studentId: profileId }, select: { status: true, classId: true } });
        expect(enrollments).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ status: "TRANSFERRED" }),
                expect.objectContaining({ status: "ACTIVE", classId: targetClass }),
            ]),
        );
    });

    it("refuse un établissement hors du réseau, même accessible", async () => {
        const { profileId } = await enrolledStudent(orgSource);
        actAs(networkAdmin);
        const res = await post(profileId, outsider, outsiderClass);
        expect(res.status).toBe(400);
        expect((await ownerDb.studentProfile.findUniqueOrThrow({ where: { id: profileId } })).schoolId).toBe(orgSource);
    });

    it("refuse tant qu'un paiement en ligne vers l'école d'origine est en attente", async () => {
        const { profileId } = await enrolledStudent(orgSource);
        const fee = await ownerDb.fee.create({ data: { schoolId: orgSource, name: "Scolarité", amount: 150_000 } });
        await ownerDb.payment.create({
            data: { studentId: profileId, feeId: fee.id, amount: 50_000, method: "MOBILE_MONEY_MTN", status: "PENDING", provider: "FEDAPAY", reference: uniqueCode("PAY") },
        });
        actAs(networkAdmin);
        const res = await post(profileId, orgTarget, targetClass);
        expect(res.status).toBe(409);
        expect((await ownerDb.studentProfile.findUniqueOrThrow({ where: { id: profileId } })).schoolId).toBe(orgSource);
    });

    it("l'administrateur d'une seule école ne transfère pas vers une école qu'il ne gère pas", async () => {
        const { profileId } = await enrolledStudent(orgSource);
        const adminA = await ownerDb.user.create({
            data: { email: email("admin"), password: "x", firstName: "Admin", lastName: "Source", role: "SCHOOL_ADMIN", schoolId: orgSource },
        });
        actAs(sessionFor("SCHOOL_ADMIN", orgSource, adminA.id));
        const res = await post(profileId, orgTarget, targetClass);
        expect(res.status).toBe(403);
    });
});
