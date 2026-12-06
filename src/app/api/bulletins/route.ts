import { NextResponse } from "next/server";
import { teacherTeachesStudent } from "@/lib/teachers/taught-classes";
import { createApiHandler } from "@/lib/api/api-helpers";
import prisma from "@/lib/prisma";
import { buildBulletinFrom, loadBulletinStudent } from "@/lib/bulletins/build-bulletin";
import { loadBulletinPresentation } from "@/lib/bulletins/presentation";
import { logger } from "@/lib/utils/logger";
import { canAccessSchool, getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { roleSatisfies } from "@/lib/rbac/permissions";
import { bulletinHeldForFamily } from "@/lib/finance/bulletin-hold";

export const GET = createApiHandler(
  async (request, context) => {
  try {
    const session = context.session;
const { searchParams } = new URL(request.url);
    const studentId = searchParams.get("studentId");
    const periodId = searchParams.get("periodId");

    if (!studentId || !periodId) {
      return NextResponse.json(
        { error: "studentId et periodId sont requis" },
        { status: 400 }
      );
    }

    // Get student info
    const student = await loadBulletinStudent(studentId, periodId);

    if (!student) {
      return NextResponse.json({ error: "Élève non trouvé" }, { status: 404 });
    }

    // Parent multi-écoles : accès via les écoles des enfants (canAccessSchool),
    // pas seulement l'école active de session. Staff : école active.
    const userRole = session.user.role;
    if (userRole === "PARENT" || userRole === "STUDENT") {
      if (!canAccessSchool(session, student.schoolId)) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    } else if (session.user.role !== "SUPER_ADMIN" && student.schoolId !== getActiveSchoolId(session)) {
      return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }

    // Vérification d'accès selon le rôle
    if (userRole === "STUDENT") {
      // Un élève ne peut accéder qu'à son propre bulletin
      if (student.userId !== session.user.id) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    } else if (userRole === "PARENT") {
      // Un parent ne peut accéder qu'aux bulletins de ses enfants
      const parentProfile = await prisma.parentProfile.findUnique({
        where: { userId: session.user.id },
        select: { id: true },
      });
      if (!parentProfile) {
        return NextResponse.json({ error: "Profil parent non trouvé" }, { status: 403 });
      }
      const isParentOf = await prisma.parentStudent.findUnique({
        where: { parentId_studentId: { parentId: parentProfile.id, studentId } },
      });
      if (!isParentOf) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    } else if (!roleSatisfies(userRole, ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER"])) {
      return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
    }
    // Enseignant (MS-02) : seulement les élèves de ses classes
    if (session.user.role === "TEACHER" && !(await teacherTeachesStudent(session.user.id, studentId))) {
      return NextResponse.json({ error: "Accès refusé : cet élève n'est pas dans vos classes" }, { status: 403 });
    }

    // Opt-in commercial (défaut OFF = notes MESTFP 2017/2025)
    const held = await bulletinHeldForFamily(userRole, studentId, student.schoolId);
    if (held) return held;

    const bulletin = await buildBulletinFrom(student, studentId, periodId);
    if (!bulletin) {
      return NextResponse.json({ error: "Inscription non trouvée" }, { status: 404 });
    }

    // Modèle et réglages de l'école + scellé de signature (même règle pour toutes les routes de bulletin)
    // École de la classe de la période (l'élève a pu changer d'école depuis)
    const presentation = await loadBulletinPresentation(bulletin.class.schoolId, studentId, periodId, bulletin);

    return NextResponse.json({ ...bulletin, ...presentation });
  } catch (error) {
    logger.error(" generating bulletin:", error as Error);
    return NextResponse.json(
      { error: "Erreur lors de la génération du bulletin" },
      { status: 500 }
    );
  }

  }
);
