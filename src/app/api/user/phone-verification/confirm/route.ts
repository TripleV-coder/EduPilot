/** Confirme le numéro de téléphone de l'utilisateur connecté avec le code reçu dessus. */
import { NextResponse } from "next/server";
import { z } from "zod";

import { createApiHandler } from "@/lib/api/api-helpers";
import { confirmPhoneVerification } from "@/lib/auth/phone-login";

const bodySchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Le code compte 6 chiffres.") });

export const POST = createApiHandler(
  async (request, { session }) => {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Code invalide." }, { status: 400 });
    }

    const outcome = await confirmPhoneVerification({ userId: session.user.id, code: parsed.data.code });
    switch (outcome.status) {
      case "verified":
        return NextResponse.json({ success: true, message: "Numéro vérifié : vous pouvez maintenant vous connecter par téléphone." });
      case "taken":
        return NextResponse.json(
          { error: "Ce numéro est déjà vérifié sur un autre compte. Demandez à l'établissement de corriger le numéro." },
          { status: 409 },
        );
      case "invalid":
        return NextResponse.json({ error: "Code incorrect. Vérifiez le message reçu et réessayez." }, { status: 400 });
      case "too_many":
        return NextResponse.json({ error: "Trop d'essais avec ce code. Demandez un nouveau code." }, { status: 429 });
      case "blocked":
        return NextResponse.json({ error: "Trop de tentatives avec ce numéro. Réessayez plus tard." }, { status: 429 });
      default:
        return NextResponse.json({ error: "Ce code a expiré ou n'existe pas. Demandez un nouveau code." }, { status: 400 });
    }
  },
  { requireAuth: true },
);
