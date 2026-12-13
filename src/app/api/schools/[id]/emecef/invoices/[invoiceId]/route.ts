import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { createAuditLog } from "@/lib/security/audit-log";
import { authorizeEmecefAccess } from "@/lib/finance/emecef/access";
import { retryEmecefInvoice } from "@/lib/finance/emecef/service";

/** Relance manuelle d'une facture normalisée « à émettre » ou refusée (ADR-0015). */
const bodySchema = z.object({ action: z.literal("retry") });

export const POST = createApiHandler(async (request, { params, session }) => {
    const { id: schoolId, invoiceId } = await params;
    const denied = authorizeEmecefAccess(session, schoolId, "read");
    if (denied) return denied;
    bodySchema.parse(await request.json());

    // La facture doit appartenir à l'école du chemin (la RLS le garantit aussi)
    const invoice = await prisma.emecefInvoice.findFirst({ where: { id: invoiceId, schoolId }, select: { id: true } });
    if (!invoice) return NextResponse.json({ error: "Facture normalisée introuvable" }, { status: 404 });

    const outcome = await retryEmecefInvoice(invoice.id);
    if (outcome.status === "already-issued") return NextResponse.json({ error: "Cette facture est déjà confirmée par la DGI." }, { status: 409 });
    if (outcome.status === "not-applicable") return NextResponse.json({ error: "Aucune facture normalisée à émettre pour ce remboursement." }, { status: 409 });
    if (outcome.status === "not-found") return NextResponse.json({ error: "Facture normalisée introuvable" }, { status: 404 });

    await createAuditLog({
        userId: session.user.id,
        action: "EMECEF_INVOICE_RETRY",
        entity: "EmecefInvoice",
        entityId: invoice.id,
        schoolId,
    });
    return NextResponse.json({ queued: true }, { status: 202 });
}, { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"] });
