import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { isZodError } from "@/lib/is-zod-error";
import prisma from "@/lib/prisma";
import { z } from "zod";
import { logger } from "@/lib/utils/logger";
import { assertModelAccess } from "@/lib/security/tenant";

const updateModuleSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  description: z.string().optional().nullable(),
  order: z.number().int().min(0).optional(),
});

// GET /api/modules/[id] - Get module details
export const GET = createApiHandler(async (request, context) => {
  try {
    const { id } = await context.params;
    const session = context.session;
    const guard = await assertModelAccess(session, "module", id, "Module non trouvé");
    if (guard) return guard;

    const courseModule = await prisma.courseModule.findUnique({
      where: { id: id },
      include: {
        course: {
          include: {
            classSubject: {
              include: {
                subject: true,
              },
            },
          },
        },
        lessons: {
          orderBy: { order: "asc" },
        },
      },
    });

    if (!courseModule) {
      return NextResponse.json({ error: "Module non trouvé" }, { status: 404 });
    }

    // Students only see published courses
    if (session.user.role === "STUDENT" && !courseModule.course.isPublished) {
      return NextResponse.json({ error: "Module non disponible" }, { status: 404 });
    }

    return NextResponse.json(courseModule);
  } catch (error) {
    logger.error(" fetching module:", error as Error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
});

// PATCH /api/modules/[id] - Update module
export const PATCH = createApiHandler(
  async (request, context) => {
  try {
    const { id } = await context.params;
    const session = context.session;
    const guard = await assertModelAccess(session, "module", id, "Module non trouvé");
    if (guard) return guard;

    const body = await request.json();
    const validatedData = updateModuleSchema.parse(body);

    const courseModule = await prisma.courseModule.findUnique({
      where: { id: id },
      include: {
        course: {
          include: {
            classSubject: {
              include: {
                subject: true,
                teacher: true,
              },
            },
          },
        },
      },
    });

    if (!courseModule) {
      return NextResponse.json({ error: "Module non trouvé" }, { status: 404 });
    }

    // Verify ownership if teacher
    if (session.user.role === "TEACHER") {
      const teacherProfile = await prisma.teacherProfile.findUnique({
        where: { userId: session.user.id },
      });

      if (!teacherProfile || courseModule.course.classSubject.teacherId !== teacherProfile.id) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    }

    const updatedModule = await prisma.courseModule.update({
      where: { id: id },
      data: validatedData,
      include: {
        lessons: {
          orderBy: { order: "asc" },
        },
      },
    });

    // Log audit
    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: "UPDATE",
        entity: "CourseModule",
        entityId: id,
      },
    });

    return NextResponse.json(updatedModule);
  } catch (error) {
    if (isZodError(error)) {
      return NextResponse.json({ error: "Données invalides", details: error.issues }, { status: 400 });
    }
    logger.error(" updating module:", error as Error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
  },
  { allowedRoles: ["TEACHER", "SCHOOL_ADMIN", "DIRECTOR"] },
);

// DELETE /api/modules/[id] - Delete module
export const DELETE = createApiHandler(
  async (request, context) => {
  try {
    const { id } = await context.params;
    const session = context.session;
    const guard = await assertModelAccess(session, "module", id, "Module non trouvé");
    if (guard) return guard;

    const courseModule = await prisma.courseModule.findUnique({
      where: { id: id },
      include: {
        course: {
          include: {
            classSubject: {
              include: {
                subject: true,
                teacher: true,
              },
            },
          },
        },
      },
    });

    if (!courseModule) {
      return NextResponse.json({ error: "Module non trouvé" }, { status: 404 });
    }

    // Verify ownership if teacher
    if (session.user.role === "TEACHER") {
      const teacherProfile = await prisma.teacherProfile.findUnique({
        where: { userId: session.user.id },
      });

      if (!teacherProfile || courseModule.course.classSubject.teacherId !== teacherProfile.id) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    }

    // Suppression prudente (DECISIONS §2) : jamais un module dont des élèves ont déjà suivi une leçon
    const followed = await prisma.lessonCompletion.count({ where: { lesson: { moduleId: id } } });
    if (followed > 0) {
      return NextResponse.json(
        { error: `Ce module ne peut pas être supprimé : ${followed} leçon(s) déjà suivie(s) par des élèves. Renommez-le plutôt.`, code: "MODULE_HAS_PROGRESS" },
        { status: 409 }
      );
    }

    await prisma.courseModule.delete({
      where: { id: id },
    });

    // Log audit
    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: "DELETE",
        entity: "CourseModule",
        entityId: id,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error(" deleting module:", error as Error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
  },
  { allowedRoles: ["TEACHER", "SCHOOL_ADMIN", "DIRECTOR"] },
);
