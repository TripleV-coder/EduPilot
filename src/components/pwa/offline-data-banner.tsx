"use client";

import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

import { getServedSnapshot, subscribeServed } from "@/lib/offline/runtime";
import { formatBannerText } from "@/lib/offline/summaries";

/**
 * Bandeau visible tant qu'une donnée gardée sur l'appareil est affichée à la
 * place d'une donnée fraîche : « Données du JJ/MM à HH:MM — hors connexion ».
 * Il disparaît dès que le réseau a répondu.
 */
export function OfflineDataBanner() {
    const keptAt = useSyncExternalStore(subscribeServed, getServedSnapshot, () => null);
    if (keptAt === null) return null;
    return (
        <div
            role="status"
            aria-live="polite"
            className="mx-auto mb-3 flex w-full max-w-screen-2xl items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900"
        >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formatBannerText(keptAt)}</span>
            <span className="hidden text-amber-800 sm:inline">· Reconnectez-vous pour voir les informations à jour.</span>
        </div>
    );
}
