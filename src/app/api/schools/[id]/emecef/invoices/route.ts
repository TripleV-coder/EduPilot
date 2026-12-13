import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { authorizeEmecefAccess } from "@/lib/finance/emecef/access";

/**
 * Factures normalisées de l'école, pour la comptabilité (ADR-0015) : par défaut
 * celles qui ne sont pas encore confirmées par la DGI (à émettre, à confirmer,
 * refusées). Le jeton et les secrets n'y figurent jamais.
 */
const querySchema = z.object({
    status: z.enum(["TO_ISSUE", "AWAITING_CONFIRMATION", "ISSUED", "REJECTED", "NOT_APPLICABLE", "PENDING_ALL"]).default("PENDING_ALL"),
    limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const GET = createApiHandler(async (request, { params, session }) => {
    const { id: schoolId } = await params;
    const denied = authorizeEmecefAccess(session, schoolId, "read");
    if (denied) return denied;
    const { status, limit } = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams));

    const invoices = await prisma.emecefInvoice.findMany({
        where: {
            schoolId,
            ...(status === "PENDING_ALL" ? { status: { in: ["TO_ISSUE", "AWAITING_CONFIRMATION", "REJECTED"] } } : { status }),
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: {
            id: true, paymentId: true, type: true, status: true, attempts: true, lastError: true,
            codeMecef: true, nim: true, issuedAt: true, createdAt: true,
            payment: { select: { amount: true, receiptNumber: true, paidAt: true, fee: { select: { name: true } } } },
        },
    });
    return NextResponse.json({
        data: invoices.map(({ payment, ...invoice }) => ({
            ...invoice,
            payment: { amount: Number(payment.amount), receiptNumber: payment.receiptNumber, paidAt: payment.paidAt, feeName: payment.fee.name },
        })),
    });
}, { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"] });
