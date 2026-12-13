import { beforeAll, describe, expect, it, vi } from "vitest";

// Console root : l'e-mail de la session doit figurer dans ROOT_USER_EMAILS, lu au
// chargement de lib/security/root-access — défini avant l'import des routes.
vi.hoisted(() => {
    process.env.ROOT_USER_EMAILS = "super_admin@integration.test";
});

import type { Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import type { UserRole } from "@prisma/client";
import prisma from "./owner-db";
import { actAs, callRoute, createSchool, sessionFor, uniqueCode } from "./helpers";
import { authConfig } from "@/lib/auth/config";
import { FINANCE_SCOPE_AUDIT_ACTION } from "@/lib/finance/finance-scope";
import { PLATFORM_SCOPE_DENIED } from "@/lib/security/platform-scope";
import { GET as listFinancePayments, POST as createFinancePayment } from "@/app/api/finance/payments/route";
import { GET as listPayments } from "@/app/api/payments/route";
import { GET as listPlans } from "@/app/api/payment-plans/route";
import { GET as reconcileList, POST as reconcile } from "@/app/api/payments/reconcile/route";
import { GET as financeExport } from "@/app/api/finance/export/route";
import { GET as accountingExport } from "@/app/api/accounting/export/route";
import { GET as financeDashboard } from "@/app/api/finance/dashboard/route";
import { GET as financeStats } from "@/app/api/finance/stats/route";
import { GET as biBoard } from "@/app/api/analytics/bi/route";
import { GET as listFees, POST as createFee } from "@/app/api/fees/route";
import { PATCH as patchPayment } from "@/app/api/payments/[id]/route";
import { GET as rootFinanceSummary } from "@/app/api/root/finance/summary/route";

/**
 * S6 (2026-10-18) — vues financières du super-administrateur.
 *
 * Le super-admin n'a pas d'école propre. Sans sélection, plusieurs routes lui
 * renvoyaient les paiements, échéanciers et écritures de TOUS les
 * établissements mélangés (et le tableau BI, des indicateurs à zéro présentés
 * comme réels) ; un identifiant d'école arbitraire était accepté sans
 * vérification ; une école sélectionnée pouvait être contournée dans une
 * requête. Deux écoles (ALPHA, BRAVO), chacune avec un élève, un frais et un
 * paiement validé ; les routes sont appelées pour de vrai sur PostgreSQL, et
 * les jetons passent par les vrais callbacks Auth.js.
 *
 * SEC-04 tranche B (2026-12-13) : la sélection d'école du super-admin est
 * supprimée. Il est refusé (403) sur toutes ces routes, avec ou sans école
 * dans sa session, et chaque refus est journalisé ; seule la console racine
 * garde une vue plateforme agrégée.
 */
let A: string;
let B: string;
let rootUserId: string;
let accountantA: string;
const pay = {} as Record<"A" | "B", { student: string; fee: string; payment: string }>;

const ROOT_EMAIL = "super_admin@integration.test";
const as = (role: UserRole, active: string | null, userId: string, accessible: string[] = active ? [active] : []): Session => {
    const base = sessionFor(role, active, userId);
    return { ...base, user: { ...base.user, email: role === "SUPER_ADMIN" ? ROOT_EMAIL : base.user.email, accessibleSchoolIds: accessible } };
};
const root = (active: string | null) => as("SUPER_ADMIN", active, rootUserId);
const text = (body: unknown) => (typeof body === "string" ? body : JSON.stringify(body));
const jwt = (args: Record<string, unknown>) => authConfig.callbacks!.jwt!(args as never) as Promise<JWT>;
const rootToken = (userId: string, schoolId: string | null) =>
    ({ id: userId, role: "SUPER_ADMIN", schoolId, iat: Math.floor(Date.now() / 1000) - 60 }) as JWT;

async function schoolWithPayment(label: "ALPHA" | "BRAVO") {
    const school = await createSchool(`S6-${label}`);
    const user = await prisma.user.create({
        data: { email: `${uniqueCode("s6-eleve")}@integration.test`, password: "x", firstName: "Eleve", lastName: `${label}S6`, role: "STUDENT", schoolId: school.id },
    });
    const student = await prisma.studentProfile.create({ data: { userId: user.id, matricule: uniqueCode("S6"), schoolId: school.id } });
    const fee = await prisma.fee.create({ data: { schoolId: school.id, name: `Frais-${label}-S6`, amount: 50000 } });
    const payment = await prisma.payment.create({
        data: { studentId: student.id, feeId: fee.id, amount: 10000, method: "CASH", status: "VERIFIED", reference: uniqueCode(`REF-${label}`), paidAt: new Date() },
    });
    return { schoolId: school.id, student: student.id, fee: fee.id, payment: payment.id };
}

beforeAll(async () => {
    const a = await schoolWithPayment("ALPHA");
    const b = await schoolWithPayment("BRAVO");
    A = a.schoolId;
    B = b.schoolId;
    pay.A = a;
    pay.B = b;
    rootUserId = (await prisma.user.create({
        data: { email: `${uniqueCode("s6-root")}@integration.test`, password: "x", firstName: "Root", lastName: "S6", role: "SUPER_ADMIN" },
    })).id;
    accountantA = (await prisma.user.create({
        data: { email: `${uniqueCode("s6-compta")}@integration.test`, password: "x", firstName: "Compta", lastName: "S6", role: "ACCOUNTANT", schoolId: A },
    })).id;
});

describe("1-6. Le super-admin n'ouvre aucune finance d'école (SEC-04 tranche B)", () => {
    const READS = [
        [listFinancePayments, "/api/finance/payments"],
        [listPayments, "/api/payments"],
        [reconcileList, "/api/payments/reconcile"],
        [listPlans, "/api/payment-plans"],
        [financeDashboard, "/api/finance/dashboard"],
        [financeStats, "/api/finance/stats"],
        [biBoard, "/api/analytics/bi"],
        [listFees, "/api/fees"],
        [financeExport, "/api/finance/export"],
        [accountingExport, "/api/accounting/export"],
    ] as const;

    it("lectures et exports : 403 sans aucun paiement, sans école, avec une école dans la session, ou en la désignant", async () => {
        for (const active of [null, A]) {
            actAs(root(active));
            for (const [handler, path] of READS) {
                for (const query of ["", `?schoolId=${A}`, `?schoolId=${B}`]) {
                    const res = await callRoute(handler, { path: path + query });
                    expect(res.status, path + query).toBe(403);
                    expect(text(res.body), path).not.toContain(pay.A.payment);
                    expect(text(res.body), path).not.toContain(pay.B.payment);
                }
            }
        }
    });

    it("écritures (frais, paiement, rapprochement, modification) : 403, rien d'écrit", async () => {
        const feesBefore = await prisma.fee.count({ where: { schoolId: { in: [A, B] } } });
        const paymentsBefore = await prisma.payment.count({ where: { fee: { schoolId: { in: [A, B] } } } });
        for (const active of [null, A]) {
            actAs(root(active));
            expect((await callRoute(createFee, { method: "POST", path: "/api/fees", body: { name: "Intrus", amount: 1000, schoolId: A } })).status).toBe(403);
            expect((await callRoute(createFinancePayment, { method: "POST", path: "/api/finance/payments", body: { studentId: pay.A.student, feeId: pay.A.fee, amount: 1000, method: "CASH" } })).status).toBe(403);
            expect((await callRoute(reconcile, { method: "POST", path: "/api/payments/reconcile", body: { reconcileAllVerified: true, schoolId: A } })).status).toBe(403);
            expect((await callRoute(patchPayment, { method: "PATCH", path: `/api/payments/${pay.A.payment}`, params: { id: pay.A.payment }, body: { notes: "x" } })).status).toBe(403);
        }
        expect(await prisma.fee.count({ where: { schoolId: { in: [A, B] } } })).toBe(feesBefore);
        expect(await prisma.payment.count({ where: { fee: { schoolId: { in: [A, B] } } } })).toBe(paymentsBefore);
        const reconciled = await prisma.payment.findUniqueOrThrow({ where: { id: pay.A.payment }, select: { reconciledAt: true } });
        expect(reconciled.reconciledAt).toBeNull();
    });

    it("changement d'école par le vrai callback : le jeton reste sans école", async () => {
        const after = await jwt({ token: rootToken(rootUserId, null), trigger: "update", session: { schoolId: A } });
        expect(after.schoolId).toBeNull();
    });
});





describe("7. Agrégation explicitement globale", () => {
    it("console racine : vue plateforme identifiée comme telle, sans nom d'élève, tracée", async () => {
        actAs(root(null));
        const res = await callRoute(rootFinanceSummary, { path: "/api/root/finance/summary" });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ scope: "PLATFORM" });
        expect(text(res.body)).not.toContain("ALPHAS6");
        expect(text(res.body)).not.toContain("BRAVOS6");
        expect(await prisma.auditLog.count({ where: { userId: rootUserId, action: "FINANCE_GLOBAL_VIEW" } })).toBeGreaterThanOrEqual(1);
    });

    it("refusée à tout autre rôle (comptable) : pas de contournement par la vue globale", async () => {
        actAs(as("ACCOUNTANT", A, accountantA));
        const res = await callRoute(rootFinanceSummary, { path: "/api/root/finance/summary" });
        expect(res.status).toBe(403);
    });
});


describe("10. Utilisateur sans droit sur l'autre école", () => {
    it("comptable de A : lecture, export et écriture sur B refusés ; son école A intacte", async () => {
        actAs(as("ACCOUNTANT", A, accountantA));
        for (const [handler, path] of [
            [listFinancePayments, `/api/finance/payments?schoolId=${B}`],
            [financeExport, `/api/finance/export?schoolId=${B}`],
            [accountingExport, `/api/accounting/export?schoolId=${B}`],
        ] as const) {
            const res = await callRoute(handler, { path });
            expect(res.status, path).toBe(403);
            expect(text(res.body), path).not.toContain(pay.B.payment);
        }
        const fees = await prisma.fee.count({ where: { schoolId: B } });
        expect((await callRoute(createFee, { method: "POST", path: "/api/fees", body: { name: "Compta S6", amount: 1000, schoolId: B } })).status).toBe(403);
        expect(await prisma.fee.count({ where: { schoolId: B } })).toBe(fees);

        // Périmètre légitime inchangé (règle I)
        const own = await callRoute(listFinancePayments, { path: "/api/finance/payments" });
        expect(own.status).toBe(200);
        expect(text(own.body)).toContain(pay.A.payment);
    });
});

describe("12. Traçabilité", () => {
    it("refus du super-admin journalisés : opération, résultat, motif — sans école, montant ni secret", async () => {
        const rows = await prisma.auditLog.findMany({ where: { userId: rootUserId, action: { in: [FINANCE_SCOPE_AUDIT_ACTION, PLATFORM_SCOPE_DENIED] } } });
        const values = rows.map((r) => r.newValues as Record<string, unknown>);
        expect(rows.length).toBeGreaterThan(0);
        expect(values.some((v) => String(v.operation).includes("/api/finance/payments"))).toBe(true);
        expect(values.every((v) => v.outcome === "DENIED" && v.reason === "PLATFORM_OPERATOR")).toBe(true);
        for (const v of values) expect(text(v)).not.toMatch(/amount|montant|password|token|10000|50000/i);
        rows.forEach((r) => expect(r.schoolId).toBeNull());
    });

    it("un comptable dans son périmètre ne génère pas d'entrée (pas de bruit pour l'usage normal)", async () => {
        expect(await prisma.auditLog.count({ where: { userId: accountantA, action: FINANCE_SCOPE_AUDIT_ACTION } })).toBe(0);
    });
});
