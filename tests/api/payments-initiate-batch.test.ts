import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/payments/initiate-batch/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { createAccountCheckout } from "@/lib/payments/fedapay-account-client";
import { resolveCollectingAccount } from "@/lib/payments/school-accounts";
import { getFeeBalance, lockStudentFee } from "@/lib/finance/online-payments";
import { applicableFamilyFees } from "@/lib/finance/family-finance";
import { FIXTURES, cuid, makeRequest, makeSession } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    parentProfile: { findUnique: vi.fn() },
    studentProfile: { findMany: vi.fn() },
    payment: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/payments/fedapay-account-client", () => ({ createAccountCheckout: vi.fn() }));
vi.mock("@/lib/payments/school-accounts", () => ({
  SCHOOL_PAYMENT_PROVIDER: "FEDAPAY",
  ONLINE_UNAVAILABLE_MESSAGE:
    "Le paiement en ligne n'est pas disponible pour cet établissement. Vous pouvez régler à l'économat de l'école.",
  resolveCollectingAccount: vi.fn(),
}));
vi.mock("@/lib/finance/online-payments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/finance/online-payments")>();
  return {
    ...actual,
    getFeeBalance: vi.fn(),
    lockStudentFee: vi.fn(),
    startedAttemptConflict: vi.fn(() => null),
  };
});
vi.mock("@/lib/finance/family-finance", () => ({ applicableFamilyFees: vi.fn() }));
vi.mock("@/lib/utils/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/utils/logger")>();
  return { ...actual, logger: { ...actual.logger, error: vi.fn(), warn: vi.fn(), info: vi.fn() } };
});

const STUDENT_1 = cuid("student1");
const STUDENT_2 = cuid("student2");
const PARENT = makeSession("PARENT", { schoolId: FIXTURES.schoolA });

function request(body: unknown) {
  return makeRequest("http://localhost/api/payments/initiate-batch", { method: "POST", body });
}

const validBody = {
  schoolId: FIXTURES.schoolA,
  studentIds: [STUDENT_1, STUDENT_2],
  provider: "MTN",
};

function givenChildrenOfParent() {
  vi.mocked(prisma.parentProfile.findUnique).mockResolvedValue({
    parentStudents: [{ studentId: STUDENT_1 }, { studentId: STUDENT_2 }],
  } as never);
  vi.mocked(prisma.studentProfile.findMany).mockResolvedValue([
    { id: STUDENT_1, schoolId: FIXTURES.schoolA },
    { id: STUDENT_2, schoolId: FIXTURES.schoolA },
  ] as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(auth).mockResolvedValue(PARENT);
});

describe("POST /api/payments/initiate-batch", () => {
  it("refuse une requête sans session (401)", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    expect((await POST(request(validBody))).status).toBe(401);
  });

  it("réserve le paiement groupé aux parents (403)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("ACCOUNTANT", { schoolId: FIXTURES.schoolA }));
    const res = await POST(request(validBody));
    expect(res.status).toBe(403);
    expect(prisma.parentProfile.findUnique).not.toHaveBeenCalled();
  });

  it("refuse un corps invalide (400)", async () => {
    const res = await POST(request({ schoolId: "", studentIds: [], provider: "MTN" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Données de requête invalides");
  });

  it("après dédoublonnage, refuse un seul enfant (400 SINGLE_CHILD)", async () => {
    const res = await POST(request({ ...validBody, studentIds: [STUDENT_1, STUDENT_1] }));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("SINGLE_CHILD");
  });

  it("refuse un enfant qui n'est pas rattaché au parent (403)", async () => {
    vi.mocked(prisma.parentProfile.findUnique).mockResolvedValue({
      parentStudents: [{ studentId: STUDENT_1 }],
    } as never);

    const res = await POST(request(validBody));

    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain("pas tous rattachés");
    expect(prisma.studentProfile.findMany).not.toHaveBeenCalled();
  });

  it("refuse des enfants de deux établissements différents (403)", async () => {
    vi.mocked(prisma.parentProfile.findUnique).mockResolvedValue({
      parentStudents: [{ studentId: STUDENT_1 }, { studentId: STUDENT_2 }],
    } as never);
    vi.mocked(prisma.studentProfile.findMany).mockResolvedValue([
      { id: STUDENT_1, schoolId: FIXTURES.schoolA },
      { id: STUDENT_2, schoolId: FIXTURES.schoolB },
    ] as never);

    const res = await POST(request(validBody));

    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain("même établissement");
  });

  it("répond 503 quand l'école n'a pas de compte marchand actif", async () => {
    givenChildrenOfParent();
    vi.mocked(resolveCollectingAccount).mockResolvedValue({ ok: false, reason: "NO_ACTIVE_ACCOUNT" });

    const res = await POST(request(validBody));

    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("ONLINE_PAYMENT_UNAVAILABLE");
  });

  it("regroupe les soldes sous verrou et ouvre une seule page de paiement", async () => {
    givenChildrenOfParent();
    vi.mocked(resolveCollectingAccount).mockResolvedValue({
      ok: true,
      account: { id: "acc1" },
      credentials: {},
    } as never);
    vi.mocked(applicableFamilyFees).mockResolvedValue({
      enrollment: null,
      fees: [{ id: cuid("fee1") }],
    } as never);
    vi.mocked(getFeeBalance).mockResolvedValue({ available: 5000, reserved: 0 } as never);

    const created: string[] = [];
    const tx = {
      payment: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(async () => {
          const id = `pay${created.length + 1}`;
          created.push(id);
          return { id, notes: null };
        }),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => (fn as (t: typeof tx) => Promise<unknown>)(tx) as never);
    vi.mocked(createAccountCheckout).mockResolvedValue({
      url: "https://checkout.fedapay.test/abc",
      transactionId: "trx-1",
    });
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 2 } as never);

    const res = await POST(request(validBody));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.amount).toBe(10_000);
    expect(body.children).toBe(2);
    expect(body.lines).toBe(2);
    expect(body.paymentUrl).toBe("https://checkout.fedapay.test/abc");
    expect(lockStudentFee).toHaveBeenCalledTimes(2);
    expect(createAccountCheckout).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ amount: 10_000, description: "Frais scolaires — 2 enfants" }),
    );
  });
});
