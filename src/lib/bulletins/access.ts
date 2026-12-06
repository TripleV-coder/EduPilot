/**
 * Qui peut consulter le bulletin d'un élève ? Même règle pour la consultation (JSON) et le PDF.
 * Retourne une réponse d'erreur, ou null si l'accès est permis.
 */
import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import prisma from "@/lib/prisma";
import { teacherTeachesStudent } from "@/lib/teachers/taught-classes";
import { canAccessSchool, getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { roleSatisfies } from "@/lib/rbac/permissions";
import { bulletinHeldForFamily } from "@/lib/finance/bulletin-hold";

export async function checkBulletinAccess(session: Session, student: { id: string; schoolId: string; userId: string }): Promise<NextResponse | null> {
    const role = session.user.role;
    // Parent multi-écoles : accès via les écoles des enfants ; personnel : école active
    if (role === "PARENT" || role === "STUDENT") {
        if (!canAccessSchool(session, student.schoolId)) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    } else if (role !== "SUPER_ADMIN" && student.schoolId !== getActiveSchoolId(session)) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }

    if (role === "STUDENT") {
        if (student.userId !== session.user.id) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    } else if (role === "PARENT") {
        const parentProfile = await prisma.parentProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
        if (!parentProfile) return NextResponse.json({ error: "Profil parent non trouvé" }, { status: 403 });
        const isParentOf = await prisma.parentStudent.findUnique({ where: { parentId_studentId: { parentId: parentProfile.id, studentId: student.id } } });
        if (!isParentOf) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    } else if (!roleSatisfies(role, ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER"])) {
        return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
    }
    // Enseignant : seulement les élèves de ses classes
    if (role === "TEACHER" && !(await teacherTeachesStudent(session.user.id, student.id))) {
        return NextResponse.json({ error: "Accès refusé : cet élève n'est pas dans vos classes" }, { status: 403 });
    }
    // Option de l'école : bulletin retenu tant que les frais obligatoires ne sont pas payés
    return bulletinHeldForFamily(role, student.id, student.schoolId);
}
