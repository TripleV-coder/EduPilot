import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Session } from "next-auth";
import prisma from "./owner-db";
import appDb from "@/lib/prisma";
import { runWithDbContext, tenantContext } from "@/lib/db/db-context";
import { uniqueCode } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";
import { saveEmecefSettings, loadActiveEmecefCredentials, disableEmecef, publicSettingsView } from "@/lib/finance/emecef/settings";
import { issueEmecefInvoice, requeueUnissuedInvoices, retryEmecefInvoice } from "@/lib/finance/emecef/service";
import { JOB_HANDLERS } from "@/lib/jobs/handlers";
import { PermanentJobError } from "@/lib/jobs/queue";

/**
 * Facture normalisée e-MECeF (ADR-0015) sur un vrai PostgreSQL. L'API de la DGI
 * n'est JAMAIS appelée : `fetch` est simulé et enregistre chaque requête (jeton
 * utilisé, adresse, corps). Les jetons sont synthétiques.
 */
const IFU_A = "3201234567890";
const IFU_B = "3209876543210";
const TOKEN_A = "entete-a.charge-a.signature-a-9f3k";
const TOKEN_B = "entete-b.charge-b.signature-b-7m2q";

let A: TenantGraph;
let B: TenantGraph;
let C: TenantGraph; // école sans raccordement
let feeA: string;
let feeB: string;
let feeC: string;

const sessionOf = (graph: TenantGraph): Session =>
    ({ user: { id: graph.adminId, role: "DIRECTOR", schoolId: graph.schoolId }, expires: "2099-01-01" }) as unknown as Session;
const inSchool = <T>(schoolId: string, fn: () => T) => runWithDbContext(tenantContext([schoolId]), fn);

// ── DGI simulée ──
type Call = { url: string; method: string; auth: string | null; body: Record<string, unknown> | null };
const calls: Call[] = [];
let mode: "ok" | "down" | "confirm-down" | "unauthorized" | "rejected" = "ok";
let uidSeq = 0;
const dgi = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, auth: new Headers(init?.headers).get("authorization"), body: init?.body ? JSON.parse(String(init.body)) : null });
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (mode === "down") throw new TypeError("fetch failed");
    if (mode === "unauthorized") return json({ message: "Unauthorized" }, 401);
    if (mode === "rejected") return json({ errorDesc: "Données invalides" }, 400);
    if (url.endsWith("/invoice") && method === "POST") return json({ uid: `uid-${++uidSeq}` });
    if (url.endsWith("/confirm")) {
        if (mode === "confirm-down") return json({}, 503);
        const uid = url.split("/").slice(-2, -1)[0];
        return json({ codeMECeFDGI: `CODE-${uid}`, nim: "NIM-TEST-01", counters: `${uidSeq}/${uidSeq} FV`, dateTime: "07/12/2026 09:00:00", qrCode: `QR;${uid}` });
    }
    return json({}, 404);
}) as unknown as typeof fetch;
const createCalls = () => calls.filter((c) => c.method === "POST" && c.url.endsWith("/invoice"));
const confirmCalls = () => calls.filter((c) => c.url.endsWith("/confirm"));

const pay = (graph: TenantGraph, feeId: string, status: "VERIFIED" | "PENDING" = "VERIFIED", amount = 25000, extra: object = {}) =>
    prisma.payment.create({
        data: { studentId: graph.ids.student, feeId, amount, method: "CASH", status, paidAt: new Date(), reference: uniqueCode("EMC"), ...extra },
        select: { id: true, receiptNumber: true },
    });
const invoiceOf = (paymentId: string) => prisma.emecefInvoice.findUnique({ where: { paymentId } });
const jobsFor = (invoiceId: string) =>
    prisma.backgroundJob.findMany({ where: { type: "emecef.issue", payload: { path: ["invoiceId"], equals: invoiceId } } });

async function activate(graph: TenantGraph, ifu: string, token: string) {
    await inSchool(graph.schoolId, () => saveEmecefSettings(sessionOf(graph), graph.schoolId, { ifu, token, taxGroup: "A" }));
}

beforeAll(async () => {
    [A, B, C] = [await seedTenantGraph("EMC-A"), await seedTenantGraph("EMC-B"), await seedTenantGraph("EMC-C")];
    const feeOf = async (g: TenantGraph) => (await prisma.fee.findFirstOrThrow({ where: { schoolId: g.schoolId }, select: { id: true } })).id;
    [feeA, feeB, feeC] = [await feeOf(A), await feeOf(B), await feeOf(C)];
});

describe("raccordement désactivé tant qu'aucun jeton n'est saisi", () => {
    it("école sans jeton : un paiement validé ne demande aucune facture et n'appelle pas la DGI", async () => {
        calls.length = 0;
        const paid = await pay(C, feeC);
        expect(paid.receiptNumber).toBeTruthy();
        expect(await invoiceOf(paid.id)).toBeNull();
        expect(await prisma.backgroundJob.count({ where: { type: "emecef.issue", schoolId: C.schoolId } })).toBe(0);
        expect(calls).toHaveLength(0);
        await expect(inSchool(C.schoolId, () => loadActiveEmecefCredentials(appDb, C.schoolId))).resolves.toEqual({ ok: false, reason: "NOT_CONFIGURED" });
    });

    it("un paiement antérieur au jeton n'est pas facturé rétroactivement", async () => {
        const before = await pay(A, feeA);
        await activate(A, IFU_A, TOKEN_A);
        expect(await invoiceOf(before.id)).toBeNull();
    });

    it("jeton expiré ou raccordement désactivé : aucune facture demandée", async () => {
        const D = await seedTenantGraph("EMC-D");
        const feeD = (await prisma.fee.findFirstOrThrow({ where: { schoolId: D.schoolId }, select: { id: true } })).id;
        const expired = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 3600 })).toString("base64url");
        await activate(D, IFU_A, `e.${expired}.s-expire`);
        const p1 = await pay(D, feeD);
        expect(await invoiceOf(p1.id)).toBeNull();
        await expect(inSchool(D.schoolId, () => loadActiveEmecefCredentials(appDb, D.schoolId))).resolves.toEqual({ ok: false, reason: "EXPIRED" });

        const future = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url");
        await activate(D, IFU_A, `e.${future}.s-valide`);
        const p2 = await pay(D, feeD);
        expect(await invoiceOf(p2.id)).not.toBeNull();

        await inSchool(D.schoolId, () => disableEmecef(sessionOf(D), D.schoolId));
        const p3 = await pay(D, feeD);
        expect(await invoiceOf(p3.id)).toBeNull();
    });
});

describe("validation d'un paiement : la facture est demandée", () => {
    it("paiement validé : facture « à émettre » et tâche de fond créées dans la transaction ; en attente : rien", async () => {
        const pending = await pay(A, feeA, "PENDING");
        expect(await invoiceOf(pending.id)).toBeNull();

        const paid = await pay(A, feeA);
        const invoice = await invoiceOf(paid.id);
        expect(invoice).toMatchObject({ schoolId: A.schoolId, type: "FV", status: "TO_ISSUE", codeMecef: null });
        expect(await jobsFor(invoice!.id)).toHaveLength(1);

        // La validation d'un paiement en attente (webhook, rapprochement) la demande aussi
        await prisma.payment.update({ where: { id: pending.id }, data: { status: "VERIFIED" } });
        expect((await invoiceOf(pending.id))?.status).toBe("TO_ISSUE");
    });

    it("émission : jeton et IFU de l'école, montant payé, puis code, NIM, compteurs, QR enregistrés", async () => {
        calls.length = 0;
        mode = "ok";
        const paid = await pay(A, feeA, "VERIFIED", 40000);
        const invoice = (await invoiceOf(paid.id))!;

        const outcome = await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }));
        expect(outcome).toEqual({ status: "issued" });

        const done = (await invoiceOf(paid.id))!;
        expect(done).toMatchObject({ status: "ISSUED", nim: "NIM-TEST-01", dgiDateTime: "07/12/2026 09:00:00" });
        expect(done.codeMecef).toMatch(/^CODE-uid-/);
        expect(done.qrCode).toMatch(/^QR;uid-/);
        expect(done.counters).toMatch(/FV$/);
        expect(done.issuedAt).toBeInstanceOf(Date);

        expect(calls).toHaveLength(2);
        expect(calls.every((c) => c.auth === `Bearer ${TOKEN_A}`)).toBe(true);
        expect(calls[0].body).toMatchObject({ ifu: IFU_A, type: "FV", items: [{ price: 40000, quantity: 1, taxGroup: "A" }], payment: [{ name: "ESPECES", amount: 40000 }] });

        const attempts = await prisma.emecefAttempt.findMany({ where: { invoiceId: invoice.id }, orderBy: { createdAt: "asc" } });
        expect(attempts.map((a) => [a.step, a.outcome])).toEqual([["CREATE", "OK"], ["CONFIRM", "OK"]]);
        expect(JSON.stringify(attempts)).not.toContain(TOKEN_A);
    });
});

describe("DGI injoignable : l'encaissement n'est jamais bloqué", () => {
    it("paiement validé et reçu numéroté ; facture « à émettre » ; relance, puis émission quand la DGI revient", async () => {
        calls.length = 0;
        mode = "down";
        const paid = await pay(A, feeA);
        expect(paid.receiptNumber).toBeTruthy();
        const invoice = (await invoiceOf(paid.id))!;

        const first = await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }));
        expect(first).toMatchObject({ status: "retry" });
        const waiting = (await invoiceOf(paid.id))!;
        expect(waiting).toMatchObject({ status: "TO_ISSUE", attempts: 1, dgiUid: null });
        expect(waiting.lastError).toMatch(/injoignable/i);
        expect(waiting.lockedAt).toBeNull();
        expect((await prisma.payment.findUniqueOrThrow({ where: { id: paid.id } })).status).toBe("VERIFIED");

        mode = "ok";
        const second = await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }));
        expect(second).toEqual({ status: "issued" });
        expect((await invoiceOf(paid.id))).toMatchObject({ status: "ISSUED", attempts: 2, lastError: null });
        const outcomes = (await prisma.emecefAttempt.findMany({ where: { invoiceId: invoice.id }, orderBy: { createdAt: "asc" } })).map((a) => a.outcome);
        expect(outcomes).toEqual(["TRANSIENT", "OK", "OK"]);
    });

    it("création faite mais confirmation en échec : la reprise confirme sans recréer la facture", async () => {
        calls.length = 0;
        mode = "confirm-down";
        const paid = await pay(A, feeA);
        const invoice = (await invoiceOf(paid.id))!;

        const first = await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }));
        expect(first).toMatchObject({ status: "retry" });
        const mid = (await invoiceOf(paid.id))!;
        expect(mid.status).toBe("AWAITING_CONFIRMATION");
        expect(mid.dgiUid).toMatch(/^uid-/);

        mode = "ok";
        await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }));
        expect(createCalls()).toHaveLength(1);
        expect(confirmCalls()).toHaveLength(2);
        expect((await invoiceOf(paid.id))?.status).toBe("ISSUED");
    });

    it("la tâche de fond relance (erreur transitoire), abandonne seulement si le jeton est refusé", async () => {
        const handler = JOB_HANDLERS["emecef.issue"];
        const stub = vi.spyOn(globalThis, "fetch");
        try {
            mode = "down";
            stub.mockImplementation(dgi);
            const paid = await pay(A, feeA);
            const invoice = (await invoiceOf(paid.id))!;
            await expect(inSchool(A.schoolId, () => handler({ invoiceId: invoice.id, schoolId: A.schoolId }))).rejects.toThrow(/injoignable/i);

            mode = "unauthorized";
            await expect(inSchool(A.schoolId, () => handler({ invoiceId: invoice.id, schoolId: A.schoolId }))).rejects.toBeInstanceOf(PermanentJobError);
            const refused = (await invoiceOf(paid.id))!;
            expect(refused.status).toBe("TO_ISSUE");
            expect(refused.lastError).toMatch(/jeton/i);

            mode = "ok";
            await inSchool(A.schoolId, () => handler({ invoiceId: invoice.id, schoolId: A.schoolId }));
            expect((await invoiceOf(paid.id))?.status).toBe("ISSUED");
        } finally {
            stub.mockRestore();
        }
    });

    it("refus de la DGI (données invalides) : REJECTED, visible, relançable à la main", async () => {
        mode = "rejected";
        const paid = await pay(A, feeA);
        const invoice = (await invoiceOf(paid.id))!;
        const outcome = await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }));
        expect(outcome).toMatchObject({ status: "blocked", reason: "rejected" });
        expect((await invoiceOf(paid.id))).toMatchObject({ status: "REJECTED" });
        expect((await invoiceOf(paid.id))!.lastError).toMatch(/Données invalides/);

        mode = "ok";
        await inSchool(A.schoolId, () => retryEmecefInvoice(invoice.id));
        expect((await invoiceOf(paid.id))?.status).toBe("TO_ISSUE");
        expect(await jobsFor(invoice.id)).not.toHaveLength(0);
        await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }));
        expect((await invoiceOf(paid.id))?.status).toBe("ISSUED");
    });

    it("le balayage relance les factures « à émettre » sans tâche en attente", async () => {
        const paid = await pay(A, feeA);
        const invoice = (await invoiceOf(paid.id))!;
        await prisma.backgroundJob.deleteMany({ where: { type: "emecef.issue", payload: { path: ["invoiceId"], equals: invoice.id } } });
        // Récente : laissée en paix ; ancienne : relancée une seule fois
        expect(await requeueUnissuedInvoices(new Date(Date.now() + 3 * 60 * 60 * 1000))).toBeGreaterThanOrEqual(1);
        expect(await jobsFor(invoice.id)).toHaveLength(1);
        await requeueUnissuedInvoices(new Date(Date.now() + 3 * 60 * 60 * 1000));
        expect(await jobsFor(invoice.id)).toHaveLength(1);
    });
});

describe("jamais deux factures normalisées pour un paiement", () => {
    it("rapprochement, double validation et émissions simultanées : une seule facture, une seule création chez la DGI", async () => {
        calls.length = 0;
        mode = "ok";
        const paid = await pay(A, feeA);
        await prisma.payment.update({ where: { id: paid.id }, data: { status: "RECONCILED" } });
        await prisma.payment.update({ where: { id: paid.id }, data: { notes: "relu" } });
        expect(await prisma.emecefInvoice.count({ where: { paymentId: paid.id } })).toBe(1);
        const invoice = (await invoiceOf(paid.id))!;
        expect(await jobsFor(invoice.id)).toHaveLength(1);

        const outcomes = await Promise.all([1, 2, 3].map(() => inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }))));
        expect(outcomes.filter((o) => o.status === "issued")).toHaveLength(1);
        expect(createCalls()).toHaveLength(1);

        // Déjà confirmée : aucune nouvelle requête
        const before = calls.length;
        expect(await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }))).toEqual({ status: "already-issued" });
        expect(calls).toHaveLength(before);

        // Une seconde ligne pour le même paiement est refusée par la base
        await expect(
            prisma.emecefInvoice.create({ data: { schoolId: A.schoolId, paymentId: paid.id, type: "FV" } }),
        ).rejects.toThrow();
    });

    it("une facture confirmée est définitive : code non modifiable, non supprimable", async () => {
        const paid = await pay(A, feeA);
        const invoice = (await invoiceOf(paid.id))!;
        await inSchool(A.schoolId, () => issueEmecefInvoice(invoice.id, { fetchImpl: dgi }));
        await expect(prisma.emecefInvoice.update({ where: { id: invoice.id }, data: { codeMecef: "AUTRE" } })).rejects.toThrow(/définitive/);
        await expect(prisma.emecefInvoice.update({ where: { id: invoice.id }, data: { status: "TO_ISSUE" } })).rejects.toThrow(/définitive/);
        await expect(prisma.emecefInvoice.delete({ where: { id: invoice.id } })).rejects.toThrow(/suppression interdite/);
        await expect(prisma.emecefInvoice.update({ where: { id: invoice.id }, data: { paymentId: (await pay(A, feeA)).id } })).rejects.toThrow();
    });
});

describe("remboursement : facture d'avoir", () => {
    it("avoir référençant la facture d'origine, émis seulement une fois l'originale confirmée", async () => {
        calls.length = 0;
        mode = "ok";
        const original = await pay(A, feeA, "VERIFIED", 30000);
        const refund = await pay(A, feeA, "VERIFIED", -10000, { refundOfId: original.id });
        const invoiceOriginal = (await invoiceOf(original.id))!;
        const credit = (await invoiceOf(refund.id))!;
        expect(credit).toMatchObject({ type: "FA", status: "TO_ISSUE", originalInvoiceId: invoiceOriginal.id });

        // L'originale n'est pas encore confirmée : l'avoir attend, sans appeler la DGI
        expect(await inSchool(A.schoolId, () => issueEmecefInvoice(credit.id, { fetchImpl: dgi }))).toMatchObject({ status: "retry" });
        expect(calls).toHaveLength(0);

        await inSchool(A.schoolId, () => issueEmecefInvoice(invoiceOriginal.id, { fetchImpl: dgi }));
        const originalCode = (await invoiceOf(original.id))!.codeMecef;
        calls.length = 0;
        expect(await inSchool(A.schoolId, () => issueEmecefInvoice(credit.id, { fetchImpl: dgi }))).toEqual({ status: "issued" });
        expect(createCalls()[0].body).toMatchObject({ type: "FA", reference: originalCode, items: [{ price: 10000 }], payment: [{ amount: 10000 }] });
    });

    it("remboursement d'un paiement sans facture normalisée : aucun avoir à émettre", async () => {
        const old = await pay(C, feeC, "VERIFIED", 20000); // avant tout raccordement
        await activate(C, IFU_B, TOKEN_B);
        const refund = await pay(C, feeC, "VERIFIED", -5000, { refundOfId: old.id });
        const credit = (await invoiceOf(refund.id))!;
        expect(credit.status).toBe("NOT_APPLICABLE");
        expect(await jobsFor(credit.id)).toHaveLength(0);
        expect(await inSchool(C.schoolId, () => issueEmecefInvoice(credit.id, { fetchImpl: dgi }))).toEqual({ status: "not-applicable" });
    });
});

describe("souveraineté : le jeton d'une école n'est jamais lu ni utilisé par une autre", () => {
    it("chaque école émet avec SON jeton et SON IFU", async () => {
        await activate(B, IFU_B, TOKEN_B);
        calls.length = 0;
        mode = "ok";
        const paidB = await pay(B, feeB);
        const invoiceB = (await invoiceOf(paidB.id))!;
        await inSchool(B.schoolId, () => issueEmecefInvoice(invoiceB.id, { fetchImpl: dgi }));
        expect(calls.every((c) => c.auth === `Bearer ${TOKEN_B}`)).toBe(true);
        expect(calls[0].body).toMatchObject({ ifu: IFU_B });
    });

    it("RLS : B ne voit ni le raccordement, ni les factures, ni les tentatives de A ; ne peut pas les modifier", async () => {
        const paidA = await pay(A, feeA);
        const invoiceA = (await invoiceOf(paidA.id))!;
        await inSchool(A.schoolId, () => issueEmecefInvoice(invoiceA.id, { fetchImpl: dgi }));

        const seenByB = await inSchool(B.schoolId, async () => ({
            settings: await appDb.emecefSettings.findMany({ where: { schoolId: A.schoolId } }),
            invoices: await appDb.emecefInvoice.findMany({ where: { schoolId: A.schoolId } }),
            attempts: await appDb.emecefAttempt.findMany({ where: { schoolId: A.schoolId } }),
        }));
        expect(seenByB).toEqual({ settings: [], invoices: [], attempts: [] });
        expect(await appDb.emecefSettings.findMany()).toHaveLength(0); // sans contexte : fermé

        await expect(inSchool(B.schoolId, () => appDb.emecefInvoice.updateMany({ where: { id: invoiceA.id }, data: { lastError: "x" } }))).resolves.toEqual({ count: 0 });
        await expect(
            inSchool(B.schoolId, () => appDb.emecefSettings.create({ data: { schoolId: A.schoolId, ifu: IFU_A, tokenCiphertext: "x", encryptionKeyVersion: 1, tokenLast4: "xxxx", taxGroup: "A" } })),
        ).rejects.toThrow();
        await expect(inSchool(B.schoolId, () => issueEmecefInvoice(invoiceA.id, { fetchImpl: dgi }))).resolves.toEqual({ status: "not-found" });
        await expect(inSchool(B.schoolId, () => retryEmecefInvoice(invoiceA.id))).resolves.toEqual({ status: "not-found" });
    });

    it("un jeton chiffré recopié dans la ligne d'une autre école ne se déchiffre pas", async () => {
        const sourceA = await prisma.emecefSettings.findUniqueOrThrow({ where: { schoolId: A.schoolId } });
        const D = await seedTenantGraph("EMC-E");
        await prisma.emecefSettings.create({
            data: {
                schoolId: D.schoolId, ifu: IFU_A, tokenCiphertext: sourceA.tokenCiphertext, encryptionKeyVersion: sourceA.encryptionKeyVersion,
                tokenLast4: sourceA.tokenLast4, taxGroup: "A",
            },
        });
        await expect(inSchool(D.schoolId, () => loadActiveEmecefCredentials(appDb, D.schoolId))).resolves.toEqual({ ok: false, reason: "UNREADABLE" });
    });

    it("le jeton n'est jamais en clair en base ni dans la vue publique", async () => {
        const row = await prisma.emecefSettings.findUniqueOrThrow({ where: { schoolId: A.schoolId } });
        expect(row.tokenCiphertext).not.toContain(TOKEN_A);
        expect(row.tokenLast4).toBe(TOKEN_A.slice(-4));
        const view = publicSettingsView(row);
        expect(JSON.stringify(view)).not.toContain(TOKEN_A);
        expect(JSON.stringify(view)).not.toContain(row.tokenCiphertext);
        expect(view).toMatchObject({ ifu: IFU_A, tokenLast4: TOKEN_A.slice(-4), active: true });
        const audits = await prisma.auditLog.findMany({ where: { entity: "EmecefSettings", entityId: row.id } });
        expect(audits.length).toBeGreaterThan(0);
        expect(JSON.stringify(audits)).not.toContain(TOKEN_A);
    });
});

describe("Déclencheur : indépendant du contexte d'isolation, sans fuite de contournement", () => {
    it("rôle applicatif : la facture est demandée et le contexte d'isolation est intact ensuite", async () => {
        await activate(A, IFU_A, TOKEN_A);
        const result = await inSchool(A.schoolId, () =>
            appDb.$transaction(async (tx) => {
                const created = await tx.payment.create({
                    data: { studentId: A.ids.student, feeId: feeA, amount: 15000, method: "CASH", status: "VERIFIED", paidAt: new Date(), reference: uniqueCode("EMS") },
                    select: { id: true },
                });
                const [{ bypass }] = await tx.$queryRaw<Array<{ bypass: string | null }>>`SELECT current_setting('app.rls_bypass', true) AS bypass`;
                return { id: created.id, bypass };
            }),
        );
        // La levée est limitée au déclencheur : la transaction de l'application n'en hérite pas.
        expect(result.bypass === null || result.bypass === "" || result.bypass === "off").toBe(true);
        const invoice = await invoiceOf(result.id);
        expect(invoice?.status).toBe("TO_ISSUE");
        expect(invoice?.schoolId).toBe(A.schoolId);
    });
});
