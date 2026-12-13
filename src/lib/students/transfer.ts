/**
 * Transfert d'un élève vers un autre établissement du même réseau (annexe /
 * collège après CM2, etc.). Clôture l'inscription ACTIVE en TRANSFERRED,
 * bascule la fiche élève, crée l'inscription cible.
 *
 * Callers : POST /api/students/[id]/transfer (NETWORK_ADMIN / SCHOOL_ADMIN
 * avec accès aux deux écoles). Schéma : Enrollment.status TRANSFERRED,
 * StudentProfile.schoolId.
 */
import prisma from "@/lib/prisma";
import { logger } from "@/lib/utils/logger";
import { createAuditLog } from "@/lib/security/audit-log";

export class TransferError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 404 | 409 = 400) {
    super(message);
  }
}

export interface TransferInput {
  studentId: string;
  targetSchoolId: string;
  targetClassId: string;
  actorId: string;
  reason?: string;
}

export interface TransferResult {
  enrollmentId: string;
  previousSchoolId: string;
  targetSchoolId: string;
}

export async function transferStudent(input: TransferInput): Promise<TransferResult> {
  const student = await prisma.studentProfile.findUnique({
    where: { id: input.studentId },
    select: {
      id: true,
      schoolId: true,
      deletedAt: true,
      enrollments: {
        where: { status: "ACTIVE", deletedAt: null },
        select: { id: true },
        take: 5,
      },
    },
  });
  if (!student || student.deletedAt) throw new TransferError("Élève introuvable", 404);
  if (student.schoolId === input.targetSchoolId) {
    throw new TransferError(
      "L'élève est déjà dans cet établissement : utilisez une promotion ou un changement de classe.",
    );
  }

  const [sourceSchool, targetSchool] = await Promise.all([
    prisma.school.findUnique({
      where: { id: student.schoolId },
      select: { organizationId: true },
    }),
    prisma.school.findUnique({
      where: { id: input.targetSchoolId },
      select: { organizationId: true },
    }),
  ]);
  if (!sourceSchool || !targetSchool) {
    throw new TransferError("Établissement introuvable", 404);
  }
  if (
    !sourceSchool.organizationId ||
    !targetSchool.organizationId ||
    sourceSchool.organizationId !== targetSchool.organizationId
  ) {
    throw new TransferError(
      "Le transfert n'est possible qu'entre établissements du même réseau (même organisation).",
    );
  }

  const targetClass = await prisma.class.findFirst({
    where: { id: input.targetClassId, schoolId: input.targetSchoolId, deletedAt: null },
    select: { id: true, schoolId: true },
  });
  if (!targetClass) {
    throw new TransferError("Classe cible introuvable dans l'établissement de destination", 404);
  }

  const targetYear = await prisma.academicYear.findFirst({
    where: { schoolId: input.targetSchoolId, isCurrent: true },
    select: { id: true },
  });
  if (!targetYear) {
    throw new TransferError("Aucune année scolaire courante dans l'établissement de destination");
  }

  const currentEnrollment = student.enrollments[0] ?? null;
  const previousSchoolId = student.schoolId;

  // De l'argent en route vers l'école d'origine : la confirmation tardive
  // serait refusée (élève et frais de deux écoles), la famille paierait pour rien.
  const inFlight = await prisma.payment.count({
    where: { studentId: student.id, status: "PENDING", deletedAt: null, fee: { schoolId: previousSchoolId } },
  });
  if (inFlight > 0) {
    throw new TransferError(
      "Un paiement en ligne est encore en attente pour cet élève dans son établissement actuel. Attendez sa confirmation ou son échec avant le transfert.",
      409,
    );
  }

  const enrollment = await prisma.$transaction(async (tx) => {
    if (currentEnrollment) {
      const closed = await tx.enrollment.updateMany({
        where: { id: currentEnrollment.id, status: "ACTIVE" },
        data: { status: "TRANSFERRED" },
      });
      if (closed.count === 0) {
        throw new TransferError("L'inscription actuelle a déjà été clôturée");
      }
    }

    // La fiche ET le compte : les contrôles d'accès lisent `user.schoolId`
    // (fiche élève, connexion de l'élève). Sans cela, l'école d'accueil ne
    // voyait pas l'élève et l'école d'origine le gardait.
    const profile = await tx.studentProfile.update({
      where: { id: student.id },
      data: { schoolId: input.targetSchoolId },
      select: { userId: true },
    });
    await tx.user.update({
      where: { id: profile.userId },
      data: { schoolId: input.targetSchoolId },
    });

    return tx.enrollment.create({
      data: {
        studentId: student.id,
        classId: targetClass.id,
        academicYearId: targetYear.id,
        status: "ACTIVE",
      },
      select: { id: true },
    });
  });

  await createAuditLog({
    userId: input.actorId,
    schoolId: input.targetSchoolId,
    action: "STUDENT_TRANSFER",
    entity: "StudentProfile",
    entityId: student.id,
    oldValues: { schoolId: previousSchoolId, enrollmentId: currentEnrollment?.id ?? null },
    newValues: {
      schoolId: input.targetSchoolId,
      classId: input.targetClassId,
      enrollmentId: enrollment.id,
      reason: input.reason ?? null,
    },
  });

  logger.info("Transfert élève", {
    studentId: student.id,
    from: previousSchoolId,
    to: input.targetSchoolId,
    by: input.actorId,
  });

  return {
    enrollmentId: enrollment.id,
    previousSchoolId,
    targetSchoolId: input.targetSchoolId,
  };
}
