"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";

import { endOfflineSession, startOfflineSession } from "@/lib/offline/runtime";

/**
 * Relie la session de l'espace connecté au coffre hors connexion :
 *  - session de famille/élève vue en ligne : le coffre s'ouvre pour cette
 *    identité (autre compte ou autre école = coffre vidé, 7 jours renouvelés) ;
 *  - autre rôle : coffre vidé, rien ne sera gardé ;
 *  - session disparue alors que le réseau est là (expirée, fermée ailleurs) :
 *    coffre vidé. Hors réseau, l'absence de session ne prouve rien : on ne touche à rien.
 * Aucun affichage.
 */
export function OfflineSessionSync() {
    const { status, data } = useSession();
    const user = data?.user as { id?: string; role?: string; schoolId?: string | null } | undefined;
    const userId = user?.id;
    const role = user?.role;
    const schoolId = user?.schoolId ?? null;

    useEffect(() => {
        if (status === "authenticated" && userId) {
            void startOfflineSession({ userId, schoolId, role });
        } else if (status === "unauthenticated" && (typeof navigator === "undefined" || navigator.onLine !== false)) {
            void endOfflineSession();
        }
    }, [status, userId, schoolId, role]);

    return null;
}
