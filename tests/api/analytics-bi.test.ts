import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "@/app/api/analytics/bi/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { collectedByLocalMonth, latestSnapshotStats } from "@/lib/services/analytics/bi-aggregates";
import { computeYearFeeRecovery } from "@/lib/finance/expected-fees";
import { makeRequest, makeSession, FIXTURES } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
// Paramètres de l'établissement : valeurs par défaut (pas de table de réglages dans le mock Prisma)
vi.mock("@/lib/schools/school-parameters-store", async () => {
    const { DEFAULT_SCHOOL_PARAMETERS } = await import("@/lib/schools/school-parameters");
    return {
        getSchoolParameters: vi.fn(async () => DEFAULT_SCHOOL_PARAMETERS),
        getSchoolParametersForStudent: vi.fn(async () => DEFAULT_SCHOOL_PARAMETERS),
        saveSchoolParameters: vi.fn(),
    };
});
vi.mock("@/lib/academic/grading-settings", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/academic/grading-settings")>()),
    getPassingGrade: vi.fn(async () => 10),
    passingGradeForStudent: vi.fn(async () => 10),
}));
vi.mock("@/lib/prisma", () => ({
  default: {
    studentProfile: { count: vi.fn() },
    academicYear: { findFirst: vi.fn() },
    payment: { groupBy: vi.fn() },
    attendance: { groupBy: vi.fn() },
    // S6 : école sélectionnée du super-admin vérifiée en base, accès audité
    school: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id })) },
    auditLog: { create: vi.fn() },
  },
}));
// Recouvrement sur l'attendu réel : prouvé par tests/lib/finance/expected-fees.test.ts.
vi.mock("@/lib/finance/expected-fees", () => ({ computeYearFeeRecovery: vi.fn() }));
// Agrégats SQL (série mensuelle, derniers instantanés) : prouvés contre un vrai
// PostgreSQL par tests/integration-db/analytics-bi.test.ts.
vi.mock("@/lib/services/analytics/bi-aggregates", () => ({
  collectedByLocalMonth: vi.fn(),
  latestSnapshotStats: vi.fn(),
}));

const SCHOOL = FIXTURES.schoolA;
const NO_SNAPSHOT = { total: 0, passing: 0, subjects: [] };

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function mockEmptyData() {
  vi.mocked(prisma.studentProfile.count).mockResolvedValue(0);
  vi.mocked(prisma.academicYear.findFirst).mockResolvedValue({ id: "cay-current" } as never);
  vi.mocked(computeYearFeeRecovery).mockResolvedValue(null);
  vi.mocked(prisma.payment.groupBy).mockResolvedValue([] as never);
  vi.mocked(prisma.attendance.groupBy).mockResolvedValue([] as never);
  vi.mocked(collectedByLocalMonth).mockResolvedValue([]);
  vi.mocked(latestSnapshotStats).mockResolvedValue(NO_SNAPSHOT);
}

describe("GET /api/analytics/bi", () => {
  beforeEach(() => vi.clearAllMocks());

  it("should return 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    const res = await GET(makeRequest("http://localhost/api/analytics/bi"), { session: null });
    expect(res.status).toBe(401);
  });

  it("should forbid STAFF (no ANALYTICS_VIEW permission)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STAFF"));
    const res = await GET(makeRequest("http://localhost/api/analytics/bi"), { session: makeSession("STAFF") });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Accès refusé");
  });

  it("super-admin sans école : sélection demandée (400), pas d'indicateurs à zéro présentés comme réels (S6) — opérateur de la plateforme : 403 (SEC-04 tranche B)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("SUPER_ADMIN", { schoolId: null }));
    const res = await GET(makeRequest("http://localhost/api/analytics/bi"), { session: makeSession("SUPER_ADMIN", { schoolId: null }) });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("PLATFORM_OPERATOR");
    expect(body.kpis).toBeUndefined();
  });

  it("should forbid cross-school request via query param", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    const res = await GET(makeRequest(`http://localhost/api/analytics/bi?schoolId=${FIXTURES.schoolB}`), { session: makeSession("DIRECTOR") });
    expect(res.status).toBe(403);
  });

  it("should compute the full BI payload", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    vi.mocked(prisma.studentProfile.count).mockResolvedValue(120);
    vi.mocked(prisma.academicYear.findFirst).mockResolvedValue({ id: "cay-current" } as never);
    // Attendu réel = 100 000 FCFA (frais × élèves concernés), 40 000 encaissés.
    vi.mocked(computeYearFeeRecovery).mockResolvedValue({ expected: 100000, collected: 40000, rate: 40 });
    vi.mocked(prisma.payment.groupBy).mockResolvedValue([
      { method: "CASH", _sum: { amount: 40000 } },
    ] as never);
    vi.mocked(collectedByLocalMonth).mockResolvedValue([{ month: currentMonthKey(), amount: 40000 }]);
    vi.mocked(prisma.attendance.groupBy).mockResolvedValue([
      { status: "PRESENT", _count: { _all: 90 } },
      { status: "LATE", _count: { _all: 10 } },
      { status: "ABSENT", _count: { _all: 20 } },
    ] as never);
    // Deux élèves : 12 (réussite) et 8 ; Maths 16 et 8 → 12
    vi.mocked(latestSnapshotStats).mockResolvedValue({ total: 2, passing: 1, subjects: [{ subject: "Maths", average: 12 }] });

    const res = await GET(makeRequest("http://localhost/api/analytics/bi"), { session: makeSession("DIRECTOR") });
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.kpis.studentCount).toBe(120);
    expect(body.kpis.collectionRate).toBe(40);
    expect(computeYearFeeRecovery).toHaveBeenCalledWith(SCHOOL, "cay-current");
    expect(body.kpis.attendanceRate).toBe(83.3);
    expect(body.kpis.passRate).toBe(50);
    expect(body.totalCollected).toBe(40000);

    expect(body.paymentMix).toEqual([{ method: "CASH", amount: 40000, share: 100 }]);

    expect(body.monthly).toHaveLength(12);
    expect(body.monthly.every((m: object) => !("billed" in m))).toBe(true);
    expect(body.monthly.some((m: { collected: number }) => m.collected > 0)).toBe(true);

    expect(body.topSubjects).toEqual([{ subject: "Maths", average: 12 }]);
    expect(body.insight).toBeNull();
    expect(typeof body.updatedAt).toBe("string");
  });

  it("should apply academicYearId filter when provided", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    mockEmptyData();

    const ay = "cay1ay1ay1ay1ay1ay1ay1a";
    const res = await GET(makeRequest(`http://localhost/api/analytics/bi?academicYearId=${ay}`), { session: makeSession("DIRECTOR") });
    expect(res.status).toBe(200);
    expect(computeYearFeeRecovery).toHaveBeenCalledWith(expect.any(String), ay);
    expect(latestSnapshotStats).toHaveBeenCalledWith(expect.objectContaining({ academicYearId: ay }), 10); // seuil de passage de l'école
    expect(collectedByLocalMonth).toHaveBeenCalledWith(expect.objectContaining({ academicYearId: ay }), expect.any(Date));
  });

  it("should return 500 when a query fails", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    mockEmptyData();
    vi.mocked(prisma.payment.groupBy).mockRejectedValue(new Error("boom"));
    const res = await GET(makeRequest("http://localhost/api/analytics/bi"), { session: makeSession("DIRECTOR") });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Une erreur interne est survenue. Veuillez réessayer.");
  });

  it("should handle empty fee data with zero rates", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("SCHOOL_ADMIN", { schoolId: SCHOOL }));
    mockEmptyData();

    const res = await GET(makeRequest(`http://localhost/api/analytics/bi?schoolId=${SCHOOL}`), { session: makeSession("SCHOOL_ADMIN", { schoolId: SCHOOL }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.kpis.collectionRate).toBe(0);
    expect(body.kpis.attendanceRate).toBe(0);
    expect(body.kpis.passRate).toBe(0);
    expect(body.paymentMix).toEqual([]);
    expect(body.topSubjects).toEqual([]);
    expect(body.monthly.every((m: { collected: number }) => m.collected === 0)).toBe(true);
  });
});
