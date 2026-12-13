"use client";

import { useEffect, useState } from "react";
import { Database } from "lucide-react";

import { readKeptEntries } from "@/lib/offline/runtime";
import { formatBannerText, summarizeKept, type SummarySection } from "@/lib/offline/summaries";

type State =
    | { kind: "loading" }
    | { kind: "error" }
    | { kind: "ready"; sections: SummarySection[] };

/**
 * Données gardées sur cet appareil, lisibles sans réseau (page « Hors ligne »).
 * Lecture seule, déchiffrée localement ; n'affiche rien d'une session passée
 * dont les 7 jours sont écoulés.
 */
export function OfflineKeptData() {
    const [state, setState] = useState<State>({ kind: "loading" });

    useEffect(() => {
        let cancelled = false;
        readKeptEntries()
            .then((entries) => {
                if (!cancelled) setState({ kind: "ready", sections: summarizeKept(entries) });
            })
            .catch(() => {
                if (!cancelled) setState({ kind: "error" });
            });
        return () => {
            cancelled = true;
        };
    }, []);

    if (state.kind === "loading") {
        return (
            <p role="status" className="text-sm text-muted-foreground">
                Recherche des données gardées sur cet appareil…
            </p>
        );
    }
    if (state.kind === "error") {
        return (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                Impossible de lire les données gardées sur cet appareil. Elles reviendront à la prochaine connexion.
            </p>
        );
    }
    if (state.sections.length === 0) {
        return (
            <div className="flex items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left text-sm text-muted-foreground">
                <Database className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>
                    Aucune donnée n&apos;est gardée sur cet appareil. Elles sont gardées quand vous consultez, avec du réseau, l&apos;emploi du temps, les notes,
                    les devoirs, les paiements ou les bulletins ; elles sont effacées à la déconnexion et après 7 jours sans connexion.
                </p>
            </div>
        );
    }
    return (
        <div className="space-y-6 text-left">
            {state.sections.map((section) => (
                <section key={section.category} aria-labelledby={`kept-${section.category}`} className="space-y-3">
                    <h2 id={`kept-${section.category}`} className="text-lg font-bold">
                        {section.label}
                    </h2>
                    {section.blocks.map((block, index) => (
                        <div key={`${section.category}-${index}`} className="rounded-lg border border-border bg-card p-4">
                            {block.heading ? <h3 className="mb-1 text-sm font-semibold">{block.heading}</h3> : null}
                            <p className="mb-3 text-xs text-muted-foreground">{formatBannerText(block.savedAt)}</p>
                            <ul className="divide-y divide-border">
                                {block.rows.map((row, i) => (
                                    <li key={i} className="flex items-start justify-between gap-3 py-2 text-sm">
                                        <div className="min-w-0">
                                            <p className="font-medium">{row.title}</p>
                                            {row.detail ? <p className="text-xs text-muted-foreground">{row.detail}</p> : null}
                                        </div>
                                        {row.value ? <p className="shrink-0 font-semibold tabular-nums">{row.value}</p> : null}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </section>
            ))}
        </div>
    );
}
