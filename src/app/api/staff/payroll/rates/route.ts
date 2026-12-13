import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { payrollRatesSchema } from "@/lib/payroll/benin";
import { getPayrollRates, savePayrollRates } from "@/lib/payroll/rates-store";

const MANAGERS = ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"] as const;

/** GET /api/staff/payroll/rates — taux de paie de l'école active (défauts béninois si non réglés). */
export const GET = createApiHandler(
  async (_request, { session }) => {
    const schoolId = getActiveSchoolId(session);
    if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
    return NextResponse.json(await getPayrollRates(schoolId));
  },
  { allowedRoles: [...MANAGERS] },
);

/** PUT /api/staff/payroll/rates — enregistre les taux de l'école (validés, tracés). */
export const PUT = createApiHandler(
  async (request, { session }) => {
    const schoolId = getActiveSchoolId(session);
    if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });
    const parsed = payrollRatesSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Taux invalides", details: parsed.error.issues }, { status: 400 });
    }
    const previous = await getPayrollRates(schoolId);
    await savePayrollRates(schoolId, parsed.data);
    await createAuditLog({
      userId: session.user.id,
      schoolId,
      action: "UPDATE",
      entity: "PayrollRates",
      entityId: schoolId,
      oldValues: previous.rates,
      newValues: parsed.data,
    });
    return NextResponse.json({ rates: parsed.data, customized: true });
  },
  { allowedRoles: [...MANAGERS] },
);
