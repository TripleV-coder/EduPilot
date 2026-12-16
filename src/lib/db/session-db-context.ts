import type { Session } from "next-auth";
import { getAccessibleSchoolIds, getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { tenantContext, type DbContext } from "./db-context";

/**
 * Contexte de base d'une session (audit M2) :
 * - SUPER_ADMIN : contexte système pour les seules routes de la plateforme (console root : statistiques
 *   agrégées, cycle de vie des écoles). Toute autre route lui est refusée AVANT d'arriver ici
 *   (proxy + createApiHandler, `platform-scope.ts`, SEC-04 tranche B) ;
 * - autres rôles : établissements accessibles de la session (école active,
 *   annexes, écoles du réseau, écoles des enfants d'un parent). Une session
 *   sans établissement ne voit aucune donnée sensible.
 */
export function dbContextForSession(session: Session | null | undefined): DbContext | null {
    if (!session?.user) return null;
    if (session.user.role === "SUPER_ADMIN") return { kind: "system", reason: "super-admin" };
    // Enseignant de plusieurs établissements : une école à la fois, y compris en
    // base. Un oubli de filtre dans une route ne peut pas mêler ses écoles.
    const activeSchoolId = getActiveSchoolId(session);
    if (session.user.role === "TEACHER" && activeSchoolId) return tenantContext([activeSchoolId]);
    return tenantContext([activeSchoolId, ...getAccessibleSchoolIds(session)]);
}
