/**
 * Vérification du numéro de téléphone depuis le profil connecté : envoie un code
 * au numéro enregistré (parents et élèves). Tant que le numéro n'est pas vérifié,
 * il ne peut pas servir à se connecter.
 */
import { NextResponse } from "next/server";

import { createApiHandler } from "@/lib/api/api-helpers";
import { getClientIdentifier } from "@/lib/rate-limit";
import { CODE_TTL_MS, requestPhoneVerification } from "@/lib/auth/phone-login";

export const POST = createApiHandler(
  async (request, { session }) => {
    const outcome = await requestPhoneVerification({ userId: session.user.id, ip: getClientIdentifier(request) });

    switch (outcome.status) {
      case "accepted":
        return NextResponse.json({
          success: true,
          message: "Un code vient d'être envoyé à votre numéro.",
          expiresInSeconds: CODE_TTL_MS / 1000,
        });
      case "not_eligible":
        return NextResponse.json({ error: "La connexion par téléphone est réservée aux parents et aux élèves." }, { status: 403 });
      case "invalid_phone":
        return NextResponse.json(
          { error: "Enregistrez d'abord un numéro valide, avec l'indicatif, par exemple +229 01 97 00 00 00." },
          { status: 400 },
        );
      case "already_verified":
        return NextResponse.json({ error: "Ce numéro est déjà vérifié." }, { status: 409 });
      case "taken":
        return NextResponse.json(
          { error: "Ce numéro est déjà vérifié sur un autre compte. Demandez à l'établissement de corriger le numéro." },
          { status: 409 },
        );
      case "unavailable":
        return NextResponse.json({ error: "Service momentanément indisponible. Réessayez dans quelques instants." }, { status: 503 });
      case "rate_limited": {
        const retryAfter = Math.max(1, Math.ceil((outcome.reset.getTime() - Date.now()) / 1000));
        return NextResponse.json(
          { error: "Trop de demandes de code. Réessayez dans quelques minutes.", retryAfter },
          { status: 429, headers: { "Retry-After": String(retryAfter) } },
        );
      }
      default:
        return NextResponse.json({ error: "Numéro invalide." }, { status: 400 });
    }
  },
  { requireAuth: true },
);
