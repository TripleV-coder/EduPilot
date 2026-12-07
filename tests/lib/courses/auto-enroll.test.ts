import { describe, it, expect, vi } from "vitest";
import { enrollActiveClassStudents, ensureCourseEnrollment } from "@/lib/courses/auto-enroll";

function fakeDb() {
    return {
        enrollment: { findMany: vi.fn(), findFirst: vi.fn() },
        courseEnrollment: { createMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn() },
    };
}

describe("inscription automatique aux cours en ligne (0c)", () => {
    it("inscrit tous les élèves actifs de la classe à la publication, sans doublon", async () => {
        const db = fakeDb();
        db.enrollment.findMany.mockResolvedValue([{ studentId: "s1" }, { studentId: "s2" }]);
        db.courseEnrollment.createMany.mockResolvedValue({ count: 2 });
        const n = await enrollActiveClassStudents(db as never, "c1", "k1");
        expect(n).toBe(2);
        expect(db.enrollment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { classId: "k1", status: "ACTIVE" } }));
        expect(db.courseEnrollment.createMany).toHaveBeenCalledWith({
            data: [
                { courseId: "c1", studentId: "s1", progress: 0 },
                { courseId: "c1", studentId: "s2", progress: 0 },
            ],
            skipDuplicates: true,
        });
    });

    it("inscrit au premier accès un élève arrivé après la publication", async () => {
        const db = fakeDb();
        db.courseEnrollment.findUnique.mockResolvedValue(null);
        db.enrollment.findFirst.mockResolvedValue({ id: "e1" });
        db.courseEnrollment.upsert.mockResolvedValue({ id: "ce1" });
        const r = await ensureCourseEnrollment(db as never, { courseId: "c1", studentId: "s3", classId: "k1", isPublished: true });
        expect(r).toEqual({ id: "ce1" });
    });

    it("n'inscrit ni un élève d'une autre classe, ni à un cours non publié", async () => {
        const db = fakeDb();
        db.courseEnrollment.findUnique.mockResolvedValue(null);
        db.enrollment.findFirst.mockResolvedValue(null);
        expect(await ensureCourseEnrollment(db as never, { courseId: "c1", studentId: "s9", classId: "k1", isPublished: true })).toBeNull();
        expect(await ensureCourseEnrollment(db as never, { courseId: "c1", studentId: "s3", classId: "k1", isPublished: false })).toBeNull();
        expect(db.courseEnrollment.upsert).not.toHaveBeenCalled();
    });
});
