import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "@/app/api/grades/history/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { makeRequest, makeSession, FIXTURES } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    evaluation: { findMany: vi.fn() },
    auditLog: { findMany: vi.fn() },
    studentProfile: { findMany: vi.fn() },
  },
}));

const url = (q: string) => makeRequest(`http://localhost/api/grades/history${q}`);

describe("GET /api/grades/history (guide 6.3)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuse les rôles sans droit sur les notes (parent, élève, comptable)", async () => {
    for (const role of ["PARENT", "STUDENT", "ACCOUNTANT"]) {
      vi.mocked(auth).mockResolvedValue(makeSession(role));
      expect((await GET(url("?classId=c1"))).status).toBe(403);
    }
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it("exige une classe", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    expect((await GET(url(""))).status).toBe(400);
  });

  it("présente ancienne et nouvelle valeur, auteur, raison ; bornée à l'école active", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    vi.mocked(prisma.evaluation.findMany).mockResolvedValue([
      { id: "e1", title: "Devoir 1", date: new Date("2026-11-02"), type: { name: "Devoir" }, classSubject: { subject: { name: "Mathématiques" } } },
    ] as never);
    vi.mocked(prisma.auditLog.findMany).mockResolvedValue([
      {
        id: "a1", action: "GRADE_CORRECTION_APPROVED", createdAt: new Date("2026-12-01T10:00:00Z"),
        oldValues: { value: 8, isAbsent: false, isExcused: false, evaluationId: "e1", studentId: "s1" },
        newValues: { value: 12, isAbsent: false, isExcused: false, evaluationId: "e1", studentId: "s1", reason: "Erreur de report" },
        user: { firstName: "Awa", lastName: "Dossou" },
      },
    ] as never);
    vi.mocked(prisma.studentProfile.findMany).mockResolvedValue([{ id: "s1", user: { firstName: "Koffi", lastName: "ADJOVI" } }] as never);

    const res = await GET(url("?classId=c1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0]).toMatchObject({
      kind: "CORRECTION", author: "Awa Dossou", reason: "Erreur de report",
      student: { name: "ADJOVI Koffi" }, evaluation: { subject: "Mathématiques", label: "Devoir 1" },
      before: { value: 8 }, after: { value: 12 },
    });
    expect(vi.mocked(prisma.evaluation.findMany).mock.calls[0][0]?.where).toMatchObject({ classSubject: { classId: "c1", class: { schoolId: FIXTURES.schoolA } } });
    expect(vi.mocked(prisma.auditLog.findMany).mock.calls[0][0]?.where).toMatchObject({ schoolId: FIXTURES.schoolA, entity: "Grade" });
  });

  it("enseignant : seulement les évaluations de ses matières", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("TEACHER"));
    vi.mocked(prisma.evaluation.findMany).mockResolvedValue([] as never);
    const res = await GET(url("?classId=c1"));
    expect(await res.json()).toEqual({ data: [], nextBefore: null });
    const where = vi.mocked(prisma.evaluation.findMany).mock.calls[0][0]?.where as { classSubject: { teacher?: unknown } };
    expect(where.classSubject.teacher).toBeDefined();
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
  });
});
