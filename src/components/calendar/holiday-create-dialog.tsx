"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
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

export const HOLIDAY_TYPE_OPTIONS = [
    { value: "TOUSSAINT", label: "Toussaint" },
    { value: "CHRISTMAS", label: "Noël" },
    { value: "NEW_YEAR", label: "Nouvel An" },
    { value: "FEBRUARY", label: "Février" },
    { value: "EASTER", label: "Pâques" },
    { value: "SPRING", label: "Printemps" },
    { value: "SUMMER", label: "Grandes vacances" },
    { value: "OTHER", label: "Autre" },
];

type AcademicYear = { id: string; name: string; isCurrent?: boolean };

const EMPTY = { name: "", type: "CHRISTMAS", academicYearId: "", startDate: "", endDate: "", description: "" };

/** Ajouter une période de vacances de l'école (direction). */
export function HolidayCreateDialog({ onCreated }: { onCreated: () => void }) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [form, setForm] = useState(EMPTY);
    const { data: years, error: yearsError } = useSWR<AcademicYear[]>(open ? "/api/academic-years" : null, fetcher);
    const yearList = Array.isArray(years) ? years : [];
    const yearId = form.academicYearId || yearList.find((y) => y.isCurrent)?.id || yearList[0]?.id || "";

    const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value }));

    const problem = !form.name.trim()
        ? "Donnez un nom à ces vacances."
        : !form.startDate || !form.endDate
          ? "Indiquez le premier et le dernier jour."
          : form.endDate < form.startDate
            ? "Le dernier jour doit suivre le premier."
            : !yearId
              ? "Aucune année scolaire : créez-la d'abord dans les paramètres."
              : null;

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        if (problem) return;
        setBusy(true);
        try {
            const res = await fetch("/api/calendar/holidays", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ...form,
                    name: form.name.trim(),
                    academicYearId: yearId,
                    description: form.description.trim() || undefined,
                }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(typeof body?.error === "string" ? body.error : "Les vacances n'ont pas pu être enregistrées.");
                return;
            }
            toast.success("Vacances ajoutées au calendrier.");
            setForm(EMPTY);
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
            <Button type="button" size="sm" onClick={() => setOpen(true)}>
                Ajouter des vacances
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="sm:max-w-md">
                    <form onSubmit={submit} className="space-y-4">
                        <DialogHeader>
                            <DialogTitle>Ajouter des vacances</DialogTitle>
                            <DialogDescription>
                                La période apparaît dans le calendrier de toute l&apos;école.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-1.5">
                            <Label htmlFor="holiday-name">Nom</Label>
                            <Input id="holiday-name" value={form.name} maxLength={120} onChange={set("name")} placeholder="Vacances de Noël" />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="holiday-type">Type</Label>
                            <select
                                id="holiday-type"
                                value={form.type}
                                onChange={set("type")}
                                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                            >
                                {HOLIDAY_TYPE_OPTIONS.map((o) => (
                                    <option key={o.value} value={o.value}>{o.label}</option>
                                ))}
                            </select>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="holiday-start">Premier jour</Label>
                                <Input id="holiday-start" type="date" value={form.startDate} onChange={set("startDate")} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="holiday-end">Dernier jour</Label>
                                <Input id="holiday-end" type="date" value={form.endDate} onChange={set("endDate")} />
                            </div>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="holiday-year">Année scolaire</Label>
                            <select
                                id="holiday-year"
                                value={yearId}
                                onChange={set("academicYearId")}
                                disabled={yearList.length === 0}
                                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                            >
                                {yearList.map((y) => (
                                    <option key={y.id} value={y.id}>{y.name}</option>
                                ))}
                            </select>
                            {yearsError ? <p className="text-xs text-destructive">Les années scolaires n&apos;ont pas pu être chargées.</p> : null}
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="holiday-description">Précision (facultatif)</Label>
                            <textarea
                                id="holiday-description"
                                value={form.description}
                                maxLength={300}
                                onChange={set("description")}
                                className="min-h-[64px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                            />
                        </div>
                        {problem && (form.name || form.startDate || form.endDate) ? (
                            <p className="text-xs text-destructive" role="alert">{problem}</p>
                        ) : null}
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Annuler</Button>
                            <Button type="submit" disabled={busy || Boolean(problem)}>
                                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                                Enregistrer
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}
