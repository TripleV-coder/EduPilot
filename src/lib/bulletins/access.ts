/**
 * Qui peut consulter le bulletin d'un élève pour une période ? Même règle pour la consultation
 * (JSON) et le PDF. Retourne une réponse d'erreur, ou null si l'accès est permis.
 *
 * L'école visée est celle de la PÉRIODE (donc de la classe où l'élève était alors) et non l'école
 * actuelle de l'élève : après un transfert, l'ancien bulletin appartient à l'ancienne école.
 * Aucune exemption pour SUPER_ADMIN (DECISIONS §1) : comme tout membre du personnel, il n'accède
 * qu'à l'école qu'il a sélectionnée. Parents et élèves : écoles de leurs enfants / de leur compte.
 */
import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import prisma from "@/lib/prisma";
import { teacherTeachesStudent } from "@/lib/teachers/taught-classes";
import { getAccessibleSchoolIds, getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { roleSatisfies } from "@/lib/rbac/permissions";
import { bulletinHeldForFamily } from "@/lib/finance/bulletin-hold";

/** École d'une période (null si la période n'existe pas). */
export async function periodSchoolId(periodId: string): Promise<string | null> {
    const period = await prisma.period.findUnique({ where: { id: periodId }, select: { academicYear: { select: { schoolId: true } } } });
    return period?.academicYear.schoolId ?? null;
}

const forbidden = () => NextResponse.json({ error: "Accès refusé" }, { status: 403 });

export async function checkBulletinAccess(session: Session, student: { id: string; userId: string }, periodId: string): Promise<NextResponse | null> {
    const role = session.user.role;
    const schoolId = await periodSchoolId(periodId);
    if (!schoolId) return NextResponse.json({ error: "Période introuvable" }, { status: 404 });

    if (role === "PARENT" || role === "STUDENT") {
        if (!getAccessibleSchoolIds(session).includes(schoolId)) return forbidden();
    } else if (schoolId !== getActiveSchoolId(session)) {
        return forbidden();
    }

    if (role === "STUDENT") {
        if (student.userId !== session.user.id) return forbidden();
    } else if (role === "PARENT") {
        const parentProfile = await prisma.parentProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
        if (!parentProfile) return NextResponse.json({ error: "Profil parent non trouvé" }, { status: 403 });
        const isParentOf = await prisma.parentStudent.findUnique({ where: { parentId_studentId: { parentId: parentProfile.id, studentId: student.id } } });
        if (!isParentOf) return forbidden();
    } else if (!roleSatisfies(role, ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER"])) {
        return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
    }
    // Enseignant : seulement les élèves de ses classes
    if (role === "TEACHER" && !(await teacherTeachesStudent(session.user.id, student.id))) {
        return NextResponse.json({ error: "Accès refusé : cet élève n'est pas dans vos classes" }, { status: 403 });
    }
    // Option de l'école : bulletin retenu tant que les frais obligatoires ne sont pas payés
    return bulletinHeldForFamily(role, student.id, schoolId);
}
