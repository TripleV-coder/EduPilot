/** Programme d'un cours modifiable après création (phase 05) : modules et leçons. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST as createModule } from "@/app/api/modules/route";
import { DELETE as deleteModule } from "@/app/api/modules/[id]/route";
import { POST as createLesson } from "@/app/api/modules/[id]/lessons/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { makeRequest, makeSession, FIXTURES, cuid } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/security/tenant", () => ({ assertModelAccess: vi.fn(async () => null), requireSchoolContext: vi.fn(() => null) }));
vi.mock("@/lib/prisma", () => ({
  default: {
    course: { findUnique: vi.fn() },
    courseModule: { create: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
    lesson: { create: vi.fn(), count: vi.fn() },
    lessonCompletion: { count: vi.fn() },
    teacherProfile: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

const COURSE = cuid("course1");
const MODULE = cuid("module1");
const params = { params: Promise.resolve({ id: MODULE }) };
const course = (teacherId: string) => ({ id: COURSE, classSubject: { teacherId, subject: {}, teacher: {} } });

describe("modules d'un cours", () => {
  beforeEach(() => vi.clearAllMocks());

  it("l'enseignant du cours ajoute un module ; un autre enseignant est refusé", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("TEACHER"));
    vi.mocked(prisma.course.findUnique).mockResolvedValue(course("t1") as never);
    vi.mocked(prisma.teacherProfile.findUnique).mockResolvedValue({ id: "t1" } as never);
    vi.mocked(prisma.courseModule.create).mockResolvedValue({ id: MODULE } as never);
    const ok = await createModule(makeRequest("http://localhost/api/modules", { method: "POST", body: { courseId: COURSE, title: "Chapitre 2", order: 1 } }));
    expect(ok.status).toBe(201);

    vi.mocked(prisma.teacherProfile.findUnique).mockResolvedValue({ id: "autre" } as never);
    const refused = await createModule(makeRequest("http://localhost/api/modules", { method: "POST", body: { courseId: COURSE, title: "Chapitre 3", order: 2 } }));
    expect(refused.status).toBe(403);
    expect(prisma.courseModule.create).toHaveBeenCalledTimes(1);
  });

  it("retrait prudent : refusé (409) si des élèves ont suivi une leçon du module, accepté sinon", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA }));
    vi.mocked(prisma.courseModule.findUnique).mockResolvedValue({ id: MODULE, course: course("t1") } as never);
    vi.mocked(prisma.lessonCompletion.count).mockResolvedValueOnce(3);
    const blocked = await deleteModule(makeRequest(`http://localhost/api/modules/${MODULE}`, { method: "DELETE" }), params);
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).code).toBe("MODULE_HAS_PROGRESS");
    expect(prisma.courseModule.delete).not.toHaveBeenCalled();

    vi.mocked(prisma.lessonCompletion.count).mockResolvedValueOnce(0);
    const done = await deleteModule(makeRequest(`http://localhost/api/modules/${MODULE}`, { method: "DELETE" }), params);
    expect(done.status).toBe(200);
    expect(prisma.courseModule.delete).toHaveBeenCalledWith({ where: { id: MODULE } });
  });

  it("refuse l'ajout de leçon aux rôles non autorisés", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("PARENT"));
    const res = await createLesson(makeRequest(`http://localhost/api/modules/${MODULE}/lessons`, { method: "POST", body: { title: "Leçon", content: "x", order: 0 } }), params);
    expect(res.status).toBe(403);
    expect(prisma.lesson.create).not.toHaveBeenCalled();
  });
});
