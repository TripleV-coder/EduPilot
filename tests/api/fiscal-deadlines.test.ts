import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { makeRequest, makeSession, FIXTURES } from "./test-helpers";

/**
 * /api/accounting/fiscal-deadlines : échéances propres à l'école active,
 * réservées à la direction et à la comptabilité, retirées par désactivation.
 */
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    configOption: { findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), count: vi.fn(async () => 0) },
    auditLog: { create: vi.fn() },
    school: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id })) },
  },
}));

import prisma from "@/lib/prisma";
import { GET, POST } from "@/app/api/accounting/fiscal-deadlines/route";
import { DELETE } from "@/app/api/accounting/fiscal-deadlines/[id]/route";

const url = "http://localhost/api/accounting/fiscal-deadlines";
const asRole = (role: string) => vi.mocked(auth).mockResolvedValue(makeSession(role, { schoolId: FIXTURES.schoolA }));

beforeEach(() => {
  vi.clearAllMocks();
  asRole("ACCOUNTANT");
});

describe("GET", () => {
  it("liste les échéances actives de l'école active, triées, et ignore les métadonnées invalides", async () => {
    vi.mocked(prisma.configOption.findMany).mockResolvedValueOnce([
      { id: "a", label: "Annuelle", metadata: { day: 1, month: 1 } },
      { id: "m", label: "Mensuelle", metadata: { day: 10, month: null } },
      { id: "bad", label: "Cassée", metadata: { day: 99 } },
    ] as never);
    const res = await GET(makeRequest(url));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deadlines.map((x: { id: string }) => x.id).sort()).toEqual(["a", "m"]);
    expect(vi.mocked(prisma.configOption.findMany).mock.calls[0][0]?.where).toEqual({
      schoolId: FIXTURES.schoolA,
      category: "FISCAL_DEADLINE",
      isActive: true,
    });
  });

  it("refuse un enseignant, un parent et un élève (403)", async () => {
    for (const role of ["TEACHER", "PARENT", "STUDENT"]) {
      asRole(role);
      expect((await GET(makeRequest(url))).status).toBe(403);
    }
    expect(prisma.configOption.findMany).not.toHaveBeenCalled();
  });
});

describe("POST", () => {
  it("crée l'échéance dans l'école active et trace l'opération", async () => {
    vi.mocked(prisma.configOption.create).mockResolvedValueOnce({ id: "n1", label: "ITS et VPS", metadata: { day: 10, month: null } } as never);
    const res = await POST(makeRequest(url, { method: "POST", body: { label: "ITS et VPS", day: 10, month: null } }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "n1", label: "ITS et VPS", day: 10, month: null });
    const data = vi.mocked(prisma.configOption.create).mock.calls[0][0].data;
    expect(data).toMatchObject({ schoolId: FIXTURES.schoolA, category: "FISCAL_DEADLINE", label: "ITS et VPS", metadata: { day: 10, month: null } });
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });

  it("au-delà de 50 échéances actives : refus (409)", async () => {
    vi.mocked(prisma.configOption.count).mockResolvedValueOnce(50 as never);
    const res = await POST(makeRequest(url, { method: "POST", body: { label: "X", day: 10, month: null } }));
    expect(res.status).toBe(409);
    expect(prisma.configOption.create).not.toHaveBeenCalled();
  });

  it("refuse un jour invalide (400) sans rien écrire", async () => {
    const res = await POST(makeRequest(url, { method: "POST", body: { label: "X", day: 32, month: null } }));
    expect(res.status).toBe(400);
    expect(prisma.configOption.create).not.toHaveBeenCalled();
  });
});

describe("DELETE", () => {
  const del = (id: string) => DELETE(makeRequest(`${url}/${id}`, { method: "DELETE" }), { params: Promise.resolve({ id }) });

  it("désactive l'échéance, bornée à l'école active et à la catégorie", async () => {
    vi.mocked(prisma.configOption.updateMany).mockResolvedValueOnce({ count: 1 } as never);
    expect((await del("n1")).status).toBe(200);
    expect(vi.mocked(prisma.configOption.updateMany).mock.calls[0][0]).toEqual({
      where: { id: "n1", schoolId: FIXTURES.schoolA, category: "FISCAL_DEADLINE", isActive: true },
      data: { isActive: false },
    });
  });

  it("une échéance d'une autre école (ou inconnue) répond 404", async () => {
    vi.mocked(prisma.configOption.updateMany).mockResolvedValueOnce({ count: 0 } as never);
    expect((await del("autre")).status).toBe(404);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});
