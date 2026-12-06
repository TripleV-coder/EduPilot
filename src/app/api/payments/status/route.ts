import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { canAccessSchool } from "@/lib/api/tenant-isolation";
import { getOwnStudentIds } from "@/lib/auth/family-scope";
import { roleSatisfies } from "@/lib/rbac/permissions";
import { publicPaymentStatus } from "@/lib/finance/family-finance";
import { aggregatePublicStatuses } from "@/lib/finance/payment-batch";

/**
 * GET /api/payments/status?ref=… — statut d'un paiement en ligne, lu en base
 * (S4, 2026-10-18). Sert la page de retour après paiement : le retour du
 * navigateur n'a aucune autorité, seul l'état enregistré (confirmé par le
 * webhook signé ou la réconciliation) fait foi.
 *
 * Lisible par la famille de l'élève (parent lié, élève lui-même) et par le
 * personnel financier de son école. Pour tout autre demandeur, même réponse
 * qu'une référence inexistante (aucune énumération). Aucun identifiant
 * fournisseur ni donnée d'un autre élève n'est renvoyé.
 */
const STAFF_ROLES = ["SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"] as const;


export const GET = createApiHandler(async (request, { session }) => {
    const reference = new URL(request.url).searchParams.get("ref")?.trim();
    if (!reference || reference.length > 100) {
        return NextResponse.json({ error: "Référence de paiement requise" }, { status: 400 });
    }
    const notFound = () => NextResponse.json({ error: "Paiement introuvable" }, { status: 404 });

    const payment = await prisma.payment.findUnique({
        where: { reference },
        select: {
            studentId: true,
            amount: true,
            status: true,
            notes: true,
            paidAt: true,
            fee: { select: { name: true } },
            student: { select: { schoolId: true } },
        },
    });
    const role = session.user.role;
    const ownIds = await getOwnStudentIds(role, session.user.id);
    if (payment) {
        const allowed = ownIds
            ? ownIds.includes(payment.studentId)
            : role === "SUPER_ADMIN" || (roleSatisfies(role, [...STAFF_ROLES]) && canAccessSchool(session, payment.student.schoolId));
        if (!allowed) return notFound();
        return NextResponse.json({
            reference,
            status: publicPaymentStatus(payment.status, payment.notes),
            amount: Math.round(Number(payment.amount)),
            feeName: payment.fee.name,
            paidAt: payment.status === "VERIFIED" || payment.status === "RECONCILED" ? payment.paidAt : null,
            children: 1,
        });
    }

    const lines = await prisma.payment.findMany({
        where: { batchReference: reference, deletedAt: null, refundOfId: null },
        select: {
            studentId: true,
            amount: true,
            status: true,
            notes: true,
            paidAt: true,
            student: { select: { schoolId: true } },
        },
        orderBy: { createdAt: "asc" },
        take: 80,
    });
    if (lines.length === 0) return notFound();
    const schoolIds = new Set(lines.map((line) => line.student.schoolId));
    if (schoolIds.size !== 1) return notFound();
    const schoolId = [...schoolIds][0];
    const allowed = ownIds
        ? lines.every((line) => ownIds.includes(line.studentId))
        : role === "SUPER_ADMIN" || (roleSatisfies(role, [...STAFF_ROLES]) && canAccessSchool(session, schoolId));
    if (!allowed) return notFound();
    const status = aggregatePublicStatuses(lines.map((line) => publicPaymentStatus(line.status, line.notes)));
    const children = new Set(lines.map((line) => line.studentId)).size;
    const paidAt = status === "CONFIRMED"
        ? lines.reduce<Date | null>((latest, line) => (!line.paidAt || (latest && line.paidAt <= latest) ? latest : line.paidAt), null)
        : null;
    return NextResponse.json({
        reference,
        status,
        amount: lines.reduce((sum, line) => sum + Math.round(Number(line.amount)), 0),
        feeName: `Frais scolaires (${children} enfants)`,
        paidAt,
        children,
    });
});
