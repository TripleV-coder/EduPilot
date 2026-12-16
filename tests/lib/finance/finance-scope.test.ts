import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Session } from "next-auth";

vi.mock("@/lib/prisma", () => ({ default: { school: { findUnique: vi.fn() } } }));
vi.mock("@/lib/security/audit-log", () => ({ createAuditLog: vi.fn() }));

import prisma from "@/lib/prisma";
import { createAuditLog } from "@/lib/security/audit-log";
import { FINANCE_SCOPE_AUDIT_ACTION, resolveFinanceSchool, superAdminTargetOutOfScope } from "@/lib/finance/finance-scope";

/** S6 : choix et contrôle de l'école d'une opération financière. */
const session = (role: string, schoolId: string | null, accessible: string[] = schoolId ? [schoolId] : []) =>
    ({ user: { id: "u1", role, schoolId, accessibleSchoolIds: accessible } }) as unknown as Session;
const schoolFind = vi.mocked(prisma.school.findUnique);
const body = async (r: { ok: false; response: Response } | { ok: true }) => ("response" in r ? r.response.json() : null);

beforeEach(() => {
    vi.clearAllMocks();
    schoolFind.mockImplementation((async ({ where }: { where: { id: string } }) => (where.id.startsWith("known") ? { id: where.id } : null)) as never);
});

describe("resolveFinanceSchool — super-admin (opérateur de la plateforme, SEC-04 tranche B)", () => {
    it("toujours refusé (403 PLATFORM_OPERATOR), avec ou sans école active ou demandée ; refus journalisé sans école", async () => {
        for (const [active, requested] of [[null, null], ["known-a", null], [null, "known-b"], ["known-a", "known-b"]] as const) {
            vi.clearAllMocks();
            const r = await resolveFinanceSchool(session("SUPER_ADMIN", active), requested, "payments:list");
            expect(r.ok).toBe(false);
            if (!r.ok) expect(r.response.status).toBe(403);
            expect(await body(r)).toMatchObject({ code: "PLATFORM_OPERATOR" });
            expect(schoolFind).not.toHaveBeenCalled();
            expect(createAuditLog).toHaveBeenCalledWith(expect.objectContaining({
                action: FINANCE_SCOPE_AUDIT_ACTION, schoolId: null,
                newValues: { operation: "payments:list", outcome: "DENIED", reason: "PLATFORM_OPERATOR" }, severity: "WARNING",
            }));
        }
    });
});

describe("resolveFinanceSchool — autres rôles (périmètre inchangé, pas de journal)", () => {
    it("école active par défaut, école accessible demandée acceptée", async () => {
        expect(await resolveFinanceSchool(session("ACCOUNTANT", "a", ["a", "b"]), null, "t")).toEqual({ ok: true, schoolId: "a" });
        expect(await resolveFinanceSchool(session("ACCOUNTANT", "a", ["a", "b"]), "b", "t")).toEqual({ ok: true, schoolId: "b" });
        expect(createAuditLog).not.toHaveBeenCalled();
    });

    it("école hors périmètre : 403 ; compte sans école : 403", async () => {
        const out = await resolveFinanceSchool(session("ACCOUNTANT", "a"), "b", "t");
        expect(await body(out)).toMatchObject({ code: "SCHOOL_FORBIDDEN" });
        const orphan = await resolveFinanceSchool(session("ACCOUNTANT", null), null, "t");
        expect(await body(orphan)).toMatchObject({ code: "NO_SCHOOL" });
    });
});

describe("superAdminTargetOutOfScope", () => {
    it("autres rôles : jamais concernés", async () => {
        expect(await superAdminTargetOutOfScope(session("ACCOUNTANT", "a"), "b", "t")).toBeNull();
    });

    it("super-admin : tout élément d'école refusé (403), même celui de l'école où il serait rattaché", async () => {
        expect((await superAdminTargetOutOfScope(session("SUPER_ADMIN", "known-a"), "known-a", "t"))?.status).toBe(403);
        expect((await superAdminTargetOutOfScope(session("SUPER_ADMIN", null), "known-b", "t"))?.status).toBe(403);
    });

});
