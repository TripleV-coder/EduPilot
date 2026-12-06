"use client";

/**
 * Réglages « Bulletin » : image de signature et cachet (dépôt unique), choix du
 * modèle avec aperçu, apparence, et délégation de la signature à un censeur ou
 * directeur des études pour une période précise (révocable).
 */
import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";

import { fetcher } from "@/lib/fetcher";
import { PageGuard } from "@/components/guard/page-guard";
import { Badge, Button, Card, Icon } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageError, PageLoading } from "@/components/layout/page-states";
import {
    COLUMN_IDS,
    COLUMN_LABELS,
    TEMPLATES,
    TEMPLATE_COLUMNS,
    TEMPLATE_LABELS,
    resolveDesign,
    type BulletinColumn,
    type BulletinDesign,
    type BulletinTemplate,
} from "@/lib/bulletins/design";

interface SettingsResponse {
    design: BulletinDesign;
    /** Niveau de l'école : défauts de l'aperçu (en-tête ministériel, colonnes du primaire). */
    schoolLevel: string | null;
    hasSignatureImage: boolean;
    hasStampImage: boolean;
}

interface DelegationsResponse {
    delegations: {
        id: string;
        periodName: string;
        academicYear: string;
        delegateName: string;
        grantedByName: string;
        grantedAt: string;
        revokedAt: string | null;
        active: boolean;
    }[];
    candidates: { id: string; name: string; role: string }[];
}

type PeriodOption = { id: string; name: string };

const ROLE_LABEL: Record<string, string> = {
    DIRECTOR: "Directeur",
    SCHOOL_ADMIN: "Administrateur",
    TEACHER: "Enseignant",
};

const dateFr = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export default function BulletinSettingsPage() {
    return (
        <PageGuard roles={["SCHOOL_ADMIN", "DIRECTOR"]}>
            <BulletinSettingsContent />
        </PageGuard>
    );
}

function BulletinSettingsContent() {
    const { data, error, isLoading, mutate } = useSWR<SettingsResponse>("/api/bulletins/settings", fetcher);
    const [draft, setDraft] = useState<BulletinDesign | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (data) setDraft(data.design);
    }, [data]);

    if (error) return <PageError message="Impossible de charger les réglages du bulletin." onRetry={() => mutate()} />;
    if (isLoading || !data || !draft) return <PageLoading />;

    const set = <K extends keyof BulletinDesign>(key: K, value: BulletinDesign[K]) => setDraft({ ...draft, [key]: value });

    const chooseTemplate = (template: BulletinTemplate) => setDraft({ ...draft, template, columns: [...TEMPLATE_COLUMNS[template]] });

    const toggleColumn = (id: BulletinColumn) => {
        if (id === "average") return;
        const has = draft.columns.includes(id);
        set("columns", COLUMN_IDS.filter((c) => (c === id ? !has : draft.columns.includes(c))));
    };

    const save = async () => {
        setSaving(true);
        try {
            const res = await fetch("/api/bulletins/settings", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    template: draft.template,
                    showLogo: draft.showLogo,
                    primaryColor: draft.primaryColor,
                    accentColor: draft.accentColor,
                    ministryHeader: draft.ministryHeader ?? "",
                    columns: draft.columns,
                    showAppreciations: draft.showAppreciations,
                    footerText: draft.footerText ?? "",
                    showStamp: draft.showStamp,
                }),
            });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || "Enregistrement impossible.");
            await mutate();
            toast.success("Réglages du bulletin enregistrés.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Enregistrement impossible.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <PageShell>
            <PageHeader title="Bulletin" description="Modèle, signature du chef d'établissement, cachet et délégation de signature." />

            <AssetsCard hasSignature={data.hasSignatureImage} hasStamp={data.hasStampImage} onChanged={() => mutate()} />

            <Card padding={20}>
                <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Modèle de bulletin</h2>
                <div className="mt-4 grid gap-4 md:grid-cols-3">
                    {TEMPLATES.map((template) => {
                        const selected = draft.template === template;
                        return (
                            <button
                                key={template}
                                type="button"
                                onClick={() => chooseTemplate(template)}
                                aria-pressed={selected}
                                className="rounded-xl p-4 text-left transition-colors"
                                style={{
                                    border: `2px solid ${selected ? draft.primaryColor : "var(--eduflow-border-subtle)"}`,
                                    background: selected ? `${draft.primaryColor}0f` : "var(--eduflow-surface-card)",
                                }}
                            >
                                <Preview template={template} design={draft} schoolLevel={data?.schoolLevel ?? null} />
                                <div className="mt-3 flex items-center gap-2">
                                    <span style={{ fontWeight: 700, fontSize: 14 }}>{TEMPLATE_LABELS[template].name}</span>
                                    {selected ? <Badge variant="brand" size="sm">Choisi</Badge> : null}
                                </div>
                                <div style={{ fontSize: 13, color: "var(--eduflow-text-secondary)", marginTop: 4 }}>{TEMPLATE_LABELS[template].description}</div>
                            </button>
                        );
                    })}
                </div>
            </Card>

            <Card padding={20}>
                <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Apparence</h2>
                <div className="mt-4 grid gap-5 md:grid-cols-2">
                    <label className="flex flex-col gap-1" style={{ fontSize: 13, fontWeight: 600 }}>
                        Couleur principale
                        <input type="color" value={draft.primaryColor} onChange={(e) => set("primaryColor", e.target.value)} style={{ height: 40, width: 80 }} />
                    </label>
                    <label className="flex flex-col gap-1" style={{ fontSize: 13, fontWeight: 600 }}>
                        Couleur d&apos;accent
                        <input type="color" value={draft.accentColor} onChange={(e) => set("accentColor", e.target.value)} style={{ height: 40, width: 80 }} />
                    </label>
                    <label className="flex flex-col gap-1 md:col-span-2" style={{ fontSize: 13, fontWeight: 600 }}>
                        En-tête ministériel (une ligne par ligne imprimée)
                        <textarea
                            rows={3}
                            maxLength={400}
                            value={draft.ministryHeader ?? ""}
                            onChange={(e) => set("ministryHeader", e.target.value || null)}
                            className="rounded-lg border p-2"
                            style={{ fontSize: 14, fontWeight: 400, borderColor: "var(--eduflow-border-subtle)" }}
                        />
                    </label>
                    <label className="flex flex-col gap-1 md:col-span-2" style={{ fontSize: 13, fontWeight: 600 }}>
                        Pied de page
                        <input
                            type="text"
                            maxLength={500}
                            value={draft.footerText ?? ""}
                            onChange={(e) => set("footerText", e.target.value || null)}
                            className="rounded-lg border p-2"
                            style={{ fontSize: 14, fontWeight: 400, borderColor: "var(--eduflow-border-subtle)" }}
                        />
                    </label>
                </div>

                <fieldset className="mt-5">
                    <legend style={{ fontSize: 13, fontWeight: 600 }}>Colonnes affichées</legend>
                    <div className="mt-2 grid gap-2 md:grid-cols-2">
                        {COLUMN_IDS.map((id) => (
                            <label key={id} className="flex items-center gap-2" style={{ fontSize: 14 }}>
                                <input type="checkbox" checked={draft.columns.includes(id)} disabled={id === "average"} onChange={() => toggleColumn(id)} />
                                {COLUMN_LABELS[id]}
                                {id === "average" ? <span style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>(toujours affichée)</span> : null}
                            </label>
                        ))}
                    </div>
                </fieldset>

                <div className="mt-5 flex flex-col gap-2" style={{ fontSize: 14 }}>
                    <label className="flex items-center gap-2">
                        <input type="checkbox" checked={draft.showLogo} onChange={(e) => set("showLogo", e.target.checked)} />
                        Afficher le logo de l&apos;établissement
                    </label>
                    <label className="flex items-center gap-2">
                        <input type="checkbox" checked={draft.showAppreciations} onChange={(e) => set("showAppreciations", e.target.checked)} />
                        Afficher les appréciations (professeurs et conseil de classe)
                    </label>
                    <label className="flex items-center gap-2">
                        <input type="checkbox" checked={draft.showStamp} onChange={(e) => set("showStamp", e.target.checked)} />
                        Afficher le cachet de l&apos;établissement sur les bulletins signés
                    </label>
                </div>

                <div className="mt-6">
                    <Button variant="primary" icon="check" loading={saving} onClick={save}>
                        Enregistrer les réglages
                    </Button>
                </div>
            </Card>

            <DelegationsCard />
        </PageShell>
    );
}

/** Aperçu schématique du modèle avec les couleurs et colonnes choisies. */
function Preview({ template, design, schoolLevel }: { template: BulletinTemplate; design: BulletinDesign; schoolLevel: string | null }) {
    const resolved = resolveDesign({ template, primaryColor: design.primaryColor, accentColor: design.accentColor, columns: template === design.template ? design.columns : null, ministryHeader: design.ministryHeader, showAppreciations: design.showAppreciations }, schoolLevel);
    const columns = ["Matière", ...resolved.columns.map((c) => COLUMN_LABELS[c].split(" ")[0])];
    return (
        <div aria-hidden className="rounded-lg bg-white p-2" style={{ border: "1px solid var(--eduflow-border-subtle)" }}>
            {resolved.ministryHeader ? (
                <div style={{ height: 6, margin: "0 20% 4px", background: "var(--eduflow-border-strong, #cbd5e1)", borderRadius: 3 }} />
            ) : null}
            <div style={{ height: 8, background: resolved.primaryColor, borderRadius: 3, marginBottom: 6 }} />
            <div className="flex gap-1" style={{ marginBottom: 4 }}>
                {columns.map((c, i) => (
                    <div key={`${c}-${i}`} style={{ flex: 1, height: 5, background: i === 0 ? resolved.primaryColor : `${resolved.primaryColor}66`, borderRadius: 2 }} />
                ))}
            </div>
            {[0, 1, 2].map((row) => (
                <div key={row} className="flex gap-1" style={{ marginBottom: 3 }}>
                    {columns.map((c, i) => (
                        <div key={`${c}-${i}`} style={{ flex: 1, height: 4, background: "var(--eduflow-border-subtle, #e2e8f0)", borderRadius: 2 }} />
                    ))}
                </div>
            ))}
            <div style={{ height: 6, width: "40%", marginLeft: "auto", marginTop: 6, background: resolved.accentColor, borderRadius: 3 }} />
        </div>
    );
}

function AssetsCard({ hasSignature, hasStamp, onChanged }: { hasSignature: boolean; hasStamp: boolean; onChanged: () => void }) {
    const [busy, setBusy] = useState<string | null>(null);
    const [version, setVersion] = useState(0);

    const upload = async (kind: "signature" | "stamp", file: File | undefined) => {
        if (!file) return;
        setBusy(kind);
        try {
            const form = new FormData();
            form.set("kind", kind);
            form.set("file", file);
            const res = await fetch("/api/bulletins/settings/assets", { method: "POST", body: form });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || "Dépôt impossible.");
            toast.success(kind === "signature" ? "Signature enregistrée." : "Cachet enregistré.");
            setVersion((v) => v + 1);
            onChanged();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Dépôt impossible.");
        } finally {
            setBusy(null);
        }
    };

    const item = (kind: "signature" | "stamp", title: string, present: boolean, hint: string) => (
        <div className="flex flex-col gap-2" style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>{title}</div>
            <div className="grid place-items-center rounded-lg bg-white" style={{ height: 110, border: "1px dashed var(--eduflow-border-strong, #cbd5e1)" }}>
                {present ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/bulletins/settings/assets/${kind}?v=${version}`} alt={title} style={{ maxHeight: 100, maxWidth: "100%", objectFit: "contain" }} />
                ) : (
                    <span style={{ fontSize: 13, color: "var(--eduflow-text-tertiary)" }}>Aucune image déposée</span>
                )}
            </div>
            <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>{hint}</div>
            <label className="inline-flex cursor-pointer items-center gap-2 self-start rounded-lg px-3 py-2" style={{ fontSize: 13, fontWeight: 600, border: "1px solid var(--eduflow-border-subtle)" }}>
                <Icon name="plus" size={14} />
                {busy === kind ? "Envoi en cours…" : present ? "Remplacer l'image" : "Déposer une image"}
                <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    disabled={busy !== null}
                    onChange={(e) => {
                        void upload(kind, e.target.files?.[0]);
                        e.target.value = "";
                    }}
                />
            </label>
        </div>
    );

    return (
        <Card padding={20}>
            <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Signature et cachet</h2>
            <p style={{ fontSize: 13, color: "var(--eduflow-text-secondary)", margin: "4px 0 16px" }}>
                À déposer une seule fois. Ils s&apos;impriment sur les bulletins signés après la validation du conseil de classe.
            </p>
            <div className="grid gap-6 md:grid-cols-2">
                {item("signature", "Signature du chef d'établissement", hasSignature, "Image PNG, JPEG ou WebP de 1 Mo au plus, de préférence sur fond blanc.")}
                {item("stamp", "Cachet de l'établissement", hasStamp, "Image PNG, JPEG ou WebP de 1 Mo au plus.")}
            </div>
        </Card>
    );
}

function DelegationsCard() {
    const { data, error, mutate } = useSWR<DelegationsResponse>("/api/bulletins/delegations", fetcher);
    const { data: periodsData } = useSWR<PeriodOption[] | { data?: PeriodOption[] }>("/api/periods", fetcher);
    const periods: PeriodOption[] = Array.isArray(periodsData) ? periodsData : periodsData?.data ?? [];
    const [delegateId, setDelegateId] = useState("");
    const [periodId, setPeriodId] = useState("");
    const [busy, setBusy] = useState(false);

    const grant = async () => {
        setBusy(true);
        try {
            const res = await fetch("/api/bulletins/delegations", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ delegateId, periodId }),
            });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || "Délégation impossible.");
            toast.success("Délégation accordée.");
            setDelegateId("");
            await mutate();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Délégation impossible.");
        } finally {
            setBusy(false);
        }
    };

    const revoke = async (id: string) => {
        const res = await fetch(`/api/bulletins/delegations/${id}`, { method: "DELETE" });
        if (res.ok) {
            toast.success("Délégation retirée.");
            await mutate();
        } else {
            const body = await res.json().catch(() => ({}));
            toast.error(body.error || "Retrait impossible.");
        }
    };

    return (
        <Card padding={20}>
            <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Délégation de signature</h2>
            <p style={{ fontSize: 13, color: "var(--eduflow-text-secondary)", margin: "4px 0 16px" }}>
                Le censeur ou le directeur des études ne signe les bulletins que si vous le lui accordez, pour une période précise. Vous pouvez la retirer à tout moment.
            </p>

            <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1" style={{ fontSize: 13, fontWeight: 600 }}>
                    Personne
                    <select value={delegateId} onChange={(e) => setDelegateId(e.target.value)} className="rounded-lg border p-2" style={{ fontSize: 14, minWidth: 220, borderColor: "var(--eduflow-border-subtle)" }}>
                        <option value="">Choisir…</option>
                        {(data?.candidates ?? []).map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name} · {ROLE_LABEL[c.role] ?? c.role}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1" style={{ fontSize: 13, fontWeight: 600 }}>
                    Période
                    <select value={periodId} onChange={(e) => setPeriodId(e.target.value)} className="rounded-lg border p-2" style={{ fontSize: 14, minWidth: 180, borderColor: "var(--eduflow-border-subtle)" }}>
                        <option value="">Choisir…</option>
                        {periods.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.name}
                            </option>
                        ))}
                    </select>
                </label>
                <Button variant="primary" icon="plus" loading={busy} disabled={!delegateId || !periodId || busy} onClick={grant}>
                    Accorder la délégation
                </Button>
            </div>

            {error ? <p role="alert" style={{ fontSize: 13, color: "var(--eduflow-danger-700)", marginTop: 12 }}>Impossible de charger les délégations.</p> : null}
            <ul className="mt-5 flex flex-col gap-2">
                {(data?.delegations ?? []).length === 0 ? (
                    <li style={{ fontSize: 13, color: "var(--eduflow-text-tertiary)" }}>Aucune délégation accordée.</li>
                ) : (
                    data!.delegations.map((d) => (
                        <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg p-3" style={{ border: "1px solid var(--eduflow-border-subtle)" }}>
                            <div>
                                <div style={{ fontSize: 14, fontWeight: 600 }}>
                                    {d.delegateName} · {d.periodName} ({d.academicYear})
                                </div>
                                <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                                    Accordée par {d.grantedByName} le {dateFr(d.grantedAt)}
                                    {d.revokedAt ? ` · retirée le ${dateFr(d.revokedAt)}` : ""}
                                </div>
                            </div>
                            {d.active ? (
                                <Button variant="danger" size="sm" onClick={() => revoke(d.id)}>
                                    Retirer
                                </Button>
                            ) : (
                                <Badge variant="neutral" size="sm">Retirée</Badge>
                            )}
                        </li>
                    ))
                )}
            </ul>
        </Card>
    );
}
