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

  it("pagine sur (date, id) : des lignes de même date ne sont pas sautées d'une page à l'autre", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR"));
    vi.mocked(prisma.evaluation.findMany).mockResolvedValue([
      { id: "e1", title: "Devoir 1", date: new Date("2026-11-02"), type: { name: "Devoir" }, classSubject: { subject: { name: "Mathématiques" } } },
    ] as never);
    const at = new Date("2026-12-01T10:00:00Z");
    const rows = Array.from({ length: 101 }, (_, i) => ({
      id: `a${String(200 - i).padStart(3, "0")}`, action: "GRADE_CHANGED", createdAt: at, oldValues: null,
      newValues: { value: 10, evaluationId: "e1", studentId: "s1" }, user: null,
    }));
    vi.mocked(prisma.auditLog.findMany).mockResolvedValue(rows as never);
    vi.mocked(prisma.studentProfile.findMany).mockResolvedValue([] as never);

    const body = await (await GET(url("?classId=c1"))).json();
    expect(body.data).toHaveLength(100);
    expect(body.nextBefore).toBe(`${at.toISOString()}|a101`);
    expect(vi.mocked(prisma.auditLog.findMany).mock.calls[0][0]?.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);

    await GET(url(`?classId=c1&before=${encodeURIComponent(body.nextBefore)}`));
    const where = vi.mocked(prisma.auditLog.findMany).mock.calls[1][0]?.where as { AND: unknown[] };
    expect(where.AND).toContainEqual({ OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: "a101" } }] });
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
