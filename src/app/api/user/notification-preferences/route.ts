/**
 * Réglage des notifications par thème et par canal (phase 05, TD-029) — compte de la personne connectée.
 * GET : thèmes, canaux, et ce qui est coupé. PUT : liste complète des clés coupées (« PUSH:NOTES »…).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { NOTIFICATION_CHANNELS, NOTIFICATION_TOPICS, sanitizeMutedTopics } from "@/lib/notifications/preferences";

const bodySchema = z.object({ muted: z.array(z.string().max(40)).max(20) }).strict();

const view = (muted: string[]) => ({ topics: NOTIFICATION_TOPICS, channels: NOTIFICATION_CHANNELS, muted });

export const GET = createApiHandler(async (_request, { session }) => {
    const pref = await prisma.communicationPreference.findUnique({ where: { userId: session.user.id }, select: { mutedTopics: true } });
    return NextResponse.json(view(sanitizeMutedTopics(pref?.mutedTopics ?? [])));
});

export const PUT = createApiHandler(async (request, { session }) => {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Réglage invalide." }, { status: 400 });
    const muted = sanitizeMutedTopics(parsed.data.muted);
    await prisma.communicationPreference.upsert({
        where: { userId: session.user.id },
        create: { userId: session.user.id, mutedTopics: muted },
        update: { mutedTopics: muted },
    });
    return NextResponse.json(view(muted));
});
