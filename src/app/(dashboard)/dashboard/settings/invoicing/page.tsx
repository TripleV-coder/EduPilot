"use client";

import * as React from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import { PageGuard } from "@/components/guard/page-guard";
import { fetcher } from "@/lib/fetcher";
import { useSchool } from "@/components/providers/school-provider";
import { Badge, Button, Card, Input } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageLoading, PageError } from "@/components/layout/page-states";

/**
 * Facture normalisée e-MECeF (DGI), ADR-0015. Chaque école saisit SON jeton
 * délivré par la DGI ; il est chiffré côté serveur et jamais réaffiché. Tant
 * qu'aucun jeton n'est saisi, rien n'est envoyé à la DGI. La direction règle le
 * raccordement ; la comptabilité suit les factures restées à émettre.
 */
type Settings = {
    ifu: string;
    taxGroup: string;
    tokenLast4: string;
    tokenExpiresAt: string | null;
    enabled: boolean;
    expired: boolean;
    active: boolean;
    lastCheckedAt: string | null;
    lastCheckResult: "valid" | "invalid" | "unreachable" | null;
};
type StatusResponse = {
    configured: boolean;
    settings: Settings | null;
    counts: Record<"TO_ISSUE" | "AWAITING_CONFIRMATION" | "ISSUED" | "REJECTED" | "NOT_APPLICABLE", number>;
    secretsAvailable: boolean;
};
type InvoiceRow = {
    id: string;
    type: "FV" | "FA";
    status: "TO_ISSUE" | "AWAITING_CONFIRMATION" | "REJECTED";
    attempts: number;
    lastError: string | null;
    createdAt: string;
    payment: { amount: number; receiptNumber: string | null; feeName: string };
};

const STATUS_LABEL: Record<InvoiceRow["status"], string> = {
    TO_ISSUE: "À émettre",
    AWAITING_CONFIRMATION: "À confirmer",
    REJECTED: "Refusée par la DGI",
};
const TAX_GROUPS = ["A", "B", "C", "D", "E", "F"] as const;
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—");

export default function InvoicingSettingsPage() {
    return (
        <PageGuard roles={["SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"]}>
            <InvoicingContent />
        </PageGuard>
    );
}

function InvoicingContent() {
    const { schoolId } = useSchool();
    const { data: session } = useSession();
    const canWrite = session?.user?.role === "SCHOOL_ADMIN" || session?.user?.role === "DIRECTOR";
    const base = schoolId ? `/api/schools/${schoolId}/emecef` : null;
    const { data, error, isLoading, mutate } = useSWR<StatusResponse>(base, fetcher, { revalidateOnFocus: false });
    const { data: pending, mutate: mutatePending } = useSWR<{ data: InvoiceRow[] }>(base ? `${base}/invoices` : null, fetcher, { revalidateOnFocus: false });

    const [ifu, setIfu] = React.useState("");
    const [token, setToken] = React.useState("");
    const [taxGroup, setTaxGroup] = React.useState<string>("");
    const [busy, setBusy] = React.useState<string | null>(null);
    const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; msg: string } | null>(null);

    async function call(path: string, method: string, body: unknown, key: string, success: string) {
        setBusy(key);
        setFeedback(null);
        try {
            const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(payload.error || "Opération refusée.");
            await Promise.all([mutate(), mutatePending()]);
            if (payload.result === "invalid") setFeedback({ type: "error", msg: "La DGI refuse ce jeton. Vérifiez-le ou demandez-en un nouveau." });
            else if (payload.result === "unreachable") setFeedback({ type: "error", msg: "La DGI est injoignable pour le moment. Réessayez plus tard." });
            else setFeedback({ type: "success", msg: success });
            return true;
        } catch (e) {
            setFeedback({ type: "error", msg: e instanceof Error ? e.message : "Erreur." });
            return false;
        } finally {
            setBusy(null);
        }
    }

    async function save(e: React.FormEvent) {
        e.preventDefault();
        if (!base) return;
        const ok = await call(base, "PUT", { ifu, token, taxGroup }, "save", "Raccordement enregistré. Les prochains paiements validés donneront lieu à une facture normalisée.");
        // Le jeton ne reste jamais à l'écran
        if (ok) setToken("");
    }

    const settings = data?.settings ?? null;

    return (
        <PageShell className="max-w-4xl pb-12">
            <PageHeader
                title="Facture normalisée (DGI)"
                description="Pour chaque paiement de scolarité ou d'inscription, l'école doit délivrer une facture normalisée e-MECeF. Elle se fait avec le jeton fourni par la DGI à votre établissement."
                breadcrumbs={[
                    { label: "Tableau de bord", href: "/dashboard" },
                    { label: "Paramètres", href: "/dashboard/settings" },
                    { label: "Facture normalisée" },
                ]}
            />
            {!schoolId ? (
                <PageError message="Sélectionnez d'abord un établissement." />
            ) : isLoading || (!data && !error) ? (
                <PageLoading label="Chargement du raccordement…" />
            ) : error ? (
                <PageError message="Impossible de charger le raccordement. Réessayez." onRetry={() => void mutate()} />
            ) : data ? (
                <div style={{ display: "grid", gap: 16 }}>
                    <Card padding={18}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                            <span style={{ fontSize: 13 }}>État du raccordement :</span>
                            {!settings ? (
                                <Badge variant="neutral" size="sm" dot>Non configuré : aucune facture normalisée n&apos;est émise</Badge>
                            ) : settings.active ? (
                                <Badge variant="success" size="sm" dot>Actif</Badge>
                            ) : (
                                <Badge variant="warning" size="sm" dot>{settings.expired ? "Jeton expiré" : "Désactivé"}</Badge>
                            )}
                        </div>
                        {!data.secretsAvailable ? (
                            <p role="alert" style={{ fontSize: 13, color: "var(--eduflow-danger-600)", marginTop: 10 }}>
                                Le chiffrement des secrets n&apos;est pas configuré sur ce serveur : le jeton ne peut pas être enregistré.
                                Contactez l&apos;exploitant de la plateforme.
                            </p>
                        ) : null}
                        {settings ? (
                            <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)", marginTop: 10, display: "grid", gap: 2 }}>
                                <div>IFU : {settings.ifu} · Groupe de taxation : {settings.taxGroup}</div>
                                <div>Jeton : ••••{settings.tokenLast4}{settings.tokenExpiresAt ? ` · expire le ${fmtDate(settings.tokenExpiresAt)}` : ""}</div>
                                <div>
                                    Dernier test : {fmtDate(settings.lastCheckedAt)}
                                    {settings.lastCheckResult === "valid" ? " (accepté par la DGI)" : settings.lastCheckResult === "invalid" ? " (refusé)" : settings.lastCheckResult === "unreachable" ? " (DGI injoignable)" : ""}
                                </div>
                            </div>
                        ) : null}
                        {canWrite && settings ? (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                                <Button variant="secondary" size="sm" loading={busy === "test"}
                                    onClick={() => void call(base!, "POST", { action: "test" }, "test", "Jeton accepté par la DGI.")}>
                                    Tester le jeton
                                </Button>
                                {settings.enabled ? (
                                    <Button variant="danger" size="sm" loading={busy === "disable"}
                                        onClick={() => {
                                            if (window.confirm("Désactiver le raccordement ? Plus aucune facture normalisée ne sera demandée ; l'historique reste consultable.")) {
                                                void call(base!, "DELETE", undefined, "disable", "Raccordement désactivé.");
                                            }
                                        }}>
                                        Désactiver
                                    </Button>
                                ) : null}
                            </div>
                        ) : null}
                    </Card>

                    <Card padding={18}>
                        <h2 className="eduflow-display" style={{ fontSize: 16, fontWeight: 700 }}>Factures normalisées</h2>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                            <Badge variant="success" size="sm">{data.counts.ISSUED} confirmée(s)</Badge>
                            <Badge variant="warning" size="sm">{data.counts.TO_ISSUE + data.counts.AWAITING_CONFIRMATION} à émettre</Badge>
                            <Badge variant={data.counts.REJECTED > 0 ? "danger" : "neutral"} size="sm">{data.counts.REJECTED} refusée(s)</Badge>
                        </div>
                        {pending && pending.data.length > 0 ? (
                            <ul style={{ display: "grid", gap: 10, marginTop: 14, padding: 0, listStyle: "none" }}>
                                {pending.data.map((inv) => (
                                    <li key={inv.id} style={{ fontSize: 13, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
                                        <span>
                                            {inv.type === "FA" ? "Avoir" : "Facture"} · {inv.payment.feeName} · {Math.abs(inv.payment.amount).toLocaleString("fr-FR")} FCFA
                                            {inv.payment.receiptNumber ? ` · reçu ${inv.payment.receiptNumber}` : ""}
                                            <br />
                                            <span style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                                                {STATUS_LABEL[inv.status]} · {inv.attempts} tentative(s){inv.lastError ? ` · ${inv.lastError}` : ""}
                                            </span>
                                        </span>
                                        <Button variant="secondary" size="sm" loading={busy === `retry-${inv.id}`}
                                            onClick={() => void call(`${base}/invoices/${inv.id}`, "POST", { action: "retry" }, `retry-${inv.id}`, "Relance programmée.")}>
                                            Relancer
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p style={{ fontSize: 13, marginTop: 12 }}>Aucune facture en attente.</p>
                        )}
                    </Card>

                    {canWrite && data.secretsAvailable ? (
                        <form onSubmit={save} aria-labelledby="emecef-form-title" style={{ display: "grid", gap: 12 }}>
                            <h2 id="emecef-form-title" className="eduflow-display" style={{ fontSize: 16, fontWeight: 700 }}>
                                {settings ? "Remplacer le jeton" : "Enregistrer le jeton de la DGI"}
                            </h2>
                            <Input label="IFU de l'établissement" autoComplete="off" required value={ifu}
                                onChange={(e) => setIfu(e.target.value.replace(/\D/g, "").slice(0, 13))} helper="13 chiffres" />
                            <Input label="Jeton e-MECeF" type="password" autoComplete="off" required value={token}
                                onChange={(e) => setToken(e.target.value)} helper="Délivré par la DGI. Il est chiffré et ne sera plus affiché." />
                            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                                Groupe de taxation des frais de scolarité
                                <select required value={taxGroup} onChange={(e) => setTaxGroup(e.target.value)}
                                    style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid var(--eduflow-border, #ccc)", fontSize: 13 }}>
                                    <option value="" disabled>Choisir…</option>
                                    {TAX_GROUPS.map((g) => <option key={g} value={g}>Groupe {g}</option>)}
                                </select>
                                <span style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                                    À choisir avec votre comptable selon le régime de l&apos;école ; à vérifier sur la documentation de la DGI.
                                </span>
                            </label>
                            <div style={{ display: "flex", justifyContent: "flex-end" }}>
                                <Button type="submit" icon="check" loading={busy === "save"} disabled={ifu.length !== 13 || token.length < 20 || !taxGroup}>
                                    Enregistrer
                                </Button>
                            </div>
                        </form>
                    ) : null}

                    {feedback ? (
                        <div role={feedback.type === "error" ? "alert" : "status"}
                            style={{
                                fontSize: 13, borderRadius: 10, padding: "10px 14px",
                                color: feedback.type === "error" ? "var(--eduflow-danger-600)" : "var(--eduflow-success-700)",
                                background: feedback.type === "error" ? "rgba(239,68,68,0.08)" : "var(--eduflow-success-50)",
                            }}>
                            {feedback.msg}
                        </div>
                    ) : null}
                </div>
            ) : null}
        </PageShell>
    );
}
