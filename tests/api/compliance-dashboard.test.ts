import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { makeRequest, makeSession, cuid, FIXTURES } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    user: { count: vi.fn() },
    auditLog: { count: vi.fn(), groupBy: vi.fn() },
    dataAccessRequest: { count: vi.fn(), findMany: vi.fn() },
    // count : nouvelle lecture du Lot 6 (comptes ayant accepté la version
    // courante des conditions). Sans elle la route lèverait, faute de double.
    dataConsent: { groupBy: vi.fn(), count: vi.fn() },
    dataRetentionPolicy: { count: vi.fn() },
  },
}));

import prisma from "@/lib/prisma";
import { GET } from "@/app/api/compliance/dashboard/route";

beforeEach(() => vi.clearAllMocks());

describe("GET /api/compliance/dashboard", () => {
  it("retourne 401 sans session", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    const res = await GET(makeRequest("http://localhost:3000/api/compliance/dashboard"));
    expect(res.status).toBe(401);
  });

  it("calcule le score de conformité et les alertes pour un SUPER_ADMIN — refusé à l'opérateur de la plateforme (SEC-04 tranche B)", async () => {
    vi.mocked(auth).mockResolvedValue(
      makeSession("SUPER_ADMIN", { id: "root1", email: "root@edupilot.app" })
    );
    vi.mocked(prisma.user.count)
    vi.mocked(prisma.dataConsent.groupBy).mockResolvedValue([
      { consentType: "MARKETING", isGranted: true, _count: 3 },
      { consentType: "MARKETING", isGranted: false, _count: 1 },
    ] as never);
    vi.mocked(prisma.dataRetentionPolicy.count).mockResolvedValue(1);
    vi.mocked(prisma.dataConsent.count).mockResolvedValue(25);
    vi.mocked(prisma.dataAccessRequest.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.auditLog.groupBy).mockResolvedValue([] as never);

    const res = await GET(makeRequest("http://localhost:3000/api/compliance/dashboard"));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("PLATFORM_OPERATOR");
  });

  it("un SCHOOL_ADMIN voit un dashboard cloisonné à son école", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("SCHOOL_ADMIN"));
    vi.mocked(prisma.user.count).mockResolvedValue(0);
    vi.mocked(prisma.auditLog.count).mockResolvedValue(0);
    vi.mocked(prisma.dataAccessRequest.count).mockResolvedValue(0);
    vi.mocked(prisma.dataConsent.groupBy).mockResolvedValue([] as never);
    vi.mocked(prisma.dataConsent.count).mockResolvedValue(0);
    vi.mocked(prisma.dataRetentionPolicy.count).mockResolvedValue(0);
    vi.mocked(prisma.dataAccessRequest.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.auditLog.groupBy).mockResolvedValue([] as never);

    const res = await GET(makeRequest("http://localhost:3000/api/compliance/dashboard"));

    expect(res.status).toBe(200);
    // Le comptage des consentements est lui aussi cloisonné à l'école.
    const consentCountArgs = vi.mocked(prisma.dataConsent.count).mock.calls[0][0] as {
      where: { user: { schoolId: string } };
    };
    expect(consentCountArgs.where.user.schoolId).toBe(FIXTURES.schoolA);
    const auditCountArgs = vi.mocked(prisma.auditLog.count).mock.calls[0][0] as {
      where: { user: { schoolId: string } };
    };
    expect(auditCountArgs.where.user.schoolId).toBe(FIXTURES.schoolA);
    const userCountArgs = vi.mocked(prisma.user.count).mock.calls[0][0] as {
      where: { schoolId: string };
    };
    expect(userCountArgs.where.schoolId).toBe(FIXTURES.schoolA);
  });

  it("retourne 500 sur erreur de base de données", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("SCHOOL_ADMIN"));
    vi.mocked(prisma.user.count).mockRejectedValue(new Error("db down"));

    const res = await GET(makeRequest("http://localhost:3000/api/compliance/dashboard"));

    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe(
      "Erreur lors de la récupération du dashboard de conformité"
    );
  });
});