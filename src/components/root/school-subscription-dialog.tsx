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

type Action = "activate" | "extend_trial" | "suspend" | "reactivate";

export type SubscriptionSchool = {
    id: string;
    name: string;
    planId: string | null;
    subscriptionStatus?: string | null;
    trialEndsAt?: string | null;
    subscriptionPeriodEndsAt?: string | null;
};

const STATUS_LABEL: Record<string, string> = {
    TRIAL: "Essai",
    ACTIVE: "Abonnée",
    PAST_DUE: "Paiement en retard",
    CANCELED: "Suspendue",
};

const ACTION_LABEL: Record<Action, string> = {
    activate: "Activer l'abonnement",
    extend_trial: "Prolonger l'essai",
    suspend: "Suspendre",
    reactivate: "Réactiver",
};

const day = (iso?: string | null) =>
    iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "—";

export function subscriptionLabel(school: SubscriptionSchool): string {
    const status = school.subscriptionStatus ?? "TRIAL";
    if (status === "TRIAL") return `Essai jusqu'au ${day(school.trialEndsAt)}`;
    if (status === "ACTIVE") return `Abonnée jusqu'au ${day(school.subscriptionPeriodEndsAt)}`;
    return STATUS_LABEL[status] ?? status;
}

/** Console root : cycle de vie de l'abonnement d'une école (0a). Motif obligatoire, journalisé. */
export function SchoolSubscriptionDialog({
    school,
    plans,
    onClose,
    onDone,
}: {
    school: SubscriptionSchool | null;
    plans: { id: string; name: string }[];
    onClose: () => void;
    onDone: () => void;
}) {
    const [action, setAction] = useState<Action>("activate");
    const [planId, setPlanId] = useState("");
    const [date, setDate] = useState("");
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);

    if (!school) return null;
    const status = school.subscriptionStatus ?? "TRIAL";
    const available: Action[] =
        status === "CANCELED" || status === "PAST_DUE"
            ? ["reactivate", "activate", "extend_trial"]
            : status === "ACTIVE"
              ? ["activate", "suspend"]
              : ["activate", "extend_trial", "suspend"];
    const current = available.includes(action) ? action : available[0];
    const plan = planId || school.planId || plans[0]?.id || "";
    const needsDate = current === "activate" || current === "extend_trial";

    const problem =
        reason.trim().length < 3
            ? "Indiquez le motif (3 caractères au moins)."
            : needsDate && !date
              ? current === "activate"
                  ? "Indiquez la fin de la période payée."
                  : "Indiquez la nouvelle fin d'essai."
              : current === "activate" && !plan
                ? "Choisissez l'offre."
                : null;

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        if (problem || !school) return;
        setBusy(true);
        const iso = date ? new Date(`${date}T23:59:59.000Z`).toISOString() : undefined;
        const body =
            current === "activate"
                ? { action: current, planId: plan, periodEndsAt: iso, reason: reason.trim() }
                : current === "extend_trial"
                  ? { action: current, trialEndsAt: iso, reason: reason.trim() }
                  : { action: current, reason: reason.trim() };
        try {
            const res = await fetch(`/api/root/schools/${school.id}/subscription`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(typeof data?.error === "string" ? data.error : "Le changement n'a pas été enregistré.");
                return;
            }
            toast.success(`${ACTION_LABEL[current]} : enregistré pour ${school.name}.`);
            setReason("");
            setDate("");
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
                        <DialogTitle>Abonnement · {school.name}</DialogTitle>
                        <DialogDescription>État actuel : {subscriptionLabel(school)}.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-1.5">
                        <Label htmlFor="sub-action">Action</Label>
                        <select
                            id="sub-action"
                            value={current}
                            onChange={(e) => setAction(e.target.value as Action)}
                            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        >
                            {available.map((a) => (
                                <option key={a} value={a}>
                                    {ACTION_LABEL[a]}
                                </option>
                            ))}
                        </select>
                    </div>
                    {current === "activate" ? (
                        <div className="space-y-1.5">
                            <Label htmlFor="sub-plan">Offre</Label>
                            <select
                                id="sub-plan"
                                value={plan}
                                onChange={(e) => setPlanId(e.target.value)}
                                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                            >
                                {plans.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    ) : null}
                    {needsDate ? (
                        <div className="space-y-1.5">
                            <Label htmlFor="sub-date">
                                {current === "activate" ? "Fin de la période payée" : "Nouvelle fin d'essai"}
                            </Label>
                            <Input id="sub-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                        </div>
                    ) : null}
                    {current === "suspend" ? (
                        <p className="text-xs text-muted-foreground">
                            Le personnel de l&apos;école ne peut plus rien enregistrer ; les familles gardent l&apos;accès et
                            peuvent toujours payer l&apos;école.
                        </p>
                    ) : null}
                    <div className="space-y-1.5">
                        <Label htmlFor="sub-reason">Motif (inscrit au journal)</Label>
                        <textarea
                            id="sub-reason"
                            value={reason}
                            maxLength={300}
                            onChange={(e) => setReason(e.target.value)}
                            className="min-h-[64px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        />
                    </div>
                    {problem && reason ? (
                        <p className="text-xs text-destructive" role="alert">
                            {problem}
                        </p>
                    ) : null}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                            Fermer
                        </Button>
                        <Button
                            type="submit"
                            variant={current === "suspend" ? "destructive" : "default"}
                            disabled={busy || Boolean(problem)}
                        >
                            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                            {ACTION_LABEL[current]}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
