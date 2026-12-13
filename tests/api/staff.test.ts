import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "@/app/api/staff/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { FIXTURES, makeRequest, makeSession } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    user: { findMany: vi.fn() },
  },
}));

const staff = [
  { id: "u1", firstName: "Awa", lastName: "Dossou", role: "TEACHER" },
  { id: "u2", firstName: "Koffi", lastName: "Agbo", role: "ACCOUNTANT" },
];

describe("GET /api/staff", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuse une requête sans session (401)", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    const res = await GET(makeRequest("http://localhost/api/staff"));
    expect(res.status).toBe(401);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("réserve la liste aux gestionnaires : un enseignant est refusé (403)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("TEACHER", { schoolId: FIXTURES.schoolA }));
    const res = await GET(makeRequest("http://localhost/api/staff"));
    expect(res.status).toBe(403);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("l'opérateur de la plateforme n'entre pas dans le personnel d'une école (403 PLATFORM_OPERATOR)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("SUPER_ADMIN", { schoolId: null }));
    const res = await GET(makeRequest("http://localhost/api/staff"));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("PLATFORM_OPERATOR");
  });

  it("refuse un compte sans établissement actif (403)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: null }));
    const res = await GET(makeRequest("http://localhost/api/staff"));
    expect(res.status).toBe(403);
  });

  it("liste le personnel actif de l'école, prénom et nom assemblés", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA }));
    vi.mocked(prisma.user.findMany).mockResolvedValue(staff as never);

    const res = await GET(makeRequest("http://localhost/api/staff"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      staff: [
        { userId: "u1", name: "Awa Dossou", role: "TEACHER" },
        { userId: "u2", name: "Koffi Agbo", role: "ACCOUNTANT" },
      ],
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          schoolId: FIXTURES.schoolA,
          isActive: true,
          role: { in: ["SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "ACCOUNTANT", "STAFF"] },
        },
      }),
    );
  });
});
