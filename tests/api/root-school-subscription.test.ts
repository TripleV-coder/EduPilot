import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/root/schools/[id]/subscription/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { makeRequest, makeSession } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/security/require-root", () => ({ requireRoot: vi.fn(() => null) }));
vi.mock("@/lib/api/cache-helpers", () => ({ invalidateByPath: vi.fn(), CACHE_PATHS: { schools: "/api/schools" } }));
vi.mock("@/lib/prisma", () => ({
    default: {
        school: { findUnique: vi.fn(), update: vi.fn() },
        subscriptionPlan: { findUnique: vi.fn() },
        auditLog: { create: vi.fn() },
    },
}));

const params = { params: Promise.resolve({ id: "school1" }) };
const call = (body: unknown) =>
    POST(makeRequest("http://localhost/api/root/schools/school1/subscription", { method: "POST", body }), params);

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(makeSession("SUPER_ADMIN", { schoolId: null }) as never);
    vi.mocked(prisma.school.findUnique).mockResolvedValue({
        id: "school1",
        subscriptionStatus: "TRIAL",
        trialEndsAt: new Date(Date.now() + 5 * 86_400_000),
        subscriptionPeriodEndsAt: null,
        planId: null,
    } as never);
    vi.mocked(prisma.school.update).mockImplementation((async ({ data }: { data: Record<string, unknown> }) => ({
        id: "school1",
        trialEndsAt: null,
        subscriptionPeriodEndsAt: null,
        planId: null,
        ...data,
    })) as never);
});

describe("POST /api/root/schools/[id]/subscription (0a)", () => {
    it("active l'abonnement et journalise le motif", async () => {
        vi.mocked(prisma.subscriptionPlan.findUnique).mockResolvedValue({ id: "plan1" } as never);
        const end = new Date(Date.now() + 365 * 86_400_000).toISOString();
        const res = await call({ action: "activate", planId: "plan1", periodEndsAt: end, reason: "Virement reçu le 8/12" });
        expect(res.status).toBe(200);
        expect(prisma.school.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ subscriptionStatus: "ACTIVE", planId: "plan1" }) }));
        const audit = vi.mocked(prisma.auditLog.create).mock.calls[0][0] as { data: { action: string; newValues: { reason: string } } };
        expect(audit.data.action).toBe("SUBSCRIPTION_ACTIVATE");
        expect(audit.data.newValues.reason).toBe("Virement reçu le 8/12");
    });

    it("exige un motif", async () => {
        const res = await call({ action: "suspend" });
        expect(res.status).toBe(400);
        expect(prisma.school.update).not.toHaveBeenCalled();
    });

    it("refuse tout autre rôle que SUPER_ADMIN", async () => {
        vi.mocked(auth).mockResolvedValue(makeSession("SCHOOL_ADMIN") as never);
        const res = await call({ action: "suspend", reason: "Demande" });
        expect(res.status).toBe(403);
    });

    it("refuse une offre inconnue", async () => {
        vi.mocked(prisma.subscriptionPlan.findUnique).mockResolvedValue(null);
        const end = new Date(Date.now() + 365 * 86_400_000).toISOString();
        const res = await call({ action: "activate", planId: "inconnu", periodEndsAt: end, reason: "Virement" });
        expect(res.status).toBe(400);
    });
});
