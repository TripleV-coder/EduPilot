import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { FISCAL_DEADLINE_CATEGORY } from "@/lib/accounting/fiscal-deadlines";

/**
 * DELETE /api/accounting/fiscal-deadlines/[id] — retire une échéance de
 * l'école active : désactivée, jamais effacée (historique conservé).
 */
export const DELETE = createApiHandler(
  async (_request, { session, params }) => {
    const schoolId = getActiveSchoolId(session);
    if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 400 });
    const { id } = await params;

    // Bornée à l'école active et à la catégorie : une autre école, ou une autre
    // sorte d'option, répond « introuvable » (aucune fuite d'existence).
    const result = await prisma.configOption.updateMany({
      where: { id, schoolId, category: FISCAL_DEADLINE_CATEGORY, isActive: true },
      data: { isActive: false },
    });
    if (result.count === 0) return NextResponse.json({ error: "Échéance introuvable" }, { status: 404 });

    await createAuditLog({
      userId: session.user.id,
      schoolId,
      action: "DEACTIVATE",
      entity: "FiscalDeadline",
      entityId: id,
    });
    return NextResponse.json({ success: true });
  },
  { allowedRoles: ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"] },
);
