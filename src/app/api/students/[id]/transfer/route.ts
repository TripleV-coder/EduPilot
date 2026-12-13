/**
 * POST /api/students/[id]/transfer — transfert vers un autre site du réseau
 * (CM2 → collège, annexe ↔ principal, etc.).
 *
 * Callers : direction / admin école / réseau. Schéma : Enrollment TRANSFERRED,
 * StudentProfile.schoolId. Instruction : aligner le Bénin, seul EducMaster reste.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { createApiHandler } from "@/lib/api/api-helpers";
import { canAccessSchool } from "@/lib/api/tenant-isolation";
import prisma from "@/lib/prisma";
import { TransferError, transferStudent } from "@/lib/students/transfer";

const bodySchema = z.object({
  targetSchoolId: z.string().min(1),
  targetClassId: z.string().min(1),
  reason: z.string().max(500).optional(),
});

export const POST = createApiHandler(
  async (request, context) => {
    const { id: studentId } = await context.params;
    const session = context.session;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Établissement et classe de destination requis." }, { status: 400 });
    }

    const student = await prisma.studentProfile.findUnique({
      where: { id: studentId },
      select: { schoolId: true, deletedAt: true },
    });
    if (!student || student.deletedAt) {
      return NextResponse.json({ error: "Élève introuvable" }, { status: 404 });
    }

    if (session.user.role !== "SUPER_ADMIN") {
      if (!canAccessSchool(session, student.schoolId)) {
        return NextResponse.json({ error: "Cet élève ne relève pas de votre établissement." }, { status: 403 });
      }
      if (!canAccessSchool(session, parsed.data.targetSchoolId)) {
        return NextResponse.json(
          { error: "Vous n'avez pas accès à l'établissement de destination." },
          { status: 403 },
        );
      }
    }

    try {
      const result = await transferStudent({
        studentId,
        targetSchoolId: parsed.data.targetSchoolId,
        targetClassId: parsed.data.targetClassId,
        actorId: session.user.id,
        reason: parsed.data.reason,
      });
      return NextResponse.json({ success: true, ...result });
    } catch (error) {
      if (error instanceof TransferError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }
  },
  // NETWORK_ADMIN satisfait SCHOOL_ADMIN via roleSatisfies
  { allowedRoles: ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR"] },
);
