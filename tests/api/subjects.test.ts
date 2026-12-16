import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, POST } from "@/app/api/subjects/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { makeRequest, makeSession, FIXTURES, cuid } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/api/cache-helpers", () => ({
  withCache: (handler: () => unknown) => handler(),
  generateCacheKey: () => "subjects:list:test",
  cacheScope: (s: { user: { id: string; schoolId?: string | null } }) => `${s.user.id}:${s.user.schoolId ?? "sans-ecole"}`,
  invalidateByPath: vi.fn(),
  CACHE_TTL_LONG: 300,
}));
vi.mock("@/lib/prisma", () => ({
  default: {
    subject: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  },
}));

function makeSubject(overrides: Record<string, unknown> = {}) {
  return { id: "s1", schoolId: FIXTURES.schoolA, name: "Maths", code: "MAT", coefficient: 3, isActive: true, ...overrides } as never;
}


describe("GET /api/subjects", () => {
  beforeEach(() => vi.clearAllMocks());

  it("should return 401 if not authenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    const res = await GET(makeRequest("http://localhost/api/subjects"));
    expect(res.status).toBe(401);
  });

  it("should forbid roles without SUBJECT_READ permission", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("PARENT"));
    const res = await GET(makeRequest("http://localhost/api/subjects"));
    expect(res.status).toBe(403);
  });

  it("should list school subjects with search filter", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    vi.mocked(prisma.subject.findMany).mockResolvedValue([makeSubject()]);
    const res = await GET(makeRequest("http://localhost/api/subjects?search=math"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(prisma.subject.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ schoolId: FIXTURES.schoolA }) }));
  });

  it("should list all subjects for a SUPER_ADMIN without school — refusé à l'opérateur de la plateforme (SEC-04 tranche B)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("SUPER_ADMIN", { schoolId: null }));
    vi.mocked(prisma.subject.findMany).mockResolvedValue([makeSubject()]);
    const res = await GET(makeRequest("http://localhost/api/subjects"));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("PLATFORM_OPERATOR");
  });
});

describe("POST /api/subjects", () => {
  beforeEach(() => vi.clearAllMocks());

  const body = { name: "Maths", code: "MAT", coefficient: 3 };

  it("should return 401 if not authenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    const res = await POST(makeRequest("http://localhost/api/subjects", { method: "POST", body }));
    expect(res.status).toBe(401);
  });

  it("should forbid roles without SUBJECT_CREATE permission", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("TEACHER"));
    const res = await POST(makeRequest("http://localhost/api/subjects", { method: "POST", body }));
    expect(res.status).toBe(403);
  });

  // Audit M3 : exigeait 500 — l'erreur de validation remontait en erreur
  // serveur. createApiHandler la convertit désormais en 400 détaillé.
  it("should return 400 VALIDATION_ERROR on invalid body (audit M3)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    const res = await POST(makeRequest("http://localhost/api/subjects", { method: "POST", body: { name: "X" } }));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("VALIDATION_ERROR");
  });

  it("should return 400 when the code already exists", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    vi.mocked(prisma.subject.findFirst).mockResolvedValue(makeSubject());
    const res = await POST(makeRequest("http://localhost/api/subjects", { method: "POST", body }));
    expect(res.status).toBe(400);
  });

  it("should create the subject and invalidate the cache", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    vi.mocked(prisma.subject.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.subject.create).mockResolvedValue(makeSubject());
    const res = await POST(makeRequest("http://localhost/api/subjects", { method: "POST", body }));
    expect(res.status).toBe(201);
    const resBody = await res.json();
    expect(resBody.code).toBe("MAT");
    const { invalidateByPath } = await import("@/lib/api/cache-helpers");
    expect(invalidateByPath).toHaveBeenCalledWith("/api/subjects");
  });

  it("should return 500 on unexpected database error", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    vi.mocked(prisma.subject.create).mockRejectedValue(new Error("db down"));
    const res = await POST(makeRequest("http://localhost/api/subjects", { method: "POST", body }));
    expect(res.status).toBe(500);
  });
});
