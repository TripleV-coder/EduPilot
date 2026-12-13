import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { z } from "zod";
import { createApiHandler } from "@/lib/api/api-helpers";
import { Permission } from "@/lib/rbac/permissions";
import {
  HEALTH_READ_ROLES,
  HEALTH_RECORD_WRITE_ROLES,
  HEALTH_STAFF_ROLES,
  ensureStudentHealthAccess,
  getOwnStudentProfile,
  requireHealthRole,
} from "@/lib/health/access";

const createMedicalRecordSchema = z.object({
  studentId: z.string().cuid(),
  bloodType: z.string().optional(),
  medicalHistory: z.string().optional(),
  medications: z.array(z.string()).optional(),
  conditions: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

export const GET = createApiHandler(
  async (request: NextRequest, { session }): Promise<NextResponse> => {
    // Additional health-specific role check
    const roleError = requireHealthRole(session, HEALTH_READ_ROLES);
    if (roleError) return roleError;

    const { searchParams } = new URL(request.url);
    const studentId = searchParams.get("studentId");

    let targetStudentId = studentId;
    if (session.user.role === "STUDENT") {
      const ownStudentProfile = await getOwnStudentProfile(session.user.id);
      if (!ownStudentProfile) {
        return NextResponse.json({ error: "Profil étudiant non trouvé" }, { status: 404 });
      }
      targetStudentId = ownStudentProfile.id;
    }

    if (!targetStudentId) {
      return NextResponse.json(
        { error: "studentId requis" },
        { status: 400 }
      );
    }

    const access = await ensureStudentHealthAccess(session, targetStudentId);
    if ("response" in access) return access.response!;

    const medicalRecord = await prisma.medicalRecord.findUnique({
      where: { studentId: targetStudentId },
      include: {
        student: {
          include: {
            user: {
              select: {
                firstName: true,
                lastName: true,
              },
            },
          },
        },
        allergies: true,
        vaccinations: {
          orderBy: { dateGiven: "desc" },
        },
        emergencyContacts: {
          orderBy: { isPrimary: "desc" },
        },
      },
    });

    if (!medicalRecord) {
      return NextResponse.json(
        { error: "Dossier médical non trouvé" },
        { status: 404 }
      );
    }

    return NextResponse.json(medicalRecord);
  },
  {
    requireAuth: true,
    requiredPermissions: [Permission.MEDICAL_READ],
  }
);

export const POST = createApiHandler(
  async (request: NextRequest, { session }): Promise<NextResponse> => {
    // Personnel de santé : création ou mise à jour. Parent : OUVERTURE seule du
    // dossier de son enfant (décision du 2026-12-06) — il ne peut jamais
    // écraser ce que l'infirmerie a saisi.
    const roleError = requireHealthRole(session, HEALTH_RECORD_WRITE_ROLES);
    if (roleError) return roleError;
    const staff = (HEALTH_STAFF_ROLES as readonly string[]).includes(session.user.role);

    const body = await request.json();
    const validatedData = createMedicalRecordSchema.parse(body);

    const access = await ensureStudentHealthAccess(session, validatedData.studentId);
    if ("response" in access) return access.response!;

    if (!staff) {
      const existing = await prisma.medicalRecord.findUnique({ where: { studentId: validatedData.studentId }, select: { id: true } });
      if (existing) {
        return NextResponse.json(
          { error: "Le dossier médical existe déjà : seul le personnel de santé peut le modifier." },
          { status: 409 }
        );
      }
      const created = await prisma.medicalRecord.create({
        data: {
          studentId: validatedData.studentId,
          bloodType: validatedData.bloodType,
          medicalHistory: validatedData.medicalHistory,
          medications: validatedData.medications || [],
          conditions: validatedData.conditions || [],
          notes: validatedData.notes,
        },
      });
      await prisma.auditLog.create({
        data: {
          userId: session.user.id,
          action: "CREATE_MEDICAL_RECORD",
          entity: "MedicalRecord",
          entityId: created.id,
          newValues: { ...validatedData, by: "PARENT" },
        },
      });
      return NextResponse.json(created, { status: 201 });
    }

    const medicalRecord = await prisma.medicalRecord.upsert({
      where: { studentId: validatedData.studentId },
      create: {
        studentId: validatedData.studentId,
        bloodType: validatedData.bloodType,
        medicalHistory: validatedData.medicalHistory,
        medications: validatedData.medications || [],
        conditions: validatedData.conditions || [],
        notes: validatedData.notes,
      },
      update: {
        bloodType: validatedData.bloodType,
        medicalHistory: validatedData.medicalHistory,
        medications: validatedData.medications || [],
        conditions: validatedData.conditions || [],
        notes: validatedData.notes,
      },
      include: {
        student: {
          include: {
            user: {
              select: {
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: "UPDATE_MEDICAL_RECORD",
        entity: "MedicalRecord",
        entityId: medicalRecord.id,
        newValues: validatedData,
      },
    });

    return NextResponse.json(medicalRecord, { status: 201 });
  },
  {
    requireAuth: true,
    requiredPermissions: [Permission.MEDICAL_READ],
  }
);
