import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { canAccessSchool } from "@/lib/api/tenant-isolation";

/**
 * Accès au raccordement e-MECeF d'une école (ADR-0015). Le jeton appartient à
 * l'école : le super-administrateur n'y touche pas (souveraineté, ADR-0011).
 * Écriture : administrateur ou direction de l'école. Lecture et relance des
 * factures : aussi la comptabilité.
 */
const WRITE_ROLES = new Set(["SCHOOL_ADMIN", "DIRECTOR"]);
const READ_ROLES = new Set(["SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"]);

export function authorizeEmecefAccess(session: Session, schoolId: string, mode: "read" | "write"): NextResponse | null {
    const role = session.user.role;
    const allowed = (mode === "write" ? WRITE_ROLES : READ_ROLES).has(role);
    if (!allowed || !canAccessSchool(session, schoolId)) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }
    return null;
}

export function emecefErrorResponse(error: unknown): NextResponse | null {
    if (error instanceof Error && error.name === "EmecefAdminError") {
        const { status, code } = error as Error & { status: number; code: string };
        return NextResponse.json({ error: error.message, code }, { status });
    }
    return null;
}
