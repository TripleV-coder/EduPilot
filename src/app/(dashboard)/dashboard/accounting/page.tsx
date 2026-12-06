"use client";

import { toast } from "sonner";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";

import { PageGuard } from "@/components/guard/page-guard";
import { Permission } from "@/lib/rbac/permissions";
import { fetcher } from "@/lib/fetcher";

import { Badge, Button, Card, Chip } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageEmpty, PageError, PageLoading } from "@/components/layout/page-states";
import { SubLabel } from "@/components/edu-homes/_shared";
import { SendJournalButton } from "@/components/accounting/send-journal-button";

type JournalLine = {
    id: string;
    amountFcfa: string;
    label: string | null;
    debit: { code: string; label: string } | null;
    credit: { code: string; label: string } | null;
};

type JournalEntryRow = {
    id: string;
    pieceRef: string;
    entryDate: string;
    label: string;
    lines: JournalLine[];
};

type ExpenseAccount = {
    code: string;
    label: string;
    balanceFcfa: string;
    pct: number;
};

type AccountingOverview = {
    schoolId: string;
    fiscalYear: { id: string; label: string; status: "OPEN" | "CLOSED" } | null;
    kpis: {
        cashBalanceFcfa: string;
        bankBalanceFcfa: string;
        momoBalanceFcfa: string;
        exerciseResultFcfa: string;
        journalEntryCount: number;
    };
    journalEntries: JournalEntryRow[];
    expenseAccounts: ExpenseAccount[];
    expenseTotalFcfa: string;
};

const FR_NUMBER = new Intl.NumberFormat("fr-FR");
const FR_DATE_SHORT = new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
});

const EXPENSE_TONES: Array<"brand" | "info" | "warning" | "success" | "danger" | "neutral"> = [
    "brand",
    "info",
    "warning",
    "success",
    "danger",
    "neutral",
];

// Échéances fiscales : saisies par l'école (décision du 2026-12-06), jamais
// inventées — les dates dépendent du régime de chaque établissement.
const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

type UpcomingDeadline = { id: string; label: string; day: number; month: number | null; dueDate: string; daysLeft: number };

function deadlineTone(daysLeft: number): "danger" | "warning" | "info" {
    if (daysLeft <= 7) return "danger";
    if (daysLeft <= 30) return "warning";
    return "info";
}

function deadlineWhen(d: UpcomingDeadline): string {
    const date = new Date(`${d.dueDate}T00:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
    if (d.daysLeft === 0) return `aujourd'hui · ${date}`;
    return d.daysLeft === 1 ? `demain · ${date}` : `${date} · J-${d.daysLeft}`;
}

function fmtMillions(value: string | bigint | number): string {
    const n = typeof value === "bigint" ? Number(value) : Number(value);
    const sign = n < 0 ? "−" : "";
    const abs = Math.abs(n);
    if (abs >= 1_000_000) {
        return `${sign}${(abs / 1_000_000).toFixed(1).replace(".", ",")}`;
    }
    if (abs >= 1_000) {
        return `${sign}${Math.round(abs / 1000)} k`;
    }
    return FR_NUMBER.format(n);
}

function fmtFcfa(value: string | bigint | number): string {
    const n = typeof value === "bigint" ? Number(value) : Number(value);
    return FR_NUMBER.format(n);
}

function signedResultPrefix(n: number): string {
    return n > 0 ? "+" : n < 0 ? "−" : "";
}

export default function AccountingPage() {
    return (
        <PageGuard
            permission={Permission.SCHOOL_READ}
            roles={["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"]}
        >
            <AccountingPageContent />
        </PageGuard>
    );
}

function AccountingPageContent() {
    const { data, error, isLoading, mutate } = useSWR<AccountingOverview>(
        "/api/accounting/overview",
        fetcher,
        { revalidateOnFocus: false },
    );
    const [opening, setOpening] = React.useState(false);
    const [syncing, setSyncing] = React.useState(false);

    // FIN-04 : les encaissements de scolarité sont passés au journal à chaque
    // paiement ; ce bouton rattrape les paiements antérieurs (idempotent).
    const syncPayments = async () => {
        setSyncing(true);
        try {
            const res = await fetch("/api/accounting/sync-payments", { method: "POST" });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || "Rattrapage impossible");
            toast.success(
                body.entries > 0
                    ? `${body.entries} écriture(s) passée(s) au journal pour les paiements de scolarité.`
                    : "Tous les paiements de scolarité figurent déjà au journal.",
            );
            await mutate();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Rattrapage impossible");
        } finally {
            setSyncing(false);
        }
    };

    const openExercise = async () => {
        setOpening(true);
        try {
            const res = await fetch("/api/accounting/fiscal-year", { method: "POST" });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || "Impossible d'ouvrir l'exercice");
            await mutate();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Impossible d'ouvrir l'exercice");
        } finally {
            setOpening(false);
        }
    };

    if (isLoading) {
        return (
            <PageShell>
                <PageHeader
                    title="Comptabilité OHADA"
                    description="Chargement de l'exercice…"
                    breadcrumbs={[
                        { label: "Administration" },
                        { label: "Finance" },
                        { label: "Comptabilité" },
                    ]}
                />
                <PageLoading label="Chargement de l'exercice comptable…" />
            </PageShell>
        );
    }

    if (error || !data) {
        return (
            <PageShell>
                <PageHeader
                    title="Comptabilité OHADA"
                    description="Impossible de charger l'exercice"
                    breadcrumbs={[
                        { label: "Administration" },
                        { label: "Finance" },
                        { label: "Comptabilité" },
                    ]}
                />
                <PageError message="Le service comptabilité est momentanément indisponible." />
            </PageShell>
        );
    }

    const hasFiscalYear = data.fiscalYear !== null;
    const hasJournalEntries = data.journalEntries.length > 0;
    const fiscalLabel = data.fiscalYear?.label ?? "—";

    const resultN = Number(data.kpis.exerciseResultFcfa);
    const resultTone: "success" | "warning" | "danger" =
        resultN >= 0 ? "success" : "danger";

    return (
        <PageShell>
            <PageHeader
                title={`Comptabilité OHADA · exercice ${fiscalLabel}`}
                description="Plan SYSCOHADA révisé · clôture mensuelle · export DGI"
                breadcrumbs={[
                    { label: "Administration" },
                    { label: "Finance" },
                    { label: "Comptabilité" },
                ]}
                actions={
                    <>
                        <Badge variant="success" icon="check">
                            Conforme SYSCOHADA
                        </Badge>
                        <Button
                            variant="secondary"
                            icon="download"
                            onClick={() => {
                                const url = data?.fiscalYear?.id
                                    ? `/api/accounting/export?fiscalYearId=${data.fiscalYear.id}&format=itas`
                                    : "/api/accounting/export?format=itas";
                                window.open(url, "_blank");
                            }}
                            disabled={!hasFiscalYear}
                            title={hasFiscalYear ? "Télécharger l'export DGI iTAS (CSV SYSCOHADA)" : "Aucun exercice fiscal actif"}
                        >
                            Export DGI · iTAS
                        </Button>
                        <Button
                            variant="secondary"
                            icon="money"
                            onClick={() => void syncPayments()}
                            disabled={syncing}
                            title="Passer au journal les paiements de scolarité enregistrés avant l'automatisation"
                        >
                            {syncing ? "Rattrapage…" : "Rattraper les paiements"}
                        </Button>
                        <Link href="/dashboard/accounting/entries/new">
                            <Button icon="plus">Nouvelle écriture</Button>
                        </Link>
                    </>
                }
            />

            {!hasFiscalYear ? (
                <PageEmpty
                    icon="money"
                    title="Ouvrir l'exercice fiscal"
                    description="Chargez le plan comptable SYSCOHADA (classes 1 à 8, dont le compte 60 Achats et le compte 57 Caisse) pour saisir les écritures."
                    actions={[{ label: opening ? "Ouverture…" : "Ouvrir l'exercice", onClick: () => void openExercise() }]}
                />
            ) : (
                <>
                    <div
                        style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}
                        className="kpi-grid"
                    >
                        <Kpi
                            label="Caisse · espèces"
                            value={fmtMillions(data.kpis.cashBalanceFcfa)}
                            unit="M FCFA"
                            hint="Plan 57 · rapprochement quotidien"
                            tone="warning"
                        />
                        <Kpi
                            label="Banques"
                            value={fmtMillions(data.kpis.bankBalanceFcfa)}
                            unit="M FCFA"
                            hint="Plan 52 · Ecobank / BoA"
                            tone="brand"
                        />
                        <Kpi
                            label="Mobile Money"
                            value={fmtMillions(data.kpis.momoBalanceFcfa)}
                            unit="M FCFA"
                            hint="Plan 53 · MTN · Moov · Celtiis"
                            tone="success"
                        />
                        <Kpi
                            label="Résultat exercice"
                            value={`${signedResultPrefix(resultN)}${fmtMillions(Math.abs(resultN))}`}
                            unit="M FCFA"
                            hint={`Cumul ${fiscalLabel}`}
                            tone={resultTone}
                            big
                        />
                    </div>

                    <div
                        style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr", gap: 14 }}
                        className="acc-grid"
                    >
                        <JournalCard
                            entries={data.journalEntries}
                            total={data.kpis.journalEntryCount}
                            hasEntries={hasJournalEntries}
                        />

                        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                            <ExpensesCard
                                expenses={data.expenseAccounts}
                                totalFcfa={data.expenseTotalFcfa}
                            />
                            <DeadlinesCard />
                            <AuditorCard
                                fiscalYearId={data.fiscalYear?.id ?? null}
                                fiscalLabel={data.fiscalYear?.label ?? null}
                            />
                        </div>
                    </div>
                </>
            )}

            <style jsx global>{`
                @media (max-width: 960px) {
                    .kpi-grid {
                        grid-template-columns: repeat(2, 1fr) !important;
                    }
                    .acc-grid {
                        grid-template-columns: minmax(0, 1fr) !important;
                    }
                }
            `}</style>
        </PageShell>
    );
}

function Kpi({
    label,
    value,
    unit,
    hint,
    tone = "brand",
    big = false,
}: {
    label: string;
    value: string;
    unit?: string;
    hint?: string;
    tone?: "brand" | "info" | "success" | "warning" | "danger";
    big?: boolean;
}) {
    return (
        <div
            style={{
                padding: big ? 20 : 16,
                borderRadius: 14,
                background: `var(--${tone}-50)`,
                border: `1px solid var(--${tone}-200)`,
            }}
        >
            <div
                style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: `var(--${tone}-700)`,
                }}
            >
                {label}
            </div>
            <div
                className="eduflow-display tabular"
                style={{
                    fontSize: big ? 38 : 28,
                    fontWeight: 800,
                    color: `var(--${tone}-900)`,
                    marginTop: 4,
                    lineHeight: 1,
                    fontVariantNumeric: "tabular-nums",
                }}
            >
                {value}
                {unit ? (
                    <span
                        style={{
                            fontSize: big ? 14 : 12,
                            fontWeight: 600,
                            color: `var(--${tone}-700)`,
                            marginLeft: 4,
                        }}
                    >
                        {unit}
                    </span>
                ) : null}
            </div>
            {hint ? (
                <div
                    style={{
                        fontSize: 12,
                        color: `var(--${tone}-800)`,
                        marginTop: 6,
                        lineHeight: 1.5,
                    }}
                >
                    {hint}
                </div>
            ) : null}
        </div>
    );
}

function JournalCard({
    entries,
    total,
    hasEntries,
}: {
    entries: JournalEntryRow[];
    total: number;
    hasEntries: boolean;
}) {
    // Compute period totals
    const totals = React.useMemo(() => {
        let debit = 0;
        let credit = 0;
        for (const e of entries) {
            for (const l of e.lines) {
                if (l.debit) debit += Number(l.amountFcfa);
                if (l.credit) credit += Number(l.amountFcfa);
            }
        }
        return { debit, credit };
    }, [entries]);

    // Flatten lines for table render (one row per line for readability)
    const flatRows = React.useMemo(
        () =>
            entries.flatMap((e) =>
                e.lines.map((l) => ({
                    entry: e,
                    line: l,
                })),
            ),
        [entries],
    );

    return (
        <Card padding={0} style={{ overflow: "hidden" }}>
            <div
                style={{
                    padding: "14px 18px",
                    borderBottom: "1px solid var(--border-subtle)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                }}
            >
                <div>
                    <h2 className="eduflow-display" style={{ fontSize: 16, margin: 0 }}>
                        Journal des opérations
                    </h2>
                    <p
                        style={{
                            fontSize: 12,
                            color: "var(--text-tertiary)",
                            margin: "2px 0 0",
                        }}
                    >
                        {total} écriture{total > 1 ? "s" : ""} validée{total > 1 ? "s" : ""} ·
                        auto-équilibré
                    </p>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Chip active>Tous</Chip>
                </div>
            </div>
            {!hasEntries ? (
                <div
                    style={{
                        padding: "48px 24px",
                        textAlign: "center",
                        color: "var(--eduflow-text-tertiary)",
                        fontSize: 13,
                    }}
                >
                    Aucune écriture comptable sur cet exercice.
                </div>
            ) : (
                <div style={{ overflowX: "auto" }}>
                    <table
                        style={{
                            width: "100%",
                            borderCollapse: "collapse",
                            fontSize: 12,
                        }}
                    >
                        <thead>
                            <tr style={{ background: "var(--surface-sunken)" }}>
                                {[
                                    "Date",
                                    "N° pièce",
                                    "Compte SYSCOHADA",
                                    "Libellé",
                                    "Débit",
                                    "Crédit",
                                ].map((h) => (
                                    <th
                                        key={h}
                                        style={{
                                            padding: "10px 14px",
                                            textAlign:
                                                h === "Débit" || h === "Crédit" ? "right" : "left",
                                            fontSize: 12,
                                            fontWeight: 700,
                                            color: "var(--text-tertiary)",
                                        }}
                                    >
                                        {h}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {flatRows.map(({ entry, line }, i) => {
                                const account = line.debit ?? line.credit;
                                return (
                                    <tr
                                        key={line.id}
                                        style={{
                                            borderTop: i > 0 ? "1px solid var(--border-subtle)" : 0,
                                        }}
                                    >
                                        <td
                                            style={{
                                                padding: "10px 14px",
                                                fontFamily:
                                                    "var(--eduflow-font-mono, monospace)",
                                                fontSize: 12,
                                                color: "var(--text-tertiary)",
                                            }}
                                        >
                                            {FR_DATE_SHORT.format(new Date(entry.entryDate))}
                                        </td>
                                        <td
                                            style={{
                                                padding: "10px 14px",
                                                fontFamily:
                                                    "var(--eduflow-font-mono, monospace)",
                                                fontSize: 12,
                                                color: "var(--brand-700)",
                                                fontWeight: 600,
                                            }}
                                        >
                                            {entry.pieceRef}
                                        </td>
                                        <td style={{ padding: "10px 14px", fontSize: 12 }}>
                                            {account ? (
                                                <>
                                                    <span
                                                        style={{
                                                            fontFamily:
                                                                "var(--eduflow-font-mono, monospace)",
                                                            fontWeight: 700,
                                                            marginRight: 4,
                                                        }}
                                                    >
                                                        {account.code}
                                                    </span>
                                                    <span
                                                        style={{
                                                            color: "var(--text-tertiary)",
                                                        }}
                                                    >
                                                        {account.label}
                                                    </span>
                                                </>
                                            ) : (
                                                <span style={{ color: "var(--text-tertiary)" }}>—</span>
                                            )}
                                        </td>
                                        <td
                                            style={{
                                                padding: "10px 14px",
                                                color: "var(--text-secondary)",
                                            }}
                                        >
                                            {line.label ?? entry.label}
                                        </td>
                                        <td
                                            className="tabular"
                                            style={{
                                                padding: "10px 14px",
                                                textAlign: "right",
                                                fontVariantNumeric: "tabular-nums",
                                            }}
                                        >
                                            {line.debit ? (
                                                <span
                                                    style={{
                                                        fontSize: 12,
                                                        fontWeight: 700,
                                                        color: "var(--danger-700)",
                                                    }}
                                                >
                                                    {fmtFcfa(line.amountFcfa)}
                                                </span>
                                            ) : null}
                                        </td>
                                        <td
                                            className="tabular"
                                            style={{
                                                padding: "10px 14px",
                                                textAlign: "right",
                                                fontVariantNumeric: "tabular-nums",
                                            }}
                                        >
                                            {line.credit ? (
                                                <span
                                                    style={{
                                                        fontSize: 12,
                                                        fontWeight: 700,
                                                        color: "var(--success-700)",
                                                    }}
                                                >
                                                    {fmtFcfa(line.amountFcfa)}
                                                </span>
                                            ) : null}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                        <tfoot>
                            <tr
                                style={{
                                    background: "var(--surface-sunken)",
                                    borderTop: "2px solid var(--brand-600)",
                                }}
                            >
                                <td
                                    colSpan={4}
                                    style={{
                                        padding: "12px 14px",
                                        fontWeight: 700,
                                        fontSize: 12,
                                        color: "var(--text-secondary)",
                                    }}
                                >
                                    Totaux période affichée
                                </td>
                                <td
                                    className="tabular eduflow-display"
                                    style={{
                                        padding: "12px 14px",
                                        textAlign: "right",
                                        fontVariantNumeric: "tabular-nums",
                                    }}
                                >
                                    <span
                                        style={{
                                            fontSize: 14,
                                            fontWeight: 800,
                                            color: "var(--danger-700)",
                                        }}
                                    >
                                        {fmtMillions(totals.debit)} M
                                    </span>
                                </td>
                                <td
                                    className="tabular eduflow-display"
                                    style={{
                                        padding: "12px 14px",
                                        textAlign: "right",
                                        fontVariantNumeric: "tabular-nums",
                                    }}
                                >
                                    <span
                                        style={{
                                            fontSize: 14,
                                            fontWeight: 800,
                                            color: "var(--success-700)",
                                        }}
                                    >
                                        {fmtMillions(totals.credit)} M
                                    </span>
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            )}
        </Card>
    );
}

function ExpensesCard({
    expenses,
    totalFcfa,
}: {
    expenses: ExpenseAccount[];
    totalFcfa: string;
}) {
    return (
        <Card padding={0}>
            <div
                style={{
                    padding: "14px 18px",
                    borderBottom: "1px solid var(--border-subtle)",
                }}
            >
                <h2 className="eduflow-display" style={{ fontSize: 15, margin: 0 }}>
                    Postes principaux · charges
                </h2>
                <p
                    style={{
                        fontSize: 12,
                        color: "var(--text-tertiary)",
                        margin: "2px 0 0",
                    }}
                >
                    Cumul exercice · {fmtMillions(totalFcfa)} M FCFA
                </p>
            </div>
            <div
                style={{
                    padding: 18,
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                }}
            >
                {expenses.length === 0 ? (
                    <p style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                        Aucune charge enregistrée.
                    </p>
                ) : (
                    expenses.map((p, idx) => {
                        const tone = EXPENSE_TONES[idx % EXPENSE_TONES.length];
                        const fillColor =
                            tone === "neutral"
                                ? "var(--neutral-500)"
                                : `var(--${tone}-600)`;
                        return (
                            <div key={p.code}>
                                <div
                                    style={{
                                        display: "flex",
                                        alignItems: "baseline",
                                        marginBottom: 4,
                                    }}
                                >
                                    <span
                                        style={{
                                            width: 40,
                                            fontSize: 12,
                                            fontWeight: 700,
                                            color: "var(--text-tertiary)",
                                            fontFamily:
                                                "var(--eduflow-font-mono, monospace)",
                                        }}
                                    >
                                        {p.code}
                                    </span>
                                    <span
                                        style={{
                                            flex: 1,
                                            fontSize: 12,
                                            fontWeight: 600,
                                        }}
                                    >
                                        {p.label}
                                    </span>
                                    <span
                                        className="tabular eduflow-display"
                                        style={{
                                            fontSize: 13,
                                            fontWeight: 700,
                                            fontVariantNumeric: "tabular-nums",
                                        }}
                                    >
                                        {fmtMillions(p.balanceFcfa)} M
                                    </span>
                                </div>
                                <div
                                    style={{
                                        height: 6,
                                        background: "var(--neutral-100)",
                                        borderRadius: 3,
                                        overflow: "hidden",
                                    }}
                                >
                                    <div
                                        style={{
                                            height: "100%",
                                            width: `${p.pct}%`,
                                            background: fillColor,
                                            borderRadius: 3,
                                        }}
                                    />
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </Card>
    );
}

function DeadlinesCard() {
    const { data, error, isLoading, mutate } = useSWR<{ deadlines: UpcomingDeadline[] }>("/api/accounting/fiscal-deadlines", fetcher);
    const [adding, setAdding] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [form, setForm] = React.useState({ label: "", day: "", month: "" });
    const deadlines = data?.deadlines ?? [];
    const dayNumber = Number(form.day);
    const valid = form.label.trim() !== "" && Number.isInteger(dayNumber) && dayNumber >= 1 && dayNumber <= 31;

    const add = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!valid) return;
        setSaving(true);
        try {
            const res = await fetch("/api/accounting/fiscal-deadlines", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ label: form.label.trim(), day: dayNumber, month: form.month === "" ? null : Number(form.month) }),
            });
            if (!res.ok) {
                const body = (await res.json().catch(() => ({}))) as { error?: string };
                throw new Error(body.error ?? "Enregistrement impossible");
            }
            toast.success("Échéance ajoutée.");
            setForm({ label: "", day: "", month: "" });
            setAdding(false);
            await mutate();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Enregistrement impossible");
        } finally {
            setSaving(false);
        }
    };

    const remove = async (id: string) => {
        const res = await fetch(`/api/accounting/fiscal-deadlines/${encodeURIComponent(id)}`, { method: "DELETE" });
        if (!res.ok) {
            toast.error("Impossible de retirer cette échéance.");
            return;
        }
        toast.success("Échéance retirée.");
        await mutate();
    };

    const fieldStyle: React.CSSProperties = { fontSize: 13, padding: "6px 8px", borderRadius: 6, border: "1px solid var(--brand-200)", background: "white", width: "100%" };

    return (
        <Card
            padding={16}
            style={{
                background: "var(--brand-50)",
                border: "1px solid var(--brand-200)",
            }}
        >
            <SubLabel>Échéances fiscales et sociales</SubLabel>
            <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
                {isLoading ? (
                    <p style={{ fontSize: 12, color: "var(--brand-700)", margin: 0 }}>Chargement…</p>
                ) : error ? (
                    <p role="alert" style={{ fontSize: 12, color: "var(--danger-700)", margin: 0 }}>
                        Échéances indisponibles.{" "}
                        <button type="button" onClick={() => void mutate()} style={{ textDecoration: "underline", background: "none", border: 0, padding: 0, color: "inherit", cursor: "pointer" }}>
                            Réessayer
                        </button>
                    </p>
                ) : deadlines.length === 0 ? (
                    <p style={{ fontSize: 12, color: "var(--brand-700)", margin: 0, lineHeight: 1.45 }}>
                        Aucune échéance saisie. Ajoutez celles de votre régime (DGI, CNSS) : elles s&apos;afficheront ici, la plus proche en premier.
                    </p>
                ) : (
                    deadlines.map((e, i) => {
                        const tone = deadlineTone(e.daysLeft);
                        return (
                            <div
                                key={e.id}
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 10,
                                    padding: "6px 0",
                                    borderTop: i > 0 ? "1px solid var(--brand-200)" : 0,
                                }}
                            >
                                <span aria-hidden style={{ width: 6, height: 6, borderRadius: 3, background: `var(--${tone}-600)` }} />
                                <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: "var(--brand-900)" }}>
                                    {e.label}
                                    <span style={{ display: "block", fontWeight: 400, color: "var(--brand-700)" }}>
                                        {e.month === null ? `chaque mois, le ${e.day}` : `chaque année, le ${e.day} ${MONTHS_FR[e.month - 1]}`}
                                    </span>
                                </span>
                                <Badge variant={tone} size="sm">
                                    {deadlineWhen(e)}
                                </Badge>
                                <button
                                    type="button"
                                    onClick={() => void remove(e.id)}
                                    aria-label={`Retirer l'échéance ${e.label}`}
                                    style={{ background: "none", border: 0, cursor: "pointer", color: "var(--brand-700)", fontSize: 14, padding: 2 }}
                                >
                                    ×
                                </button>
                            </div>
                        );
                    })
                )}
            </div>
            {adding ? (
                <form onSubmit={add} aria-label="Nouvelle échéance" style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                    <label style={{ fontSize: 12 }}>
                        Libellé
                        <input style={fieldStyle} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} required maxLength={120} />
                    </label>
                    <div style={{ display: "flex", gap: 8 }}>
                        <label style={{ fontSize: 12, flex: 1 }}>
                            Jour
                            <input style={fieldStyle} type="number" min={1} max={31} value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} required />
                        </label>
                        <label style={{ fontSize: 12, flex: 2 }}>
                            Mois
                            <select style={fieldStyle} value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })}>
                                <option value="">Chaque mois</option>
                                {MONTHS_FR.map((m, i) => (
                                    <option key={m} value={String(i + 1)}>{m}</option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                        <Button type="submit" size="sm" disabled={!valid || saving}>Enregistrer</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)} disabled={saving}>Annuler</Button>
                    </div>
                </form>
            ) : (
                <div style={{ marginTop: 10 }}>
                    <Button type="button" size="sm" variant="secondary" onClick={() => setAdding(true)}>Ajouter une échéance</Button>
                </div>
            )}
        </Card>
    );
}

function AuditorCard({
    fiscalYearId,
    fiscalLabel,
}: {
    fiscalYearId: string | null;
    fiscalLabel: string | null;
}) {
    return (
        <Card padding={16}>
            <SubLabel>Révision &amp; transmission</SubLabel>
            <p
                style={{
                    fontSize: 12,
                    color: "var(--eduflow-text-tertiary)",
                    margin: "8px 0 0",
                    lineHeight: 1.5,
                }}
            >
                Transmettez le journal à la direction et à la comptabilité pour
                révision avant envoi au cabinet d&apos;audit. L&apos;export
                SYSCOHADA / DGI est joint au message.
            </p>
            <SendJournalButton fiscalYearId={fiscalYearId} fiscalLabel={fiscalLabel} />
        </Card>
    );
}
