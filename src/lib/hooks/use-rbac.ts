"use client";

import { useSession } from "next-auth/react";
import { useCallback, useMemo } from "react";
import { getRolePermissions, roleSatisfies, effectiveSessionRoles, roleAppliesAtSchool } from "@/lib/rbac/permissions";
import type { UserRole } from "@prisma/client";

type Permission = string | string[];

interface RBACCheck {
    permission?: Permission;
    roles?: string[];
}

/**
 * Hook providing RBAC utilities based on the user's session.
 * Aligné sur createApiHandler (SEC-02 : cumul borné par école).
 */
export function useRBAC() {
    const sessionResult = useSession();
    const session = sessionResult?.data;
    const status = sessionResult?.status || "loading";
    const user = session?.user;

    const canAccess = useCallback(
        ({ permission: _permission, roles }: RBACCheck): boolean => {
            if (!user) return false;

            const userRoles = effectiveSessionRoles(user) as UserRole[];
            if (userRoles.includes("SUPER_ADMIN")) return true;

            if (roles && roles.length > 0) {
                const matching = userRoles.filter((ur) => roleSatisfies(ur, roles));
                if (matching.length === 0) return false;
                const byRole = user.schoolIdsByRole;
                const schoolId = user.schoolId;
                if (byRole && schoolId && !matching.some((role) => roleAppliesAtSchool(role, schoolId, byRole))) {
                    return false;
                }
            }

            if (_permission) {
                const userPermissions = getRolePermissions(userRoles);
                const requiredPermissions = Array.isArray(_permission) ? _permission : [_permission];
                if (requiredPermissions.includes("*")) return true;
                if (!requiredPermissions.some((p) => (userPermissions as string[]).includes(p))) return false;
                const byRole = user.schoolIdsByRole;
                const schoolId = user.schoolId;
                if (byRole && schoolId) {
                    const grants = userRoles.filter((role) =>
                        requiredPermissions.some((p) => p !== "*" && getRolePermissions([role]).includes(p as never)),
                    );
                    if (grants.length > 0 && !grants.some((role) => roleAppliesAtSchool(role, schoolId, byRole))) {
                        return false;
                    }
                }
            }

            return true;
        },
        [user],
    );

    const hasRole = useCallback(
        (role: string | string[]): boolean => {
            if (!user) return false;
            const targetRoles = Array.isArray(role) ? role : [role];
            const userRoles = effectiveSessionRoles(user) as UserRole[];
            return targetRoles.some((r) => userRoles.includes(r as UserRole));
        },
        [user],
    );

    return useMemo(() => ({ canAccess, hasRole, user, status }), [canAccess, hasRole, user, status]);
}
