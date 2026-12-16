"use client";

import { Loader2 } from "lucide-react";
import { useSchool } from "@/components/providers/school-provider";

/**
 * Pages propres à une école (finances, comptabilité, élèves, BI) — S6, 2026-10-18.
 *
 * Pendant un changement d'école, aucun chiffre n'est affiché ; la page est ensuite remontée pour la
 * nouvelle école par SchoolScopedContent (layout du tableau de bord), et le cache SWR purgé par
 * SchoolProvider : rien de l'école quittée ne reste.
 *
 * Le choix d'un établissement par le super-administrateur a été retiré (SEC-04 tranche B, 2026-12-13) :
 * l'opérateur de la plateforme n'ouvre plus ces pages. `description` et `headingLevel` restent acceptés
 * par compatibilité des appels, sans effet.
 */
export function FinanceSchoolGate({ children }: { children: React.ReactNode; description?: string; headingLevel?: "h1" | "h2" }) {
    const { isSwitchingSchool } = useSchool();

    if (isSwitchingSchool) {
        return (
            <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Changement d&apos;établissement…
            </div>
        );
    }

    return <>{children}</>;
}
