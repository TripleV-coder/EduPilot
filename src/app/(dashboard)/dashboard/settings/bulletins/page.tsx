"use client";

/**
 * Réglages « Bulletin » : le bulletin est le modèle de l'école. On le dépose (PDF, image ou scan,
 * vierge ou déjà rempli), l'application montre où elle place chaque information, on corrige en
 * glissant une case si besoin, puis « C'est bon ». Plus bas : signature, cachet et délégation.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";

import { fetcher } from "@/lib/fetcher";
import { PageGuard } from "@/components/guard/page-guard";
import { Badge, Button, Card, Icon } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageError, PageLoading } from "@/components/layout/page-states";

type Cycle = "PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE";
const CYCLE_LABEL: Record<Cycle, string> = { PRIMARY: "Primaire", SECONDARY_COLLEGE: "Premier cycle (collège)", SECONDARY_LYCEE: "Second cycle (lycée)" };
const SERIES = ["A1", "A2", "B", "C", "D", "E", "F1", "F2", "F3", "F4", "G1", "G2", "G3", "EA", "MIA", "HR"];

interface Box { x: number; y: number; w: number; h: number }
interface Column { id: string; kind: string; label: string; x0: number; x1: number; confidence: number; confirmed: boolean; note?: string }
interface Field { id: string; kind: string; label: string; box: Box; confidence: number; confirmed: boolean; note?: string }
interface Row { id: string; y0: number; y1: number; printedLabel: string | null; subjectId: string | null; subjectConfidence: number }
interface ReviewText { id: string; kind?: "text" | "image"; text: string; box: Box; suggested: "keep" | "erase"; choice: "keep" | "erase"; reason: string }
interface Layout { page: { width: number; height: number }; header: { y0: number; y1: number } | null; columns: Column[]; rows: Row[]; fields: Field[]; warnings: string[]; textReview?: { items: ReviewText[]; validated?: { at: string } } }
interface Scope { cycles: Cycle[]; classLevelIds: string[]; series: string[]; allowBothSecondary: boolean }
interface Control { id: string; label: string; state: "ok" | "warn" | "error"; detail: string }
interface TemplateView {
    id: string;
    name: string;
    status: "DRAFT" | "PROVEN" | "ARCHIVED";
    sourceKind: string;
    scope: Scope;
    controls: Control[];
    reasons: string[];
    provenBy: string | null;
    example: { ok: boolean; description: string; mismatches: string[]; checkedCount: number } | null;
}
interface TemplateDetail extends TemplateView {
    layout: Layout;
    subjects: { id: string; name: string }[];
    previewStudents: { id: string; name: string; className: string }[];
    periods: { id: string; name: string; current: boolean }[];
}
interface Level { id: string; code: string; name: string; cycle: Cycle }
interface CoverageLine { levelId: string; levelName: string; cycle: Cycle; series: string | null; classCount: number; templateId: string | null; templateName: string | null; templateStatus: "DRAFT" | "PROVEN" | null; precision: string | null; conflict: string | null }
interface ListResponse { templates: TemplateView[]; levels: Level[]; coverage: CoverageLine[] }

const COLUMN_NAMES: Record<string, string> = { subject: "Matière", coef: "Coefficient", mi: "Moyenne des interrogations", dev1: "Devoir 1", dev2: "Devoir 2", avg: "Moyenne de la matière", ignored: "Laissée vide" };
const FIELD_NAMES: Record<string, string> = {
    studentName: "Nom et prénoms", lastName: "Nom", firstName: "Prénoms", className: "Classe", period: "Période", year: "Année scolaire", matricule: "Matricule",
    generalAverage: "Moyenne générale", rank: "Rang", classSize: "Effectif", annualAverage: "Moyenne annuelle", signature: "Signature, cachet et QR",
};
const COLORS: Record<string, string> = {
    subject: "#64748b", coef: "#2563eb", mi: "#0891b2", dev1: "#7c3aed", dev2: "#c026d3", avg: "#16a34a", ignored: "#94a3b8",
    studentName: "#ea580c", lastName: "#ea580c", firstName: "#f97316", className: "#d97706", period: "#ca8a04", year: "#65a30d", matricule: "#0d9488",
    generalAverage: "#16a34a", rank: "#db2777", classSize: "#e11d48", annualAverage: "#059669", signature: "#4f46e5",
};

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
    const { data, error, isLoading, mutate } = useSWR<ListResponse>("/api/bulletins/templates", fetcher);
    const { data: settings, mutate: mutateSettings } = useSWR<{ hasSignatureImage: boolean; hasStampImage: boolean }>("/api/bulletins/settings", fetcher);
    const [openId, setOpenId] = useState<string | null>(null);

    if (error) return <PageError message="Impossible de charger les modèles de bulletin." onRetry={() => mutate()} />;
    if (isLoading || !data || !settings) return <PageLoading />;

    return (
        <PageShell>
            <PageHeader title="Bulletin" description="Votre bulletin habituel devient le bulletin de l'école : déposez-le, vérifiez l'aperçu, cliquez « C'est bon »." />

            <UploadCard levels={data.levels} onCreated={(id) => { void mutate(); setOpenId(id); }} />

            <CoverageCard lines={data.coverage} onOpen={setOpenId} />

            <Card padding={20}>
                <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Modèles déposés</h2>
                {data.templates.length === 0 ? (
                    <p style={{ fontSize: 13, color: "var(--eduflow-text-secondary)", margin: "8px 0 0" }}>
                        Aucun modèle pour l&apos;instant : vos bulletins sont produits sur un bulletin standard simple, avec le même contenu.
                    </p>
                ) : (
                    <ul className="mt-3 flex flex-col gap-2">
                        {data.templates.map((t) => (
                            <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg p-3" style={{ border: "1px solid var(--eduflow-border-subtle)" }}>
                                <div>
                                    <div style={{ fontSize: 14, fontWeight: 600 }}>{t.name}</div>
                                    <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>{scopeText(t.scope, data.levels)}</div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <StatusBadge status={t.status} />
                                    <Button variant="secondary" size="sm" onClick={() => setOpenId(openId === t.id ? null : t.id)}>
                                        {openId === t.id ? "Fermer" : "Ouvrir"}
                                    </Button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>

            {openId ? <TemplateEditor key={openId} id={openId} levels={data.levels} onChanged={() => mutate()} onClose={() => setOpenId(null)} /> : null}

            <AssetsCard hasSignature={settings.hasSignatureImage} hasStamp={settings.hasStampImage} onChanged={() => mutateSettings()} />
            <DelegationsCard />
        </PageShell>
    );
}

function StatusBadge({ status }: { status: "DRAFT" | "PROVEN" | "ARCHIVED" }) {
    if (status === "PROVEN") return <Badge variant="success" size="sm">Prouvé</Badge>;
    if (status === "ARCHIVED") return <Badge variant="neutral" size="sm">Archivé</Badge>;
    return <Badge variant="warning" size="sm">Brouillon</Badge>;
}

function scopeText(scope: Scope, levels: Level[]): string {
    if (scope.series.length > 0) return `Série${scope.series.length > 1 ? "s" : ""} ${scope.series.join(", ")} du lycée${scope.classLevelIds.length ? ` (${scope.classLevelIds.map((id) => levels.find((l) => l.id === id)?.name ?? id).join(", ")})` : ""}`;
    if (scope.classLevelIds.length > 0) return `Niveaux : ${scope.classLevelIds.map((id) => levels.find((l) => l.id === id)?.name ?? id).join(", ")}`;
    if (scope.cycles.length > 0) return scope.cycles.map((c) => CYCLE_LABEL[c]).join(" + ");
    return "Classes couvertes : à choisir";
}

// ─────────────────────────── Dépôt ───────────────────────────

function ScopePicker({ levels, value, onChange }: { levels: Level[]; value: Scope; onChange: (s: Scope) => void }) {
    const mode = value.series.length > 0 ? "series" : value.classLevelIds.length > 0 ? "levels" : "cycle";
    const setMode = (m: string) => onChange(m === "cycle" ? { ...value, series: [], classLevelIds: [], cycles: value.cycles.length ? value.cycles : ["SECONDARY_COLLEGE"] } : m === "levels" ? { ...value, series: [], cycles: [], classLevelIds: [] } : { ...value, cycles: [], classLevelIds: [], series: ["C"] });
    const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
    const chip = (active: boolean): React.CSSProperties => ({ fontSize: 13, fontWeight: 600, padding: "6px 12px", borderRadius: 999, border: "1px solid var(--eduflow-border-subtle)", background: active ? "var(--brand-50)" : "transparent", color: active ? "var(--brand-700)" : "inherit", cursor: "pointer" });
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Portée du modèle">
                {[["cycle", "Tout un cycle"], ["levels", "Certains niveaux"], ["series", "Séries du lycée"]].map(([m, label]) => (
                    <button key={m} type="button" role="radio" aria-checked={mode === m} style={chip(mode === m)} onClick={() => setMode(m)}>{label}</button>
                ))}
            </div>
            {mode === "cycle" ? (
                <div className="flex flex-wrap gap-2">
                    {(Object.keys(CYCLE_LABEL) as Cycle[]).map((c) => (
                        <button key={c} type="button" style={chip(value.cycles.includes(c))} onClick={() => onChange({ ...value, cycles: toggle(value.cycles, c) })}>{CYCLE_LABEL[c]}</button>
                    ))}
                    {value.cycles.includes("SECONDARY_COLLEGE") && value.cycles.includes("SECONDARY_LYCEE") ? (
                        <label style={{ fontSize: 13 }}><input type="checkbox" checked={value.allowBothSecondary} onChange={(e) => onChange({ ...value, allowBothSecondary: e.target.checked })} /> Oui, un même modèle pour le collège et le lycée</label>
                    ) : null}
                </div>
            ) : null}
            {mode === "levels" ? (
                <div className="flex flex-wrap gap-2">
                    {levels.map((l) => (
                        <button key={l.id} type="button" style={chip(value.classLevelIds.includes(l.id))} onClick={() => onChange({ ...value, classLevelIds: toggle(value.classLevelIds, l.id) })}>{l.name}</button>
                    ))}
                </div>
            ) : null}
            {mode === "series" ? (
                <div className="flex flex-wrap gap-2">
                    {SERIES.map((s) => (
                        <button key={s} type="button" style={chip(value.series.includes(s))} onClick={() => onChange({ ...value, series: toggle(value.series, s) })}>Série {s}</button>
                    ))}
                </div>
            ) : null}
            <p style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)", margin: 0 }}>
                Primaire, collège et lycée ont chacun leur bulletin. Le choix le plus précis l&apos;emporte : série, puis niveau, puis cycle.
            </p>
        </div>
    );
}

function UploadCard({ levels, onCreated }: { levels: Level[]; onCreated: (id: string) => void }) {
    const [file, setFile] = useState<File | null>(null);
    const [name, setName] = useState("");
    const [scope, setScope] = useState<Scope>({ cycles: ["SECONDARY_COLLEGE"], classLevelIds: [], series: [], allowBothSecondary: false });
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    const submit = async () => {
        if (!file) return;
        setBusy(true);
        setProblem(null);
        try {
            const form = new FormData();
            form.set("file", file);
            form.set("name", name || file.name.replace(/\.[^.]+$/, ""));
            form.set("scope", JSON.stringify(scope));
            const res = await fetch("/api/bulletins/templates", { method: "POST", body: form });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || "Dépôt impossible.");
            toast.success(body.status === "PROVEN" ? "Modèle déposé et prouvé par votre bulletin d'exemple." : "Modèle déposé : vérifiez l'aperçu.");
            setFile(null);
            setName("");
            onCreated(body.id);
        } catch (err) {
            setProblem(err instanceof Error ? err.message : "Dépôt impossible.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card padding={20}>
            <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Déposer votre bulletin</h2>
            <p style={{ fontSize: 13, color: "var(--eduflow-text-secondary)", margin: "4px 0 14px" }}>
                Un PDF (Word, Excel…), une photo ou un scan, vierge ou déjà rempli. Un bulletin déjà rempli sert aussi de preuve : l&apos;application vérifie chaque note.
            </p>
            <div className="flex flex-col gap-4">
                <label className="flex flex-col gap-1" style={{ fontSize: 13, fontWeight: 600 }}>
                    Fichier du bulletin
                    <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={{ fontSize: 13 }} />
                </label>
                <label className="flex flex-col gap-1" style={{ fontSize: 13, fontWeight: 600 }}>
                    Nom du modèle
                    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex. Bulletin du collège" className="rounded-lg border p-2" style={{ fontSize: 14, maxWidth: 360, borderColor: "var(--eduflow-border-subtle)" }} />
                </label>
                <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Classes couvertes</div>
                    <ScopePicker levels={levels} value={scope} onChange={setScope} />
                </div>
                {problem ? <p role="alert" style={{ fontSize: 13, color: "var(--eduflow-danger-700)", margin: 0 }}>{problem}</p> : null}
                <div>
                    <Button icon="plus" loading={busy} disabled={!file || busy} onClick={submit}>Déposer et lire le bulletin</Button>
                </div>
            </div>
        </Card>
    );
}

function CoverageCard({ lines, onOpen }: { lines: CoverageLine[]; onOpen: (id: string) => void }) {
    return (
        <Card padding={20}>
            <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Classes couvertes</h2>
            <p style={{ fontSize: 13, color: "var(--eduflow-text-secondary)", margin: "4px 0 12px" }}>Pour chaque niveau : le modèle utilisé, ou le bulletin standard.</p>
            {lines.length === 0 ? <p style={{ fontSize: 13, color: "var(--eduflow-text-tertiary)", margin: 0 }}>Aucun niveau de classe n&apos;est encore créé.</p> : null}
            <ul className="flex flex-col gap-1">
                {lines.map((l) => (
                    <li key={`${l.levelId}-${l.series ?? ""}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2" style={{ border: "1px solid var(--eduflow-border-subtle)", fontSize: 13 }}>
                        <span>
                            <strong>{l.levelName}{l.series ? ` · série ${l.series}` : ""}</strong>{" "}
                            <span style={{ color: "var(--eduflow-text-tertiary)" }}>({CYCLE_LABEL[l.cycle]}, {l.classCount} classe{l.classCount > 1 ? "s" : ""})</span>
                        </span>
                        {l.conflict ? (
                            <span role="alert" style={{ color: "var(--eduflow-danger-700)" }}>{l.conflict}</span>
                        ) : l.templateId ? (
                            <button type="button" onClick={() => onOpen(l.templateId as string)} style={{ fontWeight: 600, color: "var(--brand-700)", cursor: "pointer", background: "none", border: 0 }}>
                                {l.templateName} · {l.templateStatus === "PROVEN" ? "prouvé" : "brouillon (bulletins refusés)"}
                            </button>
                        ) : (
                            <span style={{ color: "var(--eduflow-text-secondary)" }}>Pas encore de modèle → bulletin standard simple</span>
                        )}
                    </li>
                ))}
            </ul>
        </Card>
    );
}

// ─────────────────────────── Éditeur ───────────────────────────

type Drag = { id: string; mode: "move" | "resize"; startX: number; startY: number; box: Box } | null;

/** Vignette d'une image du modèle : la zone découpée dans l'aperçu de la page (rien n'est recalculé). */
function ImageThumb({ pageUrl, page, box }: { pageUrl: string; page: { width: number; height: number }; box: Box }) {
    const size = 72;
    const scale = Math.min(size / Math.max(box.w, 1), size / Math.max(box.h, 1));
    return (
        <div aria-hidden style={{ width: size, height: size, flex: "none", overflow: "hidden", position: "relative", border: "1px solid var(--eduflow-border-subtle)", borderRadius: 6, background: "#fff" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pageUrl} alt="" draggable={false} style={{ position: "absolute", width: page.width * scale, height: page.height * scale, maxWidth: "none", left: (size - box.w * scale) / 2 - box.x * scale, top: (size - box.h * scale) / 2 - box.y * scale }} />
        </div>
    );
}

/** Étape « Textes et images du modèle » : pour chaque texte hors des cases et chaque image, garder ou effacer. Obligatoire avant toute preuve. */
function TextsStep({ items, validated, busy, pageUrl, page, onValidate }: { items: ReviewText[]; validated: boolean; busy: boolean; pageUrl: string; page: { width: number; height: number }; onValidate: (choices: Array<{ id: string; choice: "keep" | "erase" }>) => void }) {
    const [choices, setChoices] = useState<Record<string, "keep" | "erase">>(() => Object.fromEntries(items.map((i) => [i.id, i.choice])));
    useEffect(() => setChoices(Object.fromEntries(items.map((i) => [i.id, i.choice]))), [items]);
    return (
        <div>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Textes et images du modèle {validated ? "· validés" : "· à valider"}</div>
            <p style={{ fontSize: 12, color: "var(--eduflow-text-secondary)", margin: "0 0 8px" }}>
                Rien n&apos;est gardé sans votre accord. Voici les textes en dehors des cases de notes et toutes les images de votre bulletin (logo, photo, tampon, signature). Ce qui est effacé disparaît de tous les bulletins ; ce qui est gardé s&apos;imprime sur tous les bulletins. Ce qui ressemble à une information d&apos;élève (chiffre, date, nom, photo d&apos;identité…) est pré-coché « effacer ».
            </p>
            <ul className="flex flex-col gap-2">
                {items.map((item) => (
                    <li key={item.id} className="flex gap-3 rounded-lg p-2" style={{ border: "1px solid var(--eduflow-border-subtle)", fontSize: 13 }}>
                        {item.kind === "image" ? <ImageThumb pageUrl={pageUrl} page={page} box={item.box} /> : null}
                        <div className="min-w-0 flex-1">
                            <div style={{ fontWeight: 600 }}>{item.kind === "image" ? item.text : `« ${item.text} »`}</div>
                            <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)", margin: "2px 0 4px" }}>{item.reason}</div>
                            <div className="flex gap-4" role="radiogroup" aria-label={item.kind === "image" ? `Que faire de l'image : ${item.text}` : `Que faire du texte ${item.text}`}>
                                {(["keep", "erase"] as const).map((choice) => (
                                    <label key={choice} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                                        <input type="radio" name={`element-${item.id}`} checked={choices[item.id] === choice} onChange={() => setChoices((c) => ({ ...c, [item.id]: choice }))} />
                                        {choice === "keep" ? "Garder" : "Effacer"}
                                    </label>
                                ))}
                            </div>
                        </div>
                    </li>
                ))}
            </ul>
            <div className="mt-2">
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => onValidate(items.map((i) => ({ id: i.id, choice: choices[i.id] ?? i.choice })))}>
                    {validated ? "Valider de nouveau ces choix" : "Valider ces choix"}
                </Button>
            </div>
        </div>
    );
}

function TemplateEditor({ id, levels, onChanged, onClose }: { id: string; levels: Level[]; onChanged: () => void; onClose: () => void }) {
    const { data, error, mutate } = useSWR<TemplateDetail>(`/api/bulletins/templates/${id}`, fetcher);
    const [fields, setFields] = useState<Field[] | null>(null);
    const [drag, setDrag] = useState<Drag>(null);
    const [scope, setScope] = useState<Scope | null>(null);
    const [busy, setBusy] = useState(false);
    const [studentId, setStudentId] = useState("");
    const [periodId, setPeriodId] = useState("");
    const [preview, setPreview] = useState<{ url: string | null; problems: string[]; loading: boolean }>({ url: null, problems: [], loading: false });
    const stage = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (data) {
            setFields(data.layout.fields);
            setScope(data.scope);
            if (!studentId && data.previewStudents[0]) setStudentId(data.previewStudents[0].id);
            if (!periodId && data.periods.length) setPeriodId((data.periods.find((p) => p.current) ?? data.periods[0]).id);
        }
         
    }, [data]);

    const patch = useCallback(async (body: unknown, okMessage?: string) => {
        setBusy(true);
        try {
            const res = await fetch(`/api/bulletins/templates/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || "Enregistrement impossible.");
            await mutate();
            onChanged();
            if (okMessage) toast.success(okMessage);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Enregistrement impossible.");
            await mutate();
        } finally {
            setBusy(false);
        }
    }, [id, mutate, onChanged]);

    const loadPreview = useCallback(async () => {
        if (!studentId || !periodId) return;
        setPreview((p) => ({ ...p, loading: true, problems: [] }));
        try {
            const res = await fetch(`/api/bulletins/templates/${id}/preview?studentId=${studentId}&periodId=${periodId}`);
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                setPreview({ url: null, loading: false, problems: Array.isArray(body.refusals) && body.refusals.length ? body.refusals : [body.error || "Aperçu impossible."] });
                return;
            }
            const blob = await res.blob();
            setPreview((p) => {
                if (p.url) URL.revokeObjectURL(p.url);
                return { url: URL.createObjectURL(blob), loading: false, problems: [] };
            });
        } catch {
            setPreview({ url: null, loading: false, problems: ["Aperçu impossible."] });
        }
    }, [id, studentId, periodId]);

    useEffect(() => {
        if (data && studentId && periodId) void loadPreview();
        // L'aperçu se rafraîchit quand la mise en page change
         
    }, [studentId, periodId, data?.layout.fields, data?.layout.columns, data?.status]);

    if (error) return <PageError message="Impossible de charger ce modèle." onRetry={() => mutate()} />;
    if (!data || !fields || !scope) return <PageLoading />;

    const { layout } = data;
    const pct = (value: number, total: number) => `${(value / total) * 100}%`;
    const tableBottom = layout.rows.length ? layout.rows[layout.rows.length - 1].y1 : 0;
    const tableTop = layout.header?.y0 ?? 0;

    const onPointerDown = (e: React.PointerEvent, field: Field, mode: "move" | "resize") => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDrag({ id: field.id, mode, startX: e.clientX, startY: e.clientY, box: field.box });
    };
    const onPointerMove = (e: React.PointerEvent) => {
        if (!drag || !stage.current) return;
        const rect = stage.current.getBoundingClientRect();
        const dx = ((e.clientX - drag.startX) / rect.width) * layout.page.width;
        const dy = ((e.clientY - drag.startY) / rect.height) * layout.page.height;
        setFields((list) =>
            (list ?? []).map((f) => {
                if (f.id !== drag.id) return f;
                const box = drag.mode === "move" ? { ...drag.box, x: drag.box.x + dx, y: drag.box.y + dy } : { ...drag.box, w: Math.max(20, drag.box.w + dx), h: Math.max(8, drag.box.h + dy) };
                box.x = Math.min(Math.max(0, box.x), layout.page.width - box.w);
                box.y = Math.min(Math.max(0, box.y), layout.page.height - box.h);
                return { ...f, box };
            }),
        );
    };
    const onPointerUp = () => {
        if (!drag) return;
        setDrag(null);
        void patch({ fields: (fields ?? []).map((f) => ({ id: f.id, kind: f.kind, box: f.box })) }, "Case déplacée : le modèle est à confirmer de nouveau.");
    };

    const missingKinds = Object.keys(FIELD_NAMES).filter((k) => !fields.some((f) => f.kind === k) && !(k === "studentName" && fields.some((f) => f.kind === "lastName")));
    const addField = (kind: string) => {
        const next = [...fields, { id: `m${Date.now()}`, kind, label: "(placée à la main)", box: { x: 60, y: 120 + fields.length * 4, w: 140, h: 14 }, confidence: 1, confirmed: false }];
        setFields(next);
        void patch({ fields: next.map((f) => ({ id: f.id, kind: f.kind, box: f.box })) }, "Case ajoutée : faites-la glisser à sa place.");
    };

    const confirm = async () => {
        setBusy(true);
        try {
            const res = await fetch(`/api/bulletins/templates/${id}/confirm`, { method: "POST" });
            const body = await res.json();
            if (!res.ok) throw new Error([body.error, ...(body.details ?? [])].filter(Boolean).join(" "));
            toast.success("C'est noté : le modèle est prouvé, les bulletins peuvent être produits.");
            await mutate();
            onChanged();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Confirmation impossible.");
        } finally {
            setBusy(false);
        }
    };

    const archive = async () => {
        if (!window.confirm("Archiver ce modèle ? Il ne sera plus utilisé (rien n'est effacé).")) return;
        const res = await fetch(`/api/bulletins/templates/${id}`, { method: "DELETE" });
        if (res.ok) {
            toast.success("Modèle archivé.");
            onChanged();
            onClose();
        } else toast.error("Archivage impossible.");
    };

    return (
        <Card padding={20}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{data.name}</h2>
                    <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)", marginTop: 2 }}>{scopeText(data.scope, levels)}</div>
                </div>
                <div className="flex items-center gap-2">
                    <StatusBadge status={data.status} />
                    <Button variant="secondary" size="sm" onClick={onClose}>Fermer</Button>
                </div>
            </div>

            {data.example ? (
                <div role="status" className="mt-3 rounded-lg px-3 py-2" style={{ fontSize: 13, background: data.example.ok ? "var(--eduflow-success-50)" : "var(--eduflow-warning-50)" }}>
                    {data.example.ok ? `Votre bulletin d'exemple (${data.example.description}) concorde avec le calcul de l'application : ${data.example.checkedCount} valeurs vérifiées.` : "Votre bulletin d'exemple ne concorde pas avec le calcul de l'application :"}
                    {!data.example.ok ? <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{data.example.mismatches.map((m, i) => <li key={i}>{m}</li>)}</ul> : null}
                </div>
            ) : null}
            {data.status === "DRAFT" && data.reasons.length > 0 ? (
                <ul className="mt-3" style={{ fontSize: 13, color: "var(--eduflow-warning-700)", paddingLeft: 18 }}>
                    {data.reasons.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
            ) : null}

            <div className="mt-4 grid gap-5 lg:grid-cols-2">
                <div>
                    <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Où l&apos;application place chaque information</div>
                    <div ref={stage} onPointerMove={onPointerMove} onPointerUp={onPointerUp} style={{ position: "relative", width: "100%", aspectRatio: `${layout.page.width} / ${layout.page.height}`, touchAction: "none", border: "1px solid var(--eduflow-border-subtle)", background: "#fff" }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/bulletins/templates/${id}/page`} alt="Page du modèle déposé" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} draggable={false} />
                        {layout.columns.map((c) => (
                            <div key={c.id} title={`${COLUMN_NAMES[c.kind]} (colonne « ${c.label} »)`} style={{ position: "absolute", left: pct(c.x0, layout.page.width), width: pct(c.x1 - c.x0, layout.page.width), top: pct(tableTop, layout.page.height), height: pct(tableBottom - tableTop, layout.page.height), background: `${COLORS[c.kind]}22`, borderLeft: `2px solid ${COLORS[c.kind]}`, borderRight: `2px solid ${COLORS[c.kind]}`, pointerEvents: "none" }} />
                        ))}
                        {(layout.textReview?.items ?? []).map((t) => (
                            <div key={t.id} title={`${t.text} : ${t.choice === "erase" ? "sera effacé" : "sera gardé"}`} style={{ position: "absolute", left: pct(t.box.x, layout.page.width), top: pct(t.box.y, layout.page.height), width: pct(t.box.w, layout.page.width), height: pct(t.box.h, layout.page.height), background: t.choice === "erase" ? "rgba(220,38,38,0.25)" : "rgba(100,116,139,0.18)", border: `1px dashed ${t.choice === "erase" ? "#dc2626" : "#64748b"}`, pointerEvents: "none" }} />
                        ))}
                        {fields.map((f) => (
                            <div key={f.id} role="button" tabIndex={0} aria-label={`${FIELD_NAMES[f.kind]} : glisser pour déplacer`} onPointerDown={(e) => onPointerDown(e, f, "move")} style={{ position: "absolute", left: pct(f.box.x, layout.page.width), top: pct(f.box.y, layout.page.height), width: pct(f.box.w, layout.page.width), height: pct(f.box.h, layout.page.height), background: `${COLORS[f.kind]}33`, border: `2px solid ${COLORS[f.kind]}`, cursor: "grab", boxSizing: "border-box" }}>
                                <span style={{ position: "absolute", bottom: "100%", left: 0, fontSize: 12, fontWeight: 700, color: "#fff", background: COLORS[f.kind], padding: "0 4px", whiteSpace: "nowrap", pointerEvents: "none" }}>{FIELD_NAMES[f.kind]}</span>
                                <span onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, f, "resize"); }} style={{ position: "absolute", right: -2, bottom: -2, width: 10, height: 10, background: COLORS[f.kind], cursor: "nwse-resize" }} />
                            </div>
                        ))}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2" style={{ fontSize: 12 }}>
                        {Object.entries(COLUMN_NAMES).filter(([k]) => layout.columns.some((c) => c.kind === k)).map(([k, v]) => (
                            <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><i style={{ width: 10, height: 10, background: COLORS[k], display: "inline-block" }} />{v}</span>
                        ))}
                    </div>
                    {missingKinds.length > 0 ? (
                        <label className="mt-3 flex flex-wrap items-center gap-2" style={{ fontSize: 13 }}>
                            Case introuvable ?
                            <select defaultValue="" onChange={(e) => { if (e.target.value) addField(e.target.value); e.target.value = ""; }} className="rounded-lg border p-2" style={{ fontSize: 13, borderColor: "var(--eduflow-border-subtle)" }}>
                                <option value="">Ajouter une case…</option>
                                {missingKinds.map((k) => <option key={k} value={k}>{FIELD_NAMES[k]}</option>)}
                            </select>
                        </label>
                    ) : null}
                </div>

                <div className="flex flex-col gap-4">
                    <div>
                        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Contrôles</div>
                        <ul className="flex flex-col gap-1">
                            {data.controls.map((c) => (
                                <li key={c.id} style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "flex-start" }}>
                                    <span aria-hidden style={{ color: c.state === "ok" ? "var(--eduflow-success-700)" : c.state === "warn" ? "var(--eduflow-warning-700)" : "var(--eduflow-danger-700)", fontWeight: 800 }}>{c.state === "ok" ? "●" : c.state === "warn" ? "▲" : "✖"}</span>
                                    <span><strong>{c.label}</strong> : {c.detail}<span className="sr-only"> ({c.state === "ok" ? "bon" : c.state === "warn" ? "à vérifier" : "problème"})</span></span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    <div>
                        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Colonnes du tableau</div>
                        <ul className="flex flex-col gap-1">
                            {layout.columns.map((c) => (
                                <li key={c.id} className="flex flex-wrap items-center gap-2" style={{ fontSize: 13 }}>
                                    <span style={{ minWidth: 120 }}>« {c.label} »</span>
                                    <select aria-label={`Rôle de la colonne ${c.label}`} value={c.kind} disabled={busy} onChange={(e) => void patch({ columns: layout.columns.map((x) => ({ id: x.id, kind: x.id === c.id ? e.target.value : x.kind, x0: x.x0, x1: x.x1 })) })} className="rounded-lg border p-1" style={{ fontSize: 13, borderColor: "var(--eduflow-border-subtle)" }}>
                                        {Object.entries(COLUMN_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    </select>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {layout.rows.some((r) => r.printedLabel !== null) ? (
                        <div>
                            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Matières imprimées sur le modèle</div>
                            <ul className="flex flex-col gap-1">
                                {layout.rows.filter((r) => r.printedLabel !== null).map((r) => (
                                    <li key={r.id} className="flex flex-wrap items-center gap-2" style={{ fontSize: 13 }}>
                                        <span style={{ minWidth: 120 }}>« {r.printedLabel} »</span>
                                        <select aria-label={`Matière de la ligne ${r.printedLabel}`} value={r.subjectId ?? ""} disabled={busy} onChange={(e) => void patch({ rows: layout.rows.map((x) => ({ id: x.id, subjectId: x.id === r.id ? e.target.value || null : x.subjectId })) })} className="rounded-lg border p-1" style={{ fontSize: 13, borderColor: r.subjectId ? "var(--eduflow-border-subtle)" : "var(--eduflow-warning-500)" }}>
                                            <option value="">(ligne laissée vide)</option>
                                            {data.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                                        </select>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : null}

                    {layout.textReview && layout.textReview.items.length > 0 ? (
                        <TextsStep
                            items={layout.textReview.items}
                            validated={Boolean(layout.textReview.validated)}
                            busy={busy}
                            pageUrl={`/api/bulletins/templates/${id}/page`}
                            page={layout.page}
                            onValidate={(choices) => patch({ texts: choices, validateTexts: true }, "Textes et images validés : le modèle peut maintenant être prouvé.")}
                        />
                    ) : null}

                    <div>
                        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Classes couvertes</div>
                        <ScopePicker levels={levels} value={scope} onChange={setScope} />
                        <div className="mt-2"><Button variant="secondary" size="sm" disabled={busy} onClick={() => void patch({ scope }, "Classes couvertes enregistrées.")}>Enregistrer les classes couvertes</Button></div>
                    </div>
                </div>
            </div>

            <div className="mt-5">
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Aperçu avec un vrai élève de l&apos;école</div>
                <div className="flex flex-wrap items-end gap-3">
                    <label className="flex flex-col gap-1" style={{ fontSize: 13, fontWeight: 600 }}>
                        Élève
                        <select value={studentId} onChange={(e) => setStudentId(e.target.value)} className="rounded-lg border p-2" style={{ fontSize: 13, minWidth: 220, borderColor: "var(--eduflow-border-subtle)" }}>
                            {data.previewStudents.length === 0 ? <option value="">Aucun élève dans les classes couvertes</option> : null}
                            {data.previewStudents.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.className}</option>)}
                        </select>
                    </label>
                    <label className="flex flex-col gap-1" style={{ fontSize: 13, fontWeight: 600 }}>
                        Période
                        <select value={periodId} onChange={(e) => setPeriodId(e.target.value)} className="rounded-lg border p-2" style={{ fontSize: 13, minWidth: 200, borderColor: "var(--eduflow-border-subtle)" }}>
                            {data.periods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </label>
                </div>
                <div className="mt-3">
                    {preview.loading ? <PageLoading label="Préparation de l'aperçu…" /> : null}
                    {preview.problems.length > 0 ? (
                        <div role="alert" className="rounded-lg px-3 py-2" style={{ fontSize: 13, background: "var(--eduflow-danger-50)", color: "var(--eduflow-danger-800)" }}>
                            Aperçu impossible pour cet élève :
                            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{preview.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
                        </div>
                    ) : null}
                    {preview.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={preview.url} alt="Aperçu du bulletin rempli" style={{ width: "100%", maxWidth: 640, border: "1px solid var(--eduflow-border-subtle)" }} />
                    ) : null}
                </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button icon="check" loading={busy} disabled={busy || data.controls.some((c) => c.state === "error")} onClick={confirm}>
                    C&apos;est bon
                </Button>
                <Button variant="danger" size="sm" onClick={archive}>Archiver ce modèle</Button>
                {data.controls.some((c) => c.state === "error") ? <span style={{ fontSize: 13, color: "var(--eduflow-danger-700)" }}>Corrigez d&apos;abord les points marqués ✖.</span> : null}
            </div>
        </Card>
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
