import { NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { createApiHandler } from "@/lib/api/api-helpers";
import prisma from "@/lib/prisma";
import { checkBulletinAccess, periodSchoolId } from "@/lib/bulletins/access";
import { BusyError, TimeoutError, withComputeLimit } from "@/lib/bulletins/model/limits";
import { generateBulletinPdf } from "@/lib/bulletins/generate";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { logger } from "@/lib/utils/logger";

const MAX_CLASS_BULLETINS = 120;

const pdfHeaders = (fileName: string, source: string) => ({
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="${fileName || "bulletin"}.pdf"`,
    "Cache-Control": "private, no-store",
    "X-Bulletin-Source": source,
});

/**
 * GET /api/bulletins/pdf?studentId=&periodId= : le bulletin PDF de l'élève, écrit sur le modèle
 * de l'école (ou bulletin standard si l'école n'a pas de modèle pour cette classe).
 * GET /api/bulletins/pdf?classId=&periodId= : tous les bulletins de la classe en un seul PDF.
 *
 * Refus expliqué (422 / 409) si une matière, une case ou une note manque, si un texte ne tient pas,
 * ou si le modèle n'est pas encore prouvé : aucun bulletin approximatif n'est jamais produit.
 */
export const GET = createApiHandler(async (request, context) => {
    try {
        const { searchParams } = new URL(request.url);
        const studentId = searchParams.get("studentId");
        const classId = searchParams.get("classId");
        const periodId = searchParams.get("periodId");
        if (!periodId || (!studentId && !classId)) return NextResponse.json({ error: "Choisissez un élève (ou une classe) et une période." }, { status: 400 });

        if (studentId) {
            const student = await prisma.studentProfile.findUnique({ where: { id: studentId }, select: { id: true, userId: true } });
            if (!student) return NextResponse.json({ error: "Élève non trouvé" }, { status: 404 });
            const denied = await checkBulletinAccess(context.session, student, periodId);
            if (denied) return denied;
            // École de la période (défense en profondeur : le bulletin doit appartenir à cette école)
            const school = await periodSchoolId(periodId);
            const result = await withComputeLimit(() => generateBulletinPdf(school, studentId, periodId), 60_000).catch((error) => {
                if (error instanceof BusyError || error instanceof TimeoutError) return { ok: false as const, status: 503, error: error.message, refusals: [] };
                throw error;
            });
            if (!result.ok) return NextResponse.json({ error: result.error, refusals: result.refusals.map((r) => r.message) }, { status: result.status });
            return new NextResponse(new Uint8Array(result.pdf), { headers: pdfHeaders(result.fileName, result.source) });
        }

        // Toute la classe : réservé au personnel de l'école active
        const role = context.session.user.role;
        if (!["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "NETWORK_ADMIN"].includes(role)) return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
        const klass = await prisma.class.findFirst({ where: { id: classId as string, deletedAt: null }, select: { id: true, schoolId: true, name: true } });
        if (!klass || klass.schoolId !== getActiveSchoolId(context.session)) return NextResponse.json({ error: "Classe introuvable" }, { status: 404 });
        const period = await prisma.period.findFirst({ where: { id: periodId, academicYear: { schoolId: klass.schoolId } }, select: { id: true, academicYearId: true } });
        if (!period) return NextResponse.json({ error: "Période introuvable" }, { status: 404 });
        const enrollments = await prisma.enrollment.findMany({
            where: { classId: klass.id, academicYearId: period.academicYearId, deletedAt: null, status: { in: ["ACTIVE", "COMPLETED", "GRADUATED"] } },
            select: { student: { select: { id: true, schoolId: true, userId: true, user: { select: { firstName: true, lastName: true } } } } },
        });
        const students = [...new Map(enrollments.map((e) => [e.student.id, e.student])).values()].sort((a, b) => a.user.lastName.localeCompare(b.user.lastName, "fr"));
        if (students.length === 0) return NextResponse.json({ error: "Aucun élève dans cette classe pour cette période." }, { status: 404 });

        if (students.length > MAX_CLASS_BULLETINS) {
            return NextResponse.json({ error: `Cette classe a ${students.length} élèves : au plus ${MAX_CLASS_BULLETINS} bulletins à la fois. Produisez les bulletins élève par élève.` }, { status: 422 });
        }
        const fileCache = new Map<string, Uint8Array>();
        const merged = await PDFDocument.create();
        const refused: string[] = [];
        for (const student of students) {
            const denied = await checkBulletinAccess(context.session, student, periodId);
            if (denied) return denied;
            const result = await withComputeLimit(() => generateBulletinPdf(klass.schoolId, student.id, periodId, { fileCache }), 60_000).catch((error) => {
                if (error instanceof BusyError || error instanceof TimeoutError) return { ok: false as const, status: 503, error: error.message, refusals: [] };
                throw error;
            });
            if (!result.ok) {
                refused.push(...result.refusals.map((r) => r.message), ...(result.refusals.length === 0 ? [`${student.user.lastName} ${student.user.firstName} : ${result.error}`] : []));
                continue;
            }
            const doc = await PDFDocument.load(result.pdf);
            for (const page of await merged.copyPages(doc, doc.getPageIndices())) merged.addPage(page);
        }
        if (refused.length > 0) {
            return NextResponse.json({ error: "Les bulletins de la classe ne peuvent pas tous être produits : corrigez d'abord ce qui est signalé.", refusals: refused }, { status: 422 });
        }
        return new NextResponse(new Uint8Array(await merged.save()), { headers: pdfHeaders(`bulletins-${klass.name}`.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase(), "CLASSE") });
    } catch (error) {
        logger.error("Erreur lors de la production du bulletin PDF", error as Error);
        return NextResponse.json({ error: "Erreur lors de la production du bulletin" }, { status: 500 });
    }
});
