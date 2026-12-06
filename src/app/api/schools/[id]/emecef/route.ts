import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { arePaymentSecretsAvailable } from "@/lib/payments/secret-box";
import { authorizeEmecefAccess, emecefErrorResponse } from "@/lib/finance/emecef/access";
import { disableEmecef, publicSettingsView, saveEmecefSettings, testEmecefToken } from "@/lib/finance/emecef/settings";

/**
 * Raccordement e-MECeF (facture normalisée DGI) d'une école, ADR-0015.
 *
 * GET    — état honnête : « non configuré » ou vue masquée (IFU, 4 derniers
 *          caractères du jeton, expiration) + décompte des factures par état.
 * PUT    — enregistre ou remplace le jeton (chiffré, lié à l'école) : direction.
 * POST   — { action: "test" } interroge la DGI avec le jeton de l'école.
 * DELETE — désactive : plus aucune facture demandée, l'historique reste.
 * Le jeton n'est jamais renvoyé.
 */
export const GET = createApiHandler(async (_request, { params, session }) => {
    const { id: schoolId } = await params;
    const denied = authorizeEmecefAccess(session, schoolId, "read");
    if (denied) return denied;

    const [settings, grouped] = await Promise.all([
        prisma.emecefSettings.findUnique({ where: { schoolId } }),
        prisma.emecefInvoice.groupBy({ by: ["status"], where: { schoolId }, _count: { _all: true } }),
    ]);
    const counts: Record<string, number> = { TO_ISSUE: 0, AWAITING_CONFIRMATION: 0, ISSUED: 0, REJECTED: 0, NOT_APPLICABLE: 0 };
    for (const row of grouped) counts[row.status] = row._count._all;
    return NextResponse.json({
        configured: settings !== null,
        settings: settings ? publicSettingsView(settings) : null,
        counts,
        secretsAvailable: arePaymentSecretsAvailable(),
    });
}, { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"] });

const saveSchema = z.object({
    ifu: z.string().trim().regex(/^[0-9]{13}$/, "L'IFU doit comporter 13 chiffres."),
    token: z.string().trim().min(20).max(4000),
    taxGroup: z.enum(["A", "B", "C", "D", "E", "F"]),
});

export const PUT = createApiHandler(async (request, { params, session }) => {
    const { id: schoolId } = await params;
    const denied = authorizeEmecefAccess(session, schoolId, "write");
    if (denied) return denied;
    const data = saveSchema.parse(await request.json());
    try {
        const saved = await saveEmecefSettings(session, schoolId, data);
        return NextResponse.json({ settings: publicSettingsView(saved) });
    } catch (error) {
        const refused = emecefErrorResponse(error);
        if (refused) return refused;
        throw error;
    }
}, { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] });

const actionSchema = z.object({ action: z.literal("test") });

export const POST = createApiHandler(async (request, { params, session }) => {
    const { id: schoolId } = await params;
    const denied = authorizeEmecefAccess(session, schoolId, "write");
    if (denied) return denied;
    actionSchema.parse(await request.json());
    try {
        const { settings, result } = await testEmecefToken(session, schoolId);
        return NextResponse.json({ settings: publicSettingsView(settings), result });
    } catch (error) {
        const refused = emecefErrorResponse(error);
        if (refused) return refused;
        throw error;
    }
}, { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] });

export const DELETE = createApiHandler(async (_request, { params, session }) => {
    const { id: schoolId } = await params;
    const denied = authorizeEmecefAccess(session, schoolId, "write");
    if (denied) return denied;
    try {
        const disabled = await disableEmecef(session, schoolId);
        return NextResponse.json({ settings: publicSettingsView(disabled) });
    } catch (error) {
        const refused = emecefErrorResponse(error);
        if (refused) return refused;
        throw error;
    }
}, { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] });
