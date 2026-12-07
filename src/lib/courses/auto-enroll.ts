import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Inscription automatique aux cours en ligne (0c). Un cours publié est suivi
 * par toute la classe : les élèves inscrits (statut ACTIVE) dans la classe du
 * cours le sont au moment de la publication, et un élève arrivé ensuite l'est
 * à son premier accès. Rien n'est demandé à l'élève.
 */
export async function enrollActiveClassStudents(db: Db, courseId: string, classId: string): Promise<number> {
    const students = await db.enrollment.findMany({
        where: { classId, status: "ACTIVE" },
        select: { studentId: true },
    });
    if (students.length === 0) return 0;
    const created = await db.courseEnrollment.createMany({
        data: students.map((s) => ({ courseId, studentId: s.studentId, progress: 0 })),
        skipDuplicates: true,
    });
    return created.count;
}

/**
 * Inscription au premier accès : seulement si le cours est publié et que
 * l'élève est inscrit (ACTIVE) dans la classe du cours. Renvoie l'inscription
 * au cours, ou null si l'élève n'y a pas droit.
 */
export async function ensureCourseEnrollment(
    db: Db,
    input: { courseId: string; studentId: string; classId: string; isPublished: boolean },
) {
    const existing = await db.courseEnrollment.findUnique({
        where: { courseId_studentId: { courseId: input.courseId, studentId: input.studentId } },
    });
    if (existing) return existing;
    if (!input.isPublished) return null;
    const inClass = await db.enrollment.findFirst({
        where: { classId: input.classId, studentId: input.studentId, status: "ACTIVE" },
        select: { id: true },
    });
    if (!inClass) return null;
    return db.courseEnrollment.upsert({
        where: { courseId_studentId: { courseId: input.courseId, studentId: input.studentId } },
        create: { courseId: input.courseId, studentId: input.studentId, progress: 0 },
        update: {},
    });
}
