"use client";

import { useEffect, useState } from "react";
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

export type ManagedScholarship = {
    id: string;
    name: string;
    amount: number | string;
    percentage: number | null;
    endDate: string | null;
    notes: string | null;
    studentName: string;
};

export type ScholarshipMode = "edit" | "cancel" | "reactivate";
type Mode = ScholarshipMode;

const TITLE: Record<Mode, string> = {
    edit: "Modifier la bourse",
    cancel: "Annuler la bourse",
    reactivate: "Réactiver la bourse",
};

/**
 * Modifier, annuler ou réactiver une bourse (direction). Le motif est obligatoire et
 * inscrit au journal ; l'échéancier de l'élève est recalculé par le serveur
 * et un trop-perçu est signalé à la comptabilité (décision du 2026-11-24).
 */
export function ManageScholarshipDialog({
    scholarship,
    mode,
    onClose,
    onDone,
}: {
    scholarship: ManagedScholarship | null;
    mode: Mode;
    onClose: () => void;
    onDone: () => void;
}) {
    const [busy, setBusy] = useState(false);
    const [reason, setReason] = useState("");
    const [name, setName] = useState("");
    const [kind, setKind] = useState<"percentage" | "amount">("percentage");
    const [value, setValue] = useState("");
    const [endDate, setEndDate] = useState("");
    const [notes, setNotes] = useState("");

    useEffect(() => {
        if (!scholarship) return;
        setReason("");
        setName(scholarship.name);
        const isPercent = scholarship.percentage != null;
        setKind(isPercent ? "percentage" : "amount");
        setValue(String(isPercent ? scholarship.percentage : Number(scholarship.amount) || ""));
        setEndDate(scholarship.endDate ? scholarship.endDate.slice(0, 10) : "");
        setNotes(scholarship.notes ?? "");
    }, [scholarship]);

    if (!scholarship) return null;

    const numeric = Number(value.replace(/\s/g, "").replace(",", "."));
    const valueProblem =
        mode !== "edit"
            ? null
            : kind === "percentage"
              ? !Number.isInteger(numeric) || numeric < 1 || numeric > 100
                  ? "Le pourcentage va de 1 à 100."
                  : null
              : !Number.isInteger(numeric) || numeric <= 0
                ? "Le montant est un nombre entier de francs CFA."
                : null;
    const problem =
        reason.trim().length < 3
            ? "Indiquez le motif (3 caractères au moins)."
            : mode === "edit" && name.trim().length < 3
              ? "Le nom de la bourse compte au moins 3 caractères."
              : valueProblem;

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        if (problem || !scholarship) return;
        setBusy(true);
        try {
            const res =
                mode === "cancel"
                    ? await fetch(`/api/scholarships/${scholarship.id}`, {
                          method: "DELETE",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ reason: reason.trim() }),
                      })
                    : mode === "reactivate"
                      ? await fetch(`/api/scholarships/${scholarship.id}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ reason: reason.trim(), isActive: true }),
                        })
                      : await fetch(`/api/scholarships/${scholarship.id}`, {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                              reason: reason.trim(),
                              name: name.trim(),
                              ...(kind === "percentage" ? { percentage: numeric } : { amount: numeric }),
                              endDate: endDate ? new Date(`${endDate}T00:00:00.000Z`).toISOString() : null,
                              notes: notes.trim() || null,
                          }),
                      });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(typeof body?.error === "string" ? body.error : "L'opération n'a pas abouti.");
                return;
            }
            const overpaid = Array.isArray(body?.planAdjustments)
                && body.planAdjustments.some((a: { overpaid?: number }) => Number(a?.overpaid) > 0);
            toast.success(
                mode === "cancel"
                    ? "Bourse annulée ; l'échéancier est recalculé."
                    : mode === "reactivate"
                      ? "Bourse réactivée ; l'échéancier est recalculé."
                      : "Bourse modifiée ; l'échéancier est recalculé.",
            );
            if (overpaid) toast.warning("Trop-perçu : la comptabilité a été prévenue pour le remboursement.");
            onDone();
            onClose();
        } catch {
            toast.error("Connexion impossible : réessayez.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{TITLE[mode]}</DialogTitle>
                        <DialogDescription>
                            {scholarship.name} · {scholarship.studentName}.{" "}
                            {mode === "cancel"
                                ? "La bourse reste dans l'historique de l'élève ; ce qui reste à payer est recalculé."
                                : "Ce qui reste à payer est recalculé, en partant de la dernière échéance."}
                        </DialogDescription>
                    </DialogHeader>

                    {mode === "edit" ? (
                        <>
                            <div className="space-y-1.5">
                                <Label htmlFor="sch-name">Nom</Label>
                                <Input id="sch-name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="sch-kind">Réduction</Label>
                                    <select
                                        id="sch-kind"
                                        value={kind}
                                        onChange={(e) => setKind(e.target.value as "percentage" | "amount")}
                                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                                    >
                                        <option value="percentage">Pourcentage</option>
                                        <option value="amount">Montant fixe</option>
                                    </select>
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="sch-value">{kind === "percentage" ? "Pourcentage (%)" : "Montant (FCFA)"}</Label>
                                    <Input id="sch-value" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
                                </div>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="sch-end">Fin (facultatif)</Label>
                                <Input id="sch-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="sch-notes">Critères / notes</Label>
                                <textarea
                                    id="sch-notes"
                                    value={notes}
                                    maxLength={500}
                                    onChange={(e) => setNotes(e.target.value)}
                                    className="min-h-[64px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                />
                            </div>
                        </>
                    ) : null}

                    <div className="space-y-1.5">
                        <Label htmlFor="sch-reason">Motif (inscrit au journal)</Label>
                        <textarea
                            id="sch-reason"
                            value={reason}
                            maxLength={300}
                            onChange={(e) => setReason(e.target.value)}
                            className="min-h-[64px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        />
                    </div>
                    {problem && reason ? <p className="text-xs text-destructive" role="alert">{problem}</p> : null}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Fermer</Button>
                        <Button type="submit" variant={mode === "cancel" ? "destructive" : "default"} disabled={busy || Boolean(problem)}>
                            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                            {mode === "edit" ? "Enregistrer" : TITLE[mode]}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
