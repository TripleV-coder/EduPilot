import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createApiHandler } from "@/lib/api/api-helpers";

const DAY_MAP: Record<string, number> = {
  lundi: 1,
  mardi: 2,
  mercredi: 3,
  jeudi: 4,
  vendredi: 5,
  samedi: 6,
};

const ALLOWED_ROLES = ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR"];

/**
 * POST /api/import/schedules
 * Importer des emplois du temps pour une classe
 */
export const POST = createApiHandler(
  async (request, context) => {
    const session = context.session;

    const body = await request.json();
    const { classId, data, replaceExisting = false } = body;

    if (!classId || !Array.isArray(data)) {
      return NextResponse.json(
        { error: "classId et data (tableau) sont requis" },
        { status: 400 }
      );
    }

    // Verify class exists
    const classData = await prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, schoolId: true },
    });

    if (!classData) {
      return NextResponse.json({ error: "Classe introuvable" }, { status: 404 });
    }
    if (classData.schoolId !== getActiveSchoolId(session)) {
      return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
    }

    // Preload classSubjects for this class to match by subject code
    const classSubjects = await prisma.classSubject.findMany({
      where: { classId },
      include: { subject: { select: { code: true } } },
    });

    const csMap: Record<string, string> = {};
    for (const cs of classSubjects) {
      csMap[cs.subject.code.toLowerCase()] = cs.id;
    }

    // Heure « 8:00 », « 08h00 », « 8h » → « 08:00 » ; null si illisible
    const toTime = (value: unknown): string | null => {
      const m = String(value ?? "").trim().toLowerCase().match(/^(\d{1,2})\s*[:h]\s*(\d{2})?$/);
      if (!m) return null;
      const h = Number(m[1]);
      const min = Number(m[2] ?? "0");
      if (h > 23 || min > 59) return null;
      return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
    };

    const errors: Array<{ row: number; field?: string; message: string }> = [];
    const schedulesToCreate: Array<{
      classId: string;
      classSubjectId: string | null;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      room: string | null;
    }> = [];

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      const rowIndex = i + 1;

      // Validate jour
      const jour = (row.jour || "").toString().toLowerCase().trim();
      const dayOfWeek = DAY_MAP[jour];
      if (!dayOfWeek) {
        errors.push({ row: rowIndex, message: `Jour invalide: "${row.jour}"` });
        continue;
      }

      // Validate times
      const startTime = toTime(row.heure_debut);
      const endTime = toTime(row.heure_fin);
      if (!startTime || !endTime) {
        errors.push({ row: rowIndex, field: "heure_debut", message: "Heures de début et de fin requises, au format 08:00 ou 8h00" });
        continue;
      }
      if (endTime <= startTime) {
        errors.push({ row: rowIndex, field: "heure_fin", message: "L'heure de fin doit suivre l'heure de début" });
        continue;
      }

      // Match classSubject by subject code (une matière inconnue de la classe est signalée, jamais devinée)
      const matiere = (row.matiere || "").toString().toLowerCase().trim();
      const classSubjectId = matiere ? csMap[matiere] || null : null;
      if (matiere && !classSubjectId) {
        errors.push({ row: rowIndex, field: "matiere", message: `Matière « ${row.matiere} » inconnue pour cette classe (code de la matière attendu)` });
        continue;
      }

      schedulesToCreate.push({
        classId,
        classSubjectId,
        dayOfWeek,
        startTime,
        endTime,
        room: row.salle ? row.salle.toString() : null,
      });
    }

    // Tout ou rien (comme les autres imports, N46) : au moindre défaut, rien n'est écrit
    if (errors.length > 0) {
      return NextResponse.json({ error: "Import refusé : corrigez le fichier.", errors }, { status: 422 });
    }

    // Safe mode by default: update/create rows without deleting existing planning.
    // Full replace is available with replaceExisting=true.
    await prisma.$transaction(async (tx) => {
      if (replaceExisting) {
        await tx.schedule.deleteMany({ where: { classId } });
        if (schedulesToCreate.length > 0) {
          await tx.schedule.createMany({ data: schedulesToCreate });
        }
        return;
      }

      for (const schedule of schedulesToCreate) {
        const existing = await tx.schedule.findFirst({
          where: {
            classId: schedule.classId,
            dayOfWeek: schedule.dayOfWeek,
            startTime: schedule.startTime,
            endTime: schedule.endTime,
          },
          select: { id: true },
        });

        if (existing) {
          await tx.schedule.update({
            where: { id: existing.id },
            data: {
              classSubjectId: schedule.classSubjectId,
              room: schedule.room,
            },
          });
        } else {
          await tx.schedule.create({ data: schedule });
        }
      }
    });

    return NextResponse.json({
      imported: schedulesToCreate.length,
      created: schedulesToCreate.length,
      errors,
      replaced: Boolean(replaceExisting),
    });
  },
  { allowedRoles: ALLOWED_ROLES },
);
