/**
 * Les réponses de l'API qui incluent un compte n'emportent jamais ses secrets (empreinte du mot de passe,
 * secret et codes de secours 2FA). Relevé par la revue de sécurité de la phase 10 : la création d'un dossier
 * d'orientation renvoyait la ligne `users` complète de l'élève.
 */
import { beforeAll, describe, expect, it } from "vitest";
import prisma from "./owner-db";
import { actAs, callRoute, sessionFor, uniqueCode } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";
import { POST as orientationPost } from "@/app/api/orientation/route";
import { ALL_MODULE_IDS } from "@/lib/modules/catalog";

let g: TenantGraph;

beforeAll(async () => {
    g = await seedTenantGraph("secrets");
    // L'orientation est un module optionnel
    await prisma.school.update({ where: { id: g.schoolId }, data: { enabledModules: [...ALL_MODULE_IDS] } });
});

describe("aucun secret de compte dans les réponses", () => {
    it("création d'un dossier d'orientation : l'élève renvoyé n'a ni mot de passe ni secret 2FA", async () => {
        const user = await prisma.user.create({
            data: {
                email: `${uniqueCode("eleve")}@example.test`.toLowerCase(),
                password: "$2b$12$empreinte-qui-ne-doit-jamais-sortir",
                twoFactorSecret: "SECRET2FA",
                twoFactorBackupCodes: ["code-de-secours"],
                firstName: "Sena",
                lastName: "Houngbo",
                role: "STUDENT",
                schoolId: g.schoolId,
            },
        });
        const student = await prisma.studentProfile.create({ data: { userId: user.id, schoolId: g.schoolId, matricule: uniqueCode("MAT") } });

        actAs(sessionFor("DIRECTOR", g.schoolId, g.adminId));
        const res = await callRoute(orientationPost, {
            method: "POST",
            path: "/api/orientation",
            body: { studentId: student.id, academicYearId: g.ids.year, classLevelId: g.ids.classLevel },
        });
        expect(res.status).toBe(201);
        const body = res.body as { student?: { user?: Record<string, unknown> } };
        expect(body.student?.user?.firstName).toBe("Sena");
        expect(body.student?.user).not.toHaveProperty("password");
        expect(body.student?.user).not.toHaveProperty("twoFactorSecret");
        expect(body.student?.user).not.toHaveProperty("twoFactorBackupCodes");
        expect(JSON.stringify(body)).not.toContain("SECRET2FA");
    });
});
