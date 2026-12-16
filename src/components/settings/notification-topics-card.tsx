"use client";

/**
 * Notifications par thème et par canal (phase 05) : la personne coupe un thème sur ses appareils (push) ou
 * sur WhatsApp / SMS. Le centre de notifications garde toujours tout ; la sécurité du compte n'est jamais coupée.
 */
import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { SlidersHorizontal } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";

type Prefs = { topics: Array<{ id: string; label: string }>; channels: string[]; muted: string[] };

const CHANNEL_LABEL: Record<string, string> = { PUSH: "Sur mes appareils", FAMILY: "WhatsApp / SMS" };

export function NotificationTopicsCard() {
    const { data, error, mutate } = useSWR<Prefs>("/api/user/notification-preferences", fetcher, { revalidateOnFocus: false });
    const [muted, setMuted] = useState<Set<string>>(new Set());
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        if (data) setMuted(new Set(data.muted));
    }, [data]);

    const toggle = (key: string) =>
        setMuted((current) => {
            const next = new Set(current);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });

    const save = async () => {
        setSaving(true);
        try {
            const res = await fetch("/api/user/notification-preferences", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ muted: [...muted] }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Enregistrement impossible.");
            await mutate(await res.json(), { revalidate: false });
            toast.success("Réglages des notifications enregistrés.");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Enregistrement impossible.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card className="border-border shadow-sm">
            <CardHeader className="border-b border-border bg-muted/10">
                <CardTitle className="flex items-center gap-2 text-lg">
                    <SlidersHorizontal className="h-5 w-5 text-primary" aria-hidden="true" />
                    Ce que vous recevez
                </CardTitle>
                <CardDescription>
                    Décochez un thème pour ne plus le recevoir sur ce canal. Tout reste visible dans le centre de notifications. Les messages de sécurité du compte arrivent toujours.
                </CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
                {error ? <p className="text-sm text-destructive">Les réglages n&apos;ont pas pu être chargés.</p> : null}
                {!data && !error ? <p className="text-sm text-muted-foreground">Chargement…</p> : null}
                {data ? (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr>
                                    <th scope="col" className="py-2 text-left font-medium">Thème</th>
                                    {data.channels.map((c) => (
                                        <th key={c} scope="col" className="py-2 text-center font-medium">{CHANNEL_LABEL[c] ?? c}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {data.topics.map((t) => (
                                    <tr key={t.id} className="border-t border-border">
                                        <th scope="row" className="py-2 text-left font-normal">{t.label}</th>
                                        {data.channels.map((c) => {
                                            const key = `${c}:${t.id}`;
                                            return (
                                                <td key={key} className="py-2 text-center">
                                                    <input
                                                        type="checkbox"
                                                        aria-label={`${t.label} — ${CHANNEL_LABEL[c] ?? c}`}
                                                        checked={!muted.has(key)}
                                                        onChange={() => toggle(key)}
                                                        className="h-4 w-4"
                                                    />
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <div className="mt-4">
                            <Button onClick={() => void save()} disabled={saving}>
                                {saving ? "Enregistrement…" : "Enregistrer"}
                            </Button>
                        </div>
                    </div>
                ) : null}
            </CardContent>
        </Card>
    );
}
