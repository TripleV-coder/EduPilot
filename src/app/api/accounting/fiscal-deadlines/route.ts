import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { isZodError } from "@/lib/is-zod-error";
import {
  FISCAL_DEADLINE_CATEGORY,
  fiscalDeadlineInputSchema,
  ruleFromOption,
  upcomingDeadlines,
} from "@/lib/accounting/fiscal-deadlines";

const ROLES = ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"] as const;

/**
 * GET /api/accounting/fiscal-deadlines — échéances fiscales et sociales de
 * l'école active, de la plus proche à la plus lointaine. Liste vide par défaut :
 * l'école saisit ses propres échéances (décision du 2026-12-06).
 */
export const GET = createApiHandler(
  async (_request, { session }) => {
    const schoolId = getActiveSchoolId(session);
    if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 400 });

    const options = await prisma.configOption.findMany({
      where: { schoolId, category: FISCAL_DEADLINE_CATEGORY, isActive: true },
      select: { id: true, label: true, metadata: true },
    });
    const rules = options.map(ruleFromOption).filter((rule) => rule !== null);
    return NextResponse.json({ deadlines: upcomingDeadlines(rules, new Date()) });
  },
  { allowedRoles: [...ROLES] },
);

/** POST /api/accounting/fiscal-deadlines — ajoute une échéance à l'école active. */
export const POST = createApiHandler(
  async (request, { session }) => {
    const schoolId = getActiveSchoolId(session);
    if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 400 });

    let input;
    try {
      input = fiscalDeadlineInputSchema.parse(await request.json());
    } catch (error) {
      if (isZodError(error)) return NextResponse.json({ error: "Données invalides", details: error.issues }, { status: 400 });
      return NextResponse.json({ error: "Corps de requête invalide" }, { status: 400 });
    }

    // Garde-fou : une école n'a pas besoin de plus de 50 échéances actives.
    const count = await prisma.configOption.count({ where: { schoolId, category: FISCAL_DEADLINE_CATEGORY, isActive: true } });
    if (count >= 50) {
      return NextResponse.json({ error: "Limite de 50 échéances atteinte : retirez-en une avant d'en ajouter." }, { status: 409 });
    }

    const option = await prisma.configOption.create({
      data: {
        schoolId,
        category: FISCAL_DEADLINE_CATEGORY,
        // Code unique par école et catégorie ; aucune signification métier.
        code: `FD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        label: input.label,
        metadata: { day: input.day, month: input.month },
      },
      select: { id: true, label: true, metadata: true },
    });

    await createAuditLog({
      userId: session.user.id,
      schoolId,
      action: "CREATE",
      entity: "FiscalDeadline",
      entityId: option.id,
      newValues: { label: input.label, day: input.day, month: input.month },
    });

    return NextResponse.json(ruleFromOption(option), { status: 201 });
  },
  { allowedRoles: [...ROLES] },
);
