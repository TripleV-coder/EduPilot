import { NextResponse } from "next/server";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createAuditLog } from "@/lib/security/audit-log";
import { revokeDelegation } from "@/lib/bulletins/delegations";

/** DELETE /api/bulletins/delegations/[id] : révoque la délégation (elle reste dans l'historique). */
export const DELETE = createApiHandler(
    async (_request, context) => {
        const { id } = await context.params;
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const result = await revokeDelegation({ schoolId, delegationId: id, revokedById: context.session.user.id });
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

        if (!result.value.alreadyRevoked) {
            await createAuditLog({
                userId: context.session.user.id,
                schoolId,
                action: "REPORT_CARD_SIGNATURE_DELEGATION_REVOKED",
                entity: "SignatureDelegation",
                entityId: id,
                severity: "WARNING",
            });
        }
        return NextResponse.json({ success: true, id });
    },
    { allowedRoles: ["SCHOOL_ADMIN", "DIRECTOR"] },
);
