import { afterEach, describe, expect, it } from "vitest";
import { confirmationMismatch } from "@/lib/finance/online-payments";
import { aggregatePublicStatuses, batchLinePlan, batchTotal, singleSchool } from "@/lib/finance/payment-batch";
import { paymentIdFromReceiptToken, receiptToken, toPublicReceipt, type ReceiptSource } from "@/lib/finance/receipt-verification";

const MASTER = "un-secret-maitre-de-test-assez-long-0123456789";
const PAYMENT_ID = "cm1234567890abcdefghij";

const previousSecret = process.env.NEXTAUTH_SECRET;
const previousAuth = process.env.AUTH_SECRET;
const previousOverride = process.env.RECEIPT_VERIFY_KEY;

afterEach(() => {
    if (previousSecret === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = previousSecret;
    if (previousAuth === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previousAuth;
    if (previousOverride === undefined) delete process.env.RECEIPT_VERIFY_KEY;
    else process.env.RECEIPT_VERIFY_KEY = previousOverride;
});

function confirmed(overrides: Partial<ReceiptSource> = {}): ReceiptSource {
    return {
        id: PAYMENT_ID,
        amount: 25000,
        status: "VERIFIED",
        paidAt: new Date("2026-11-30T10:00:00.000Z"),
        deletedAt: null,
        refundOfId: null,
        fee: { name: "Scolarité", school: { name: "École du Lac" } },
        ...overrides,
    };
}

describe("jeton de reçu", () => {
    it("fait l'aller-retour et refuse une signature modifiée", () => {
        process.env.NEXTAUTH_SECRET = MASTER;
        delete process.env.RECEIPT_VERIFY_KEY;
        const token = receiptToken(PAYMENT_ID);
        expect(token).toBeTruthy();
        expect(paymentIdFromReceiptToken(token!)).toBe(PAYMENT_ID);
        const [id, sig] = token!.split(".");
        const flipped = `${sig.slice(0, -1)}${sig.endsWith("a") ? "b" : "a"}`;
        expect(paymentIdFromReceiptToken(`${id}.${flipped}`)).toBeNull();
        expect(paymentIdFromReceiptToken(`${PAYMENT_ID}x.${sig}`)).toBeNull();
        expect(receiptToken("court")).toBeNull();
    });

    it("la vue publique ne contient aucun champ d'élève", () => {
        const view = toPublicReceipt(Object.assign(confirmed(), { studentName: "Awa K.", matricule: "MAT-1", phone: "0197000000" }));
        expect(view.kind).toBe("receipt");
        expect(Object.keys(view).sort()).toEqual(["amount", "feeLabel", "kind", "paidAt", "printedReference", "schoolName", "statusLabel"]);
        expect(JSON.stringify(view)).not.toContain("Awa");
        expect(JSON.stringify(view)).not.toContain("MAT-1");
        expect(JSON.stringify(view)).not.toContain("0197");
        if (view.kind === "receipt") {
            expect(view.schoolName).toBe("École du Lac");
            expect(view.feeLabel).toBe("Scolarité");
            expect(view.amount).toBe(25000);
            expect(view.printedReference).toBe(PAYMENT_ID.slice(0, 12).toUpperCase());
            expect(view.statusLabel).toBe("Validé");
        }
    });

    it("un remboursement, une suppression ou un paiement non confirmé ne sont pas un reçu", () => {
        expect(toPublicReceipt(confirmed({ refundOfId: "autre" }))).toEqual({ kind: "unknown" });
        expect(toPublicReceipt(confirmed({ deletedAt: new Date() }))).toEqual({ kind: "unknown" });
        expect(toPublicReceipt(null)).toEqual({ kind: "unknown" });
        expect(toPublicReceipt(confirmed({ status: "PENDING" }))).toEqual({ kind: "not-receipt" });
        const reconciled = toPublicReceipt(confirmed({ status: "RECONCILED" }));
        expect(reconciled).toMatchObject({ kind: "receipt", statusLabel: "Rapproché" });
    });
});

describe("paiement groupé", () => {
    const row = (studentId: string, feeId: string, available: number, reserved = 0) => ({ studentId, feeId, available, reserved });

    it("trie les verrous et additionne les soldes de deux enfants", () => {
        const plan = batchLinePlan([
            row("eleve-b", "frais-2", 5000),
            row("eleve-a", "frais-2", 3000),
            row("eleve-a", "frais-1", 10000),
            row("eleve-b", "frais-paye", 0),
        ]);
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.lines.map((line) => `${line.studentId}:${line.feeId}`)).toEqual(["eleve-a:frais-1", "eleve-a:frais-2", "eleve-b:frais-2"]);
        expect(batchTotal(plan.lines)).toBe(18000);
        expect(confirmationMismatch(batchTotal(plan.lines), 18000, "XOF")).toBeNull();
        expect(confirmationMismatch(batchTotal(plan.lines), 17999, "XOF")).toMatch(/17999/);
    });

    it("refuse un frais réservé, un seul enfant, ou deux écoles", () => {
        expect(batchLinePlan([row("a", "f", 1000, 500), row("b", "f", 1000)])).toEqual({ ok: false, code: "PAYMENT_IN_PROGRESS" });
        expect(batchLinePlan([row("a", "f1", 1000), row("a", "f2", 2000)])).toEqual({ ok: false, code: "SINGLE_CHILD" });
        expect(batchLinePlan([row("a", "f", 0), row("b", "f", 0)])).toEqual({ ok: false, code: "NOTHING_DUE" });
        expect(singleSchool(["ecole-1", "ecole-1"])).toBe("ecole-1");
        expect(singleSchool(["ecole-1", "ecole-2"])).toBeNull();
    });

    it("affiche l'état le plus prudent du groupe", () => {
        expect(aggregatePublicStatuses(["CONFIRMED", "CONFIRMED"])).toBe("CONFIRMED");
        expect(aggregatePublicStatuses(["CONFIRMED", "PENDING"])).toBe("PENDING");
        expect(aggregatePublicStatuses(["PENDING", "UNDER_REVIEW"])).toBe("UNDER_REVIEW");
        expect(aggregatePublicStatuses(["FAILED", "FAILED"])).toBe("FAILED");
    });
});
