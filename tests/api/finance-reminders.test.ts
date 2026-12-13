import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/finance/reminders/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { resolveFinanceSchool } from "@/lib/finance/finance-scope";
import { computePlanlessExpected } from "@/lib/finance/expected-fees";
import { createNotifications } from "@/lib/services/notification.service";
import { queueFamilyMessages } from "@/lib/notifications/family-channel";
import { enqueueJobs } from "@/lib/jobs/queue";
import { FIXTURES, cuid, makeRequest, makeSession } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    paymentPlan: { findMany: vi.fn() },
    parentStudent: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/finance/finance-scope", () => ({ resolveFinanceSchool: vi.fn() }));
vi.mock("@/lib/finance/expected-fees", () => ({ computePlanlessExpected: vi.fn() }));
vi.mock("@/lib/services/notification.service", () => ({ createNotifications: vi.fn() }));
vi.mock("@/lib/notifications/family-channel", () => ({ queueFamilyMessages: vi.fn() }));
vi.mock("@/lib/jobs/queue", () => ({ enqueueJobs: vi.fn() }));

const STUDENT = cuid("student1");
const PARENT_ID = cuid("parent1");

function overduePlan() {
  return {
    studentId: STUDENT,
    feeId: cuid("fee1"),
    totalAmount: 10_000,
    paidAmount: 0,
    status: "ACTIVE",
    fee: { name: "Scolarité T1", dueDate: new Date("2026-10-01") },
    installmentPayments: [{ dueDate: new Date("2026-10-01"), status: "PENDING" }],
  };
}

function parentLink(withContact = true) {
  return {
    student: { user: { firstName: "Awa", lastName: "Dossou" } },
    parent: {
      user: {
        id: PARENT_ID,
        email: withContact ? "awa@example.bj" : null,
        phone: withContact ? "0197000000" : null,
        firstName: "Awa",
      },
    },
  };
}

function request() {
  return makeRequest("http://localhost/api/finance/reminders", { method: "POST" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(auth).mockResolvedValue(makeSession("ACCOUNTANT", { schoolId: FIXTURES.schoolA }));
  vi.mocked(resolveFinanceSchool).mockResolvedValue({ ok: true, schoolId: FIXTURES.schoolA });
  vi.mocked(prisma.paymentPlan.findMany).mockResolvedValue([] as never);
  vi.mocked(computePlanlessExpected).mockResolvedValue({ expected: 0, pending: 0, overdue: new Map() });
  vi.mocked(prisma.parentStudent.findMany).mockResolvedValue([] as never);
  vi.mocked(createNotifications).mockResolvedValue({ count: 0 });
  vi.mocked(queueFamilyMessages).mockResolvedValue({ whatsapp: 0, sms: 0, skipped: 0 });
  vi.mocked(enqueueJobs).mockResolvedValue(0);
});

describe("POST /api/finance/reminders", () => {
  it("refuse une requête sans session (401)", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
  });

  it("réserve la relance aux rôles financiers (403)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("TEACHER", { schoolId: FIXTURES.schoolA }));
    const res = await POST(request());
    expect(res.status).toBe(403);
    expect(resolveFinanceSchool).not.toHaveBeenCalled();
  });

  it("propage le refus de périmètre d'école", async () => {
    vi.mocked(resolveFinanceSchool).mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: "Hors périmètre", code: "SCHOOL_FORBIDDEN" }), {
        status: 403,
        headers: { "content-type": "application/json" },
      }) as never,
    });
    const res = await POST(request());
    expect(res.status).toBe(403);
    expect(prisma.paymentPlan.findMany).not.toHaveBeenCalled();
  });

  it("ne relance personne quand aucun impayé n'est échu", async () => {
    vi.mocked(prisma.paymentPlan.findMany).mockResolvedValue([
      {
        studentId: STUDENT,
        feeId: cuid("fee1"),
        totalAmount: 10_000,
        paidAmount: 10_000,
        status: "ACTIVE",
        fee: { name: "Scolarité T1", dueDate: new Date("2026-01-01") },
        installmentPayments: [{ dueDate: new Date("2026-01-01"), status: "PAID" }],
      },
    ] as never);

    const res = await POST(request());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reminded: 0, message: "Aucune famille à relancer : aucun impayé échu." });
    expect(createNotifications).not.toHaveBeenCalled();
    expect(enqueueJobs).not.toHaveBeenCalled();
  });

  it("relance une famille dont une tranche est échue : in-app, e-mail, WhatsApp/SMS", async () => {
    vi.mocked(prisma.paymentPlan.findMany).mockResolvedValue([overduePlan()] as never);
    vi.mocked(prisma.parentStudent.findMany).mockResolvedValue([parentLink()] as never);
    vi.mocked(createNotifications).mockResolvedValue({ count: 1 });
    vi.mocked(queueFamilyMessages).mockResolvedValue({ whatsapp: 1, sms: 0, skipped: 0 });
    vi.mocked(enqueueJobs).mockResolvedValue(1);

    const res = await POST(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ reminded: 1, emailsQueued: 1, whatsappQueued: 1, smsQueued: 0 });
    expect(body.message).toContain("1 famille relancée");
    expect(createNotifications).toHaveBeenCalledWith([
      expect.objectContaining({ userId: PARENT_ID, type: "PAYMENT", link: "/dashboard/finance" }),
    ]);
    expect(enqueueJobs).toHaveBeenCalledWith([
      expect.objectContaining({ type: "email.send", payload: expect.objectContaining({ to: "awa@example.bj" }) }),
    ]);
    expect(queueFamilyMessages).toHaveBeenCalledWith([
      expect.objectContaining({ phone: "0197000000", kind: "PAYMENT", smsFallback: true }),
    ]);
  });

  it("compte aussi les frais sans échéancier dont l'échéance est passée", async () => {
    vi.mocked(computePlanlessExpected).mockResolvedValue({
      expected: 5000,
      pending: 5000,
      overdue: new Map([[STUDENT, { studentName: "Awa Dossou", balance: 5000 }]]),
    });
    vi.mocked(prisma.parentStudent.findMany).mockResolvedValue([parentLink(false)] as never);
    vi.mocked(createNotifications).mockResolvedValue({ count: 1 });

    const res = await POST(request());

    expect(res.status).toBe(200);
    expect(computePlanlessExpected).toHaveBeenCalled();
    expect(prisma.parentStudent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { studentId: { in: [STUDENT] } } }),
    );
    expect(await res.json()).toMatchObject({ reminded: 1, emailsQueued: 0, whatsappQueued: 0, smsQueued: 0 });
  });

  it("notifie une fois par enfant, même pour un parent unique", async () => {
    vi.mocked(prisma.paymentPlan.findMany).mockResolvedValue([overduePlan()] as never);
    vi.mocked(prisma.parentStudent.findMany).mockResolvedValue([
      parentLink(),
      { ...parentLink(), student: { user: { firstName: "Koffi", lastName: "Dossou" } } },
    ] as never);
    vi.mocked(createNotifications).mockResolvedValue({ count: 2 });

    await POST(request());

    expect(createNotifications).toHaveBeenCalledWith([
      expect.objectContaining({ userId: PARENT_ID }),
      expect.objectContaining({ userId: PARENT_ID }),
    ]);
  });
});
