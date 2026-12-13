/**
 * Demande d'un code de connexion par téléphone (parents et élèves).
 *
 * La réponse est la MÊME que le numéro existe ou non, qu'il appartienne à un
 * parent, à un élève ou à un membre du personnel (qui ne reçoit rien) : voir
 * `requestLoginCode`. Seuls un numéro mal formé (400) et la limite de débit
 * (429, comptée avant toute recherche) se distinguent.
 */
import { NextResponse } from "next/server";
import { z } from "zod";

import { createApiHandler } from "@/lib/api/api-helpers";
import { getClientIdentifier } from "@/lib/rate-limit";
import { CODE_TTL_MS, requestLoginCode } from "@/lib/auth/phone-login";

const bodySchema = z.object({ phone: z.string().trim().min(6).max(30) });

export const POST = createApiHandler(
  async (request) => {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Saisissez votre numéro de téléphone." }, { status: 400 });
    }

    const outcome = await requestLoginCode({ phone: parsed.data.phone, ip: getClientIdentifier(request) });

    if (outcome.status === "invalid_phone") {
      return NextResponse.json(
        { error: "Numéro invalide. Saisissez-le avec l'indicatif, par exemple +229 01 97 00 00 00." },
        { status: 400 },
      );
    }
    if (outcome.status === "unavailable") {
      // Compteurs partagés indisponibles : aucun envoi sans limite fiable (chaque code coûte un message)
      return NextResponse.json(
        { error: "Service momentanément indisponible. Réessayez dans quelques instants." },
        { status: 503, headers: { "Retry-After": "30" } },
      );
    }
    if (outcome.status === "rate_limited") {
      const retryAfter = Math.max(1, Math.ceil((outcome.reset.getTime() - Date.now()) / 1000));
      return NextResponse.json(
        { error: "Trop de demandes de code. Réessayez dans quelques minutes.", retryAfter },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    return NextResponse.json({
      success: true,
      message: "Si ce numéro correspond à un compte parent ou élève, un code vient d'être envoyé.",
      expiresInSeconds: CODE_TTL_MS / 1000,
    });
  },
  { requireAuth: false },
);
