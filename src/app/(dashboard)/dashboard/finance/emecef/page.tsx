"use client";

/**
 * Factures normalisées (e-MECeF, ADR-0015) émises pour les paiements de l'école : à émettre, en attente
 * de confirmation de la DGI, émises, refusées. Une facture à émettre ou refusée peut être relancée.
 * Rien ne s'émet tant que l'école n'a pas saisi son jeton DGI (Paramètres → Facturation).
 */
import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { toast } from "sonner";

import { fetcher } from "@/lib/fetcher";
import { useSchool } from "@/components/providers/school-provider";
import { PageGuard } from "@/components/guard/page-guard";
import { Badge, Button, Card } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageError } from "@/components/layout/page-states";
import { formatCurrency } from "@/lib/types/finance";

type Status = "TO_ISSUE" | "AWAITING_CONFIRMATION" | "ISSUED" | "REJECTED" | "NOT_APPLICABLE";
type Filter = Status | "PENDING_ALL";
interface Invoice {
    id: string;
    type: string;
    status: Status;
    attempts: number;
    lastError: string | null;
    codeMecef: string | null;
    nim: string | null;
    issuedAt: string | null;
    createdAt: string;
    payment: { amount: number; receiptNumber: string | null; paidAt: string | null; feeName: string };
}

const STATUS_LABEL: Record<Status, string> = {
    TO_ISSUE: "À émettre",
    AWAITING_CONFIRMATION: "En attente de la DGI",
    ISSUED: "Émise",
    REJECTED: "Refusée",
    NOT_APPLICABLE: "Sans objet",
};
const STATUS_VARIANT: Record<Status, "success" | "warning" | "danger" | "info" | "neutral"> = {
    TO_ISSUE: "warning",
    AWAITING_CONFIRMATION: "info",
    ISSUED: "success",
    REJECTED: "danger",
    NOT_APPLICABLE: "neutral",
};
const FILTERS: Array<{ id: Filter; label: string }> = [
    { id: "PENDING_ALL", label: "À traiter" },
    { id: "ISSUED", label: "Émises" },
    { id: "REJECTED", label: "Refusées" },
];

export default function EmecefInvoicesPage() {
    return (
        <PageGuard roles={["NETWORK_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"]}>
            <EmecefInvoicesContent />
        </PageGuard>
    );
}

function EmecefInvoicesContent() {
    const { schoolId } = useSchool();
    const [filter, setFilter] = useState<Filter>("PENDING_ALL");
    const [retrying, setRetrying] = useState<string | null>(null);
    const key = schoolId ? `/api/schools/${schoolId}/emecef/invoices?status=${filter}&limit=200` : null;
    const { data, error, isLoading, mutate } = useSWR<{ data: Invoice[] }>(key, fetcher);

    const retry = async (invoice: Invoice) => {
        if (!schoolId) return;
        setRetrying(invoice.id);
        try {
            const res = await fetch(`/api/schools/${schoolId}/emecef/invoices/${invoice.id}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "retry" }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Relance impossible.");
            toast.success("Facture remise dans la file d'émission.");
            await mutate();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Relance impossible.");
        } finally {
            setRetrying(null);
        }
    };

    return (
        <PageShell className="max-w-5xl pb-12">
            <PageHeader
                title="Factures normalisées"
                description="Factures e-MECeF de la DGI émises pour les paiements de l'école. Rien n'est émis tant que le jeton DGI de l'école n'est pas saisi."
                breadcrumbs={[{ label: "Finance", href: "/dashboard/finance" }, { label: "Factures normalisées" }]}
                actions={
                    <Link href="/dashboard/settings/invoicing">
                        <Button variant="secondary" size="sm">Réglage du jeton DGI</Button>
                    </Link>
                }
            />
            <Card padding={0}>
                <div className="flex flex-wrap gap-2 border-b px-5 py-4" style={{ borderColor: "var(--eduflow-border-subtle)" }} aria-label="Filtrer par statut">
                    {FILTERS.map((f) => (
                        <Button key={f.id} size="sm" variant={filter === f.id ? "primary" : "secondary"} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                            {f.label}
                        </Button>
                    ))}
                </div>
                <div>
                    {error ? <div className="px-5 py-4"><PageError error={error} message="Impossible de charger les factures normalisées." onRetry={() => void mutate()} /></div> : null}
                    {isLoading ? <p className="px-5 py-4" style={{ margin: 0, fontSize: 13 }}>Chargement…</p> : null}
                    {data && data.data.length === 0 ? (
                        <p className="px-5 py-4" style={{ margin: 0, fontSize: 13, color: "var(--eduflow-text-secondary)" }}>Aucune facture dans cette catégorie.</p>
                    ) : null}
                    {data?.data.map((invoice) => (
                        <div key={invoice.id} className="grid gap-1 border-b px-5 py-3" style={{ borderColor: "var(--eduflow-border-subtle)", fontSize: 13 }}>
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={STATUS_VARIANT[invoice.status]}>{STATUS_LABEL[invoice.status]}</Badge>
                                <strong>{invoice.type === "FA" ? "Avoir" : "Facture"}</strong>
                                <span>{invoice.payment.feeName} · {formatCurrency(invoice.payment.amount)}</span>
                                {invoice.payment.receiptNumber ? <span style={{ color: "var(--eduflow-text-secondary)" }}>Reçu {invoice.payment.receiptNumber}</span> : null}
                            </div>
                            {invoice.codeMecef ? <div style={{ color: "var(--eduflow-text-secondary)" }}>Code MECeF : {invoice.codeMecef}{invoice.nim ? ` · NIM ${invoice.nim}` : ""}</div> : null}
                            {invoice.lastError && invoice.status !== "ISSUED" ? <div style={{ color: "var(--eduflow-danger-700)" }}>Dernière erreur : {invoice.lastError}</div> : null}
                            <div className="flex flex-wrap items-center justify-between gap-2" style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                                <span>
                                    {invoice.issuedAt
                                        ? `Émise le ${new Date(invoice.issuedAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}`
                                        : `Créée le ${new Date(invoice.createdAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}`}
                                    {invoice.attempts > 0 ? ` · ${invoice.attempts} tentative(s)` : ""}
                                </span>
                                {invoice.status === "TO_ISSUE" || invoice.status === "REJECTED" ? (
                                    <Button size="sm" variant="secondary" loading={retrying === invoice.id} onClick={() => void retry(invoice)}>Relancer</Button>
                                ) : null}
                            </div>
                        </div>
                    ))}
                </div>
            </Card>
        </PageShell>
    );
}
