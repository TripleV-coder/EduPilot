/**
 * Historique des modifications de notes (guide 6.3) : chaque saisie, modification, suppression ou
 * correction approuvée est déjà journalisée (`logGradeChanges`, journal d'audit). Cette route les
 * présente pour une classe (et, si demandé, une évaluation) : ancienne valeur, nouvelle valeur, auteur,
 * date, raison.
 *
 * Accès : personnel qui a les droits sur les notes, dans l'école active ; l'enseignant ne voit que les
 * évaluations de ses matières. Rien d'une autre école (filtre sur l'école du journal ET des évaluations).
 */
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";

const GRADE_ACTIONS = ["GRADE_CHANGED", "GRADE_DELETED", "GRADE_CORRECTION_APPROVED"];
const MAX_EVALUATIONS = 300;
const PAGE = 100;

type Snapshot = { value?: number | null; isAbsent?: boolean; isExcused?: boolean; excuseReason?: string | null; evaluationId?: string; studentId?: string; reason?: string | null } | null;

export const GET = createApiHandler(
    async (request, { session }) => {
        const schoolId = getActiveSchoolId(session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 400 });
        const url = new URL(request.url);
        const classId = url.searchParams.get("classId");
        const evaluationId = url.searchParams.get("evaluationId");
        const before = url.searchParams.get("before");
        if (!classId) return NextResponse.json({ error: "Choisissez une classe." }, { status: 400 });

        const evaluations = await prisma.evaluation.findMany({
            where: {
                ...(evaluationId ? { id: evaluationId } : {}),
                classSubject: {
                    classId,
                    class: { schoolId },
                    // L'enseignant ne voit que l'historique de ses matières
                    ...(session.user.role === "TEACHER" ? { teacher: { userId: session.user.id } } : {}),
                },
            },
            orderBy: { date: "desc" },
            take: MAX_EVALUATIONS,
            select: { id: true, title: true, date: true, type: { select: { name: true } }, classSubject: { select: { subject: { select: { name: true } } } } },
        });
        if (evaluations.length === 0) return NextResponse.json({ data: [], nextBefore: null });

        const byEvaluation = new Map(evaluations.map((e) => [e.id, e]));
        const ids = [...byEvaluation.keys()];
        // Curseur « date|id » : un enregistrement de notes écrit toute une classe avec la même date,
        // une pagination sur la seule date sauterait les lignes qui partagent la dernière date.
        const [beforeAt, beforeId] = (before ?? "").split("|");
        const beforeDate = beforeAt && !Number.isNaN(Date.parse(beforeAt)) ? new Date(beforeAt) : null;
        const cursor: Prisma.AuditLogWhereInput | null = beforeDate
            ? beforeId
                ? { OR: [{ createdAt: { lt: beforeDate } }, { createdAt: beforeDate, id: { lt: beforeId } }] }
                : { createdAt: { lt: beforeDate } }
            : null;
        const where: Prisma.AuditLogWhereInput = {
            schoolId,
            entity: "Grade",
            action: { in: GRADE_ACTIONS },
            AND: [
                {
                    OR: ids.flatMap((id) => [
                        { newValues: { path: ["evaluationId"], equals: id } },
                        { oldValues: { path: ["evaluationId"], equals: id } },
                    ]),
                },
                ...(cursor ? [cursor] : []),
            ],
        };
        const rows = await prisma.auditLog.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: PAGE + 1,
            select: { id: true, action: true, createdAt: true, oldValues: true, newValues: true, user: { select: { firstName: true, lastName: true } } },
        });
        const page = rows.slice(0, PAGE);

        const studentIds = [...new Set(page.map((r) => ((r.newValues ?? r.oldValues) as Snapshot)?.studentId).filter((v): v is string => Boolean(v)))];
        const students = await prisma.studentProfile.findMany({
            where: { id: { in: studentIds }, schoolId },
            select: { id: true, user: { select: { firstName: true, lastName: true } } },
        });
        const studentName = new Map(students.map((s) => [s.id, `${s.user.lastName} ${s.user.firstName}`.trim()]));

        const view = (s: Snapshot) => (s ? { value: s.value ?? null, isAbsent: Boolean(s.isAbsent), isExcused: Boolean(s.isExcused), excuseReason: s.excuseReason ?? null } : null);
        return NextResponse.json({
            data: page.map((r) => {
                const after = r.newValues as Snapshot;
                const prior = r.oldValues as Snapshot;
                const evalId = after?.evaluationId ?? prior?.evaluationId ?? "";
                const evaluation = byEvaluation.get(evalId);
                const studentId = after?.studentId ?? prior?.studentId ?? "";
                return {
                    id: r.id,
                    at: r.createdAt,
                    kind: r.action === "GRADE_DELETED" ? "DELETED" : r.action === "GRADE_CORRECTION_APPROVED" ? "CORRECTION" : prior ? "UPDATED" : "CREATED",
                    author: r.user ? `${r.user.firstName} ${r.user.lastName}`.trim() : null,
                    student: { id: studentId, name: studentName.get(studentId) ?? "Élève" },
                    evaluation: evaluation
                        ? { id: evaluation.id, label: evaluation.title || evaluation.type.name, date: evaluation.date, subject: evaluation.classSubject.subject.name }
                        : null,
                    before: view(prior),
                    after: view(after),
                    reason: after?.reason ?? null,
                };
            }),
            nextBefore: rows.length > PAGE ? `${page[page.length - 1].createdAt.toISOString()}|${page[page.length - 1].id}` : null,
        });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR", "TEACHER"] },
);
