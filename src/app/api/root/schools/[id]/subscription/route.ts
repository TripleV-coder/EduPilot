import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { requireRoot } from "@/lib/security/require-root";
import { invalidateByPath, CACHE_PATHS } from "@/lib/api/cache-helpers";
import { applySubscriptionAction, subscriptionActionSchema } from "@/lib/billing/subscription-actions";

/**
 * POST /api/root/schools/[id]/subscription — activer, prolonger l'essai,
 * suspendre ou réactiver l'abonnement d'une école (0a). SUPER_ADMIN seul
 * (fonction de plateforme : l'abonnement lie l'école à la plateforme, ce
 * n'est pas une donnée de l'école). Motif obligatoire, journal d'audit.
 */
export const POST = createApiHandler(
    async (request, { session, params }) => {
        const guard = requireRoot(session, session?.user?.email, session?.user?.id);
        if (guard) return guard;
        const { id } = await params;

        let input;
        try {
            input = subscriptionActionSchema.parse(await request.json());
        } catch (error) {
            if (error instanceof z.ZodError) {
                return NextResponse.json({ error: "Données invalides", details: error.issues }, { status: 400 });
            }
            return NextResponse.json({ error: "Requête illisible" }, { status: 400 });
        }

        const school = await prisma.school.findUnique({
            where: { id },
            select: { id: true, subscriptionStatus: true, trialEndsAt: true, subscriptionPeriodEndsAt: true, planId: true },
        });
        if (!school) return NextResponse.json({ error: "École introuvable" }, { status: 404 });

        if (input.action === "activate") {
            const plan = await prisma.subscriptionPlan.findUnique({ where: { id: input.planId }, select: { id: true } });
            if (!plan) return NextResponse.json({ error: "Offre introuvable" }, { status: 400 });
        }

        const result = applySubscriptionAction(school, input);
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

        const updated = await prisma.school.update({
            where: { id },
            data: result.update,
            select: { id: true, subscriptionStatus: true, trialEndsAt: true, subscriptionPeriodEndsAt: true, planId: true },
        });

        await prisma.auditLog.create({
            data: {
                userId: session.user.id,
                schoolId: id,
                action: `SUBSCRIPTION_${input.action.toUpperCase()}`,
                entity: "School",
                entityId: id,
                oldValues: {
                    subscriptionStatus: school.subscriptionStatus,
                    trialEndsAt: school.trialEndsAt?.toISOString() ?? null,
                    subscriptionPeriodEndsAt: school.subscriptionPeriodEndsAt?.toISOString() ?? null,
                    planId: school.planId,
                },
                newValues: {
                    reason: input.reason,
                    subscriptionStatus: updated.subscriptionStatus,
                    trialEndsAt: updated.trialEndsAt?.toISOString() ?? null,
                    subscriptionPeriodEndsAt: updated.subscriptionPeriodEndsAt?.toISOString() ?? null,
                    planId: updated.planId,
                },
            },
        });
        await invalidateByPath(CACHE_PATHS.schools);

        return NextResponse.json({ data: updated });
    },
    { requireAuth: true, allowedRoles: ["SUPER_ADMIN"] },
);
