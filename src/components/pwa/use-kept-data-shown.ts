"use client";

import { useSyncExternalStore } from "react";

import { getServedSnapshot, subscribeServed } from "@/lib/offline/runtime";

/** Message affiché à la place d'une action qui demande le réseau. */
export const NEEDS_NETWORK_MESSAGE = "Paiement possible une fois la connexion revenue";

/** Vrai tant qu'une donnée gardée sur l'appareil est affichée (le bandeau « hors connexion » est visible). */
export function useKeptDataShown(): boolean {
    return useSyncExternalStore(subscribeServed, () => getServedSnapshot() !== null, () => false);
}
