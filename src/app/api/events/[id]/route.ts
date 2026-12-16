import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { EventType } from "@prisma/client";
import { isZodError } from "@/lib/is-zod-error";
import { z } from "zod";
import { logger } from "@/lib/utils/logger";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { roleSatisfies } from "@/lib/rbac/permissions";
import { createApiHandler } from "@/lib/api/api-helpers";

/** Mêmes champs et mêmes types que la création (POST /api/events) ; tous facultatifs en modification. */
const eventSchema = z.object({
  title: z.string().min(3, "Le titre doit contenir au moins 3 caractères"),
  description: z.string().nullable().optional(), // null : effacer la description
  type: z.enum(["GENERAL", "SPORTS", "CULTURAL", "ACADEMIC", "FIELD_TRIP", "ASSEMBLY", "PARENT_MEETING", "GRADUATION", "COMPETITION", "WORKSHOP"]),
  startDate: z.string().datetime(),
  endDate: z.string().datetime().nullable(),
  location: z.string().nullable().optional(), // null : effacer le lieu
  maxParticipants: z.number().int().positive().nullable(),
  fee: z.number().nonnegative().nullable(),
  requiresPermission: z.boolean(),
  isPublished: z.boolean(),
}).strict();

export const GET = createApiHandler(async (request, context) => {
    try {
        const session = context.session;
    const { id } = await context.params;

    // École vérifiée AVANT de charger les participants : sous RLS, les élèves
    // d'une autre école sont masqués et le chargement groupé échouait (500 au
    // lieu d'un refus).
    const owner = await prisma.schoolEvent.findUnique({ where: { id }, select: { schoolId: true } });
    if (!owner) {
      return NextResponse.json(
        { error: "Événement non trouvé" },
        { status: 404 }
      );
    }
    if (
      owner.schoolId !== getActiveSchoolId(session)
    ) {
      return NextResponse.json(
        { error: "Accès non autorisé" },
        { status: 403 }
      );
    }

    const event = await prisma.schoolEvent.findUnique({
      where: { id },
      include: {
        createdBy: {
          select: { firstName: true, lastName: true },
        },
        participations: {
          include: {
            student: {
              include: {
                user: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    });

    if (!event) {
      return NextResponse.json(
        { error: "Événement non trouvé" },
        { status: 404 }
      );
    }

    if (
      event.schoolId !== getActiveSchoolId(session)
    ) {
      return NextResponse.json(
        { error: "Accès non autorisé" },
        { status: 403 }
      );
    }

    return NextResponse.json(event);
  
    } catch (error) {
    logger.error("Error fetching event:", error as Error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération de l'événement" },
      { status: 500 }
    );
  }

});

export const PATCH = createApiHandler(async (request, context) => {
    try {
        const session = context.session;
    const { id } = await context.params;

    const allowedRoles = ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR"];
    if (!roleSatisfies(session.user.role as string, allowedRoles)) {
      return NextResponse.json(
        { error: "Accès non autorisé" },
        { status: 403 }
      );
    }

    const existingEvent = await prisma.schoolEvent.findUnique({
      where: { id },
    });

    if (!existingEvent) {
      return NextResponse.json(
        { error: "Événement non trouvé" },
        { status: 404 }
      );
    }

    if (
      existingEvent.schoolId !== getActiveSchoolId(session)
    ) {
      return NextResponse.json(
        { error: "Accès non autorisé" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const validatedData = eventSchema.partial().parse(body);
    const start = validatedData.startDate ? new Date(validatedData.startDate) : existingEvent.startDate;
    const end = validatedData.endDate !== undefined ? (validatedData.endDate ? new Date(validatedData.endDate) : null) : existingEvent.endDate;
    if (end && end < start) {
      return NextResponse.json({ error: "La fin de l'événement précède son début." }, { status: 400 });
    }

    const updatedEvent = await prisma.schoolEvent.update({
      where: { id },
      data: {
        ...(validatedData.title !== undefined ? { title: validatedData.title } : {}),
        ...(validatedData.description !== undefined ? { description: validatedData.description } : {}),
        ...(validatedData.startDate !== undefined ? { startDate: new Date(validatedData.startDate) } : {}),
        ...(validatedData.endDate !== undefined ? { endDate: validatedData.endDate ? new Date(validatedData.endDate) : null } : {}),
        ...(validatedData.location !== undefined ? { location: validatedData.location } : {}),
        ...(validatedData.type !== undefined ? { type: validatedData.type as EventType } : {}),
        ...(validatedData.maxParticipants !== undefined ? { maxParticipants: validatedData.maxParticipants } : {}),
        ...(validatedData.fee !== undefined ? { fee: validatedData.fee } : {}),
        ...(validatedData.requiresPermission !== undefined ? { requiresPermission: validatedData.requiresPermission } : {}),
        ...(validatedData.isPublished !== undefined ? { isPublished: validatedData.isPublished } : {}),
      },
    });

    return NextResponse.json(updatedEvent);
  
    } catch (error: unknown) {
    logger.error("Error updating event:", error as Error);
    if (isZodError(error)) {
      return NextResponse.json(
        { error: "Données invalides", details: error.issues },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour de l'événement" },
      { status: 500 }
    );
  }

});

export const DELETE = createApiHandler(async (request, context) => {
    try {
        const session = context.session;
    const { id } = await context.params;

    const allowedRoles = ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR"];
    if (!roleSatisfies(session.user.role as string, allowedRoles)) {
      return NextResponse.json(
        { error: "Accès non autorisé" },
        { status: 403 }
      );
    }

    const existingEvent = await prisma.schoolEvent.findUnique({
      where: { id },
    });

    if (!existingEvent) {
      return NextResponse.json(
        { error: "Événement non trouvé" },
        { status: 404 }
      );
    }

    if (
      existingEvent.schoolId !== getActiveSchoolId(session)
    ) {
      return NextResponse.json(
        { error: "Accès non autorisé" },
        { status: 403 }
      );
    }

    // Soft delete: unpublish instead of permanently removing
    await prisma.schoolEvent.update({
      where: { id },
      data: { isPublished: false },
    });

    return NextResponse.json({ success: true, archived: true });
  
    } catch (error) {
    logger.error("Error deleting event:", error as Error);
    return NextResponse.json(
      { error: "Erreur lors de la suppression de l'événement" },
      { status: 500 }
    );
  }

});
