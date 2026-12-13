import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { isZodError } from "@/lib/is-zod-error";
import prisma from "@/lib/prisma";
import { enrollActiveClassStudents, ensureCourseEnrollment } from "@/lib/courses/auto-enroll";
import { z } from "zod";
import { logger } from "@/lib/utils/logger";
import { assertModelAccess } from "@/lib/security/tenant";

const updateCourseSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  description: z.string().optional(),
  thumbnail: z.string().url().optional(),
  isPublished: z.boolean().optional(),
});

// GET /api/courses/[id] - Get course details
export const GET = createApiHandler(
  async (request, context) => {
  try {
    const { id } = await context.params;
    const session = context.session;
const guard = await assertModelAccess(session, "course", id, "Cours non trouvé");
    if (guard) return guard;

    const course = await prisma.course.findUnique({
      where: { id: id },
      include: {
        classSubject: {
          include: {
            subject: true,
            class: {
              include: {
                classLevel: true,
              },
            },
            teacher: {
              include: {
                user: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true,
                  },
                },
              },
            },
          },
        },
        createdBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
        modules: {
          orderBy: { order: "asc" },
          include: {
            lessons: {
              orderBy: { order: "asc" },
            },
          },
        },
        enrollments: {
          include: {
            student: {
              include: {
                user: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!course) {
      return NextResponse.json({ error: "Cours non trouvé" }, { status: 404 });
    }

    // Students can only see published courses
    if (session.user.role === "STUDENT" && !course.isPublished) {
      return NextResponse.json({ error: "Cours non disponible" }, { status: 404 });
    }

    // If student, include their progress
    if (session.user.role === "STUDENT") {
      const studentProfile = await prisma.studentProfile.findUnique({
        where: { userId: session.user.id },
      });

      if (studentProfile) {
        // Premier accès d'un élève de la classe : inscription automatique (0c)
        const enrollment = await ensureCourseEnrollment(prisma, {
          courseId: id,
          studentId: studentProfile.id,
          classId: course.classSubject.classId,
          isPublished: course.isPublished,
        });

        // Get completed lessons for this course
        const completedLessons = await prisma.lessonCompletion.findMany({
          where: {
            studentId: studentProfile.id,
            lesson: {
              module: {
                courseId: id,
              },
            },
          },
        });

        return NextResponse.json({
          ...course,
          enrollment,
          completedLessons,
        });
      }
    }

    return NextResponse.json(course);
  } catch (error) {
    logger.error(" fetching course:", error as Error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }

  }
);

// PATCH /api/courses/[id] - Update course
export const PATCH = createApiHandler(
  async (request, context) => {
  try {
    const { id } = await context.params;
    const session = context.session;
    const guard = await assertModelAccess(session, "course", id, "Cours non trouvé");
    if (guard) return guard;

    const body = await request.json();
    const validatedData = updateCourseSchema.parse(body);

    const course = await prisma.course.findUnique({
      where: { id: id },
      include: {
        classSubject: {
          include: {
            subject: true,
            teacher: true,
          },
        },
      },
    });

    if (!course) {
      return NextResponse.json({ error: "Cours non trouvé" }, { status: 404 });
    }

    // Verify ownership/assignment
    if (session.user.role === "TEACHER") {
      const teacherProfile = await prisma.teacherProfile.findUnique({
        where: { userId: session.user.id },
      });

      if (!teacherProfile || course.classSubject.teacherId !== teacherProfile.id) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    }

    const wasPublished = course.isPublished;

    const updatedCourse = await prisma.course.update({
      where: { id: id },
      data: validatedData,
      include: {
        modules: {
          include: {
            lessons: true,
          },
        },
      },
    });

    // Log audit
    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: "UPDATE",
        entity: "Course",
        entityId: id,
      },
    });

    // Notify enrolled students if just published
    if (!wasPublished && validatedData.isPublished) {
      // Toute la classe suit le cours dès sa publication (0c)
      await enrollActiveClassStudents(prisma, id, course.classSubject.classId);
      const enrollments = await prisma.enrollment.findMany({
        where: {
          classId: course.classSubject.classId,
          status: "ACTIVE",
        },
        include: {
          student: {
            include: {
              user: {
                select: { id: true },
              },
            },
          },
        },
      });

      await prisma.notification.createMany({
        data: enrollments.map(enrollment => ({
          userId: enrollment.student.user.id,
          type: "INFO",
          title: "Nouveau cours disponible",
          message: `Le cours "${updatedCourse.title}" est maintenant disponible`,
          link: `/dashboard/courses/${id}`,
        })),
      });
    }

    return NextResponse.json(updatedCourse);
  } catch (error) {
    if (isZodError(error)) {
      return NextResponse.json({ error: "Données invalides", details: error.issues }, { status: 400 });
    }
    logger.error(" updating course:", error as Error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }

  },
  { allowedRoles: ["TEACHER", "SCHOOL_ADMIN", "DIRECTOR"] }
);

// DELETE /api/courses/[id] - Delete course
export const DELETE = createApiHandler(
  async (request, context) => {
  try {
    const { id } = await context.params;
    const session = context.session;
    // Isolation par établissement (balayage du Lot 4) : sans ce garde, un
    // administrateur de n'importe quelle école supprimait le cours d'une autre.
    const guard = await assertModelAccess(session, "course", id, "Cours non trouvé");
    if (guard) return guard;

    const course = await prisma.course.findUnique({
      where: { id: id },
      include: {
        classSubject: {
          include: {
            subject: true,
            teacher: true,
          },
        },
      },
    });

    if (!course) {
      return NextResponse.json({ error: "Cours non trouvé" }, { status: 404 });
    }

    // Verify ownership
    if (session.user.role === "TEACHER") {
      const teacherProfile = await prisma.teacherProfile.findUnique({
        where: { userId: session.user.id },
      });

      if (!teacherProfile || course.classSubject.teacherId !== teacherProfile.id) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    }

    await prisma.course.delete({
      where: { id: id },
    });

    // Log audit
    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: "DELETE",
        entity: "Course",
        entityId: id,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error(" deleting course:", error as Error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }

  },
  { allowedRoles: ["TEACHER", "SCHOOL_ADMIN", "DIRECTOR"] }
);
