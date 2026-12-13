"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addMonthsClamped, splitInstallments } from "@/lib/finance/money";

const FCFA = new Intl.NumberFormat("fr-FR");

/**
 * Échelonner un frais en 2 à 12 tranches mensuelles (0b). L'aperçu reprend
 * exactement le calcul du serveur : montant du frais moins les bourses de
 * l'élève, tranches entières dont la somme tombe juste ; les paiements déjà
 * reçus sont ensuite imputés aux premières échéances.
 */
export function PaymentPlanDialog({
    studentId,
    feeId,
    feeName,
    billed,
    onCreated,
}: {
    studentId: string;
    feeId: string;
    feeName: string;
    /** Montant à échelonner : frais moins bourses (« Facturé »). */
    billed: number;
    onCreated: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [count, setCount] = useState(3);
    const [start, setStart] = useState(() => new Date().toISOString().slice(0, 10));

    const total = Math.round(billed);
    const startDate = start ? new Date(`${start}T00:00:00.000Z`) : null;
    const problem =
        total <= 0
            ? "Ce frais est entièrement couvert par les bourses : il n'y a rien à échelonner."
            : total < count
              ? "Le montant est trop faible pour ce nombre d'échéances."
              : !startDate || Number.isNaN(startDate.getTime())
                ? "Choisissez la date de la première échéance."
                : null;
    const preview = problem || !startDate
        ? []
        : splitInstallments(total, count).map((amount, i) => ({ amount, date: addMonthsClamped(startDate, i) }));

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        if (problem || !startDate) return;
        setBusy(true);
        try {
            const res = await fetch("/api/payment-plans", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ studentId, feeId, installments: count, startDate: startDate.toISOString() }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(typeof body?.error === "string" ? body.error : "L'échéancier n'a pas pu être créé.");
                return;
            }
            toast.success(`Échéancier créé : ${count} échéances pour ${feeName}.`);
            setOpen(false);
            onCreated();
        } catch {
            toast.error("Connexion impossible : réessayez.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
                Échelonner
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="sm:max-w-md">
                    <form onSubmit={submit} className="space-y-4">
                        <DialogHeader>
                            <DialogTitle>Échelonner les frais</DialogTitle>
                            <DialogDescription>
                                {feeName} · {FCFA.format(total)} FCFA après bourses. Les paiements déjà reçus sont
                                imputés aux premières échéances.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label htmlFor={`plan-count-${feeId}`}>Nombre d&apos;échéances</Label>
                                <select
                                    id={`plan-count-${feeId}`}
                                    value={count}
                                    onChange={(e) => setCount(Number(e.target.value))}
                                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                                >
                                    {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                                        <option key={n} value={n}>{n}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor={`plan-start-${feeId}`}>Première échéance</Label>
                                <Input id={`plan-start-${feeId}`} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
                            </div>
                        </div>
                        {preview.length > 0 ? (
                            <ol className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border/60 p-3 text-sm" aria-label="Aperçu des échéances">
                                {preview.map((p, i) => (
                                    <li key={i} className="flex justify-between gap-3 tabular-nums">
                                        <span>
                                            {i + 1}. {p.date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
                                        </span>
                                        <span className="font-semibold">{FCFA.format(p.amount)} FCFA</span>
                                    </li>
                                ))}
                            </ol>
                        ) : null}
                        {problem ? <p className="text-xs text-destructive" role="alert">{problem}</p> : null}
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Annuler</Button>
                            <Button type="submit" disabled={busy || Boolean(problem)}>
                                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                                Créer l&apos;échéancier
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}
