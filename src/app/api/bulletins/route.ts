import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { buildBulletinFrom, loadBulletinStudent } from "@/lib/bulletins/build-bulletin";
import { loadBulletinPresentation } from "@/lib/bulletins/presentation";
import { checkBulletinAccess } from "@/lib/bulletins/access";
import { toPrintable } from "@/lib/bulletins/model/printable";
import { logger } from "@/lib/utils/logger";

/**
 * GET /api/bulletins?studentId=&periodId= : contenu du bulletin d'un élève, limité à ce que le
 * bulletin imprime (DECISIONS §9quinquies) : par matière coefficient, MI, devoirs 1 et 2, moyenne ;
 * moyenne générale, rang et effectif, moyenne annuelle (dernier bulletin de l'année) ; état de
 * la signature. Le PDF se télécharge sur /api/bulletins/pdf.
 */
export const GET = createApiHandler(async (request, context) => {
  try {
    const { searchParams } = new URL(request.url);
    const studentId = searchParams.get("studentId");
    const periodId = searchParams.get("periodId");
    if (!studentId || !periodId) {
      return NextResponse.json({ error: "studentId et periodId sont requis" }, { status: 400 });
    }

    const student = await loadBulletinStudent(studentId, periodId);
    if (!student) return NextResponse.json({ error: "Élève non trouvé" }, { status: 404 });

    const denied = await checkBulletinAccess(context.session, { id: student.id, schoolId: student.schoolId, userId: student.userId });
    if (denied) return denied;

    const bulletin = await buildBulletinFrom(student, studentId, periodId);
    if (!bulletin) return NextResponse.json({ error: "Inscription non trouvée" }, { status: 404 });

    // Scellé de signature (école de la classe de la période : l'élève a pu changer d'école depuis)
    const presentation = await loadBulletinPresentation(bulletin.class.schoolId, studentId, periodId, bulletin);
    const printable = toPrintable(bulletin);
    const secondary = printable.cycle !== "PRIMARY";

    return NextResponse.json({
      school: bulletin.school ? { name: bulletin.school.name } : null,
      student: { id: bulletin.student.id, firstName: bulletin.student.firstName, lastName: bulletin.student.lastName, matricule: bulletin.student.matricule },
      class: { id: bulletin.class.id, name: bulletin.class.name, level: bulletin.class.level, cycle: bulletin.class.cycle },
      academicYear: bulletin.academicYear,
      period: bulletin.period,
      subjects: printable.subjects.map((s) => ({
        subjectId: s.subjectId,
        subjectName: s.name,
        coefficient: s.coefficient,
        ...(secondary ? { interroAverage: s.mi, devoir1: s.dev1, devoir2: s.dev2 } : {}),
        average: s.average,
      })),
      generalAverage: bulletin.generalAverage,
      rank: bulletin.rank,
      classSize: bulletin.classSize,
      annual: bulletin.annual ? { average: bulletin.annual.average, isProvisional: bulletin.annual.isProvisional } : null,
      referenceNumber: bulletin.referenceNumber,
      ...presentation,
    });
  } catch (error) {
    logger.error("Erreur lors de la génération du bulletin", error as Error);
    return NextResponse.json({ error: "Erreur lors de la génération du bulletin" }, { status: 500 });
  }
});
