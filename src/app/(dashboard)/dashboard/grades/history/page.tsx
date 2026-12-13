"use client";

/**
 * Historique des modifications de notes (guide 6.3) : pour une classe, chaque saisie, modification,
 * suppression ou correction approuvée, avec l'ancienne et la nouvelle valeur, l'auteur, la date et la raison.
 * Les données viennent du journal déjà tenu à chaque écriture de note (`/api/grades/history`).
 */
import { useState } from "react";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { PageGuard } from "@/components/guard/page-guard";
import { Badge, Button, Card } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageError } from "@/components/layout/page-states";
import { formatDecimal } from "@/lib/utils/formatters";

type GradeView = { value: number | null; isAbsent: boolean; isExcused: boolean; excuseReason: string | null } | null;
interface HistoryRow {
    id: string;
    at: string;
    kind: "CREATED" | "UPDATED" | "DELETED" | "CORRECTION";
    author: string | null;
    student: { id: string; name: string };
    evaluation: { id: string; label: string; date: string; subject: string } | null;
    before: GradeView;
    after: GradeView;
    reason: string | null;
}
interface ClassItem { id: string; name: string }

const KIND_LABEL: Record<HistoryRow["kind"], string> = {
    CREATED: "Saisie",
    UPDATED: "Modification",
    DELETED: "Suppression",
    CORRECTION: "Correction approuvée",
};

function gradeText(g: GradeView): string {
    if (!g) return "—";
    if (g.isAbsent) return g.isExcused ? `Absent (justifié${g.excuseReason ? ` : ${g.excuseReason}` : ""})` : "Absent";
    return g.value === null ? "—" : formatDecimal(g.value);
}

export default function GradeHistoryPage() {
    return (
        <PageGuard roles={["NETWORK_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER"]}>
            <GradeHistoryContent />
        </PageGuard>
    );
}

function GradeHistoryContent() {
    const { data: classesData, error: classesError } = useSWR<ClassItem[] | { data?: ClassItem[]; classes?: ClassItem[] }>("/api/classes?limit=200", fetcher);
    const classes = Array.isArray(classesData) ? classesData : classesData?.data ?? classesData?.classes ?? [];
    const [classId, setClassId] = useState("");
    const [pages, setPages] = useState<string[]>([""]);

    return (
        <PageShell className="max-w-5xl pb-12">
            <PageHeader
                title="Historique des notes"
                description="Toutes les saisies, modifications, suppressions et corrections de notes d'une classe : ancienne et nouvelle valeur, auteur, date et raison."
                breadcrumbs={[{ label: "Notes", href: "/dashboard/grades" }, { label: "Historique" }]}
            />
            <Card padding={20}>
                <label style={{ display: "grid", gap: 6, maxWidth: 360, fontSize: 13 }}>
                    <span style={{ fontWeight: 600 }}>Classe</span>
                    <select
                        aria-label="Classe"
                        value={classId}
                        onChange={(e) => {
                            setClassId(e.target.value);
                            setPages([""]);
                        }}
                        className="rounded-lg border p-2"
                        style={{ fontSize: 13, borderColor: "var(--eduflow-border-subtle)" }}
                    >
                        <option value="">Choisir une classe…</option>
                        {classes.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                </label>
                {classesError ? <PageError error={classesError} message="Impossible de charger les classes." /> : null}
            </Card>

            {classId ? (
                <Card padding={0}>
                    {pages.map((before, index) => (
                        <HistoryPage
                            key={`${classId}-${before}`}
                            classId={classId}
                            before={before}
                            isLast={index === pages.length - 1}
                            onMore={(next) => setPages((p) => [...p, next])}
                        />
                    ))}
                </Card>
            ) : null}
        </PageShell>
    );
}

function HistoryPage({ classId, before, isLast, onMore }: { classId: string; before: string; isLast: boolean; onMore: (next: string) => void }) {
    const key = `/api/grades/history?classId=${encodeURIComponent(classId)}${before ? `&before=${encodeURIComponent(before)}` : ""}`;
    const { data, error, isLoading, mutate } = useSWR<{ data: HistoryRow[]; nextBefore: string | null }>(key, fetcher);

    if (error) return <div className="px-5 py-4"><PageError error={error} message="Impossible de charger l'historique." onRetry={() => void mutate()} /></div>;
    if (isLoading || !data) return <p className="px-5 py-4" style={{ margin: 0, fontSize: 13 }}>Chargement…</p>;
    if (data.data.length === 0 && !before) {
        return <p className="px-5 py-4" style={{ margin: 0, fontSize: 13, color: "var(--eduflow-text-secondary)" }}>Aucune modification de note enregistrée pour cette classe.</p>;
    }
    return (
        <>
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {data.data.map((row) => (
                    <li key={row.id} className="grid gap-1 border-b px-5 py-3" style={{ borderColor: "var(--eduflow-border-subtle)", fontSize: 13 }}>
                        <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={row.kind === "DELETED" ? "danger" : row.kind === "CORRECTION" ? "warning" : "neutral"}>{KIND_LABEL[row.kind]}</Badge>
                            <strong>{row.student.name}</strong>
                            <span style={{ color: "var(--eduflow-text-secondary)" }}>
                                {row.evaluation ? `${row.evaluation.subject} · ${row.evaluation.label}` : "Évaluation"}
                            </span>
                        </div>
                        <div>
                            {gradeText(row.before)} → <strong>{gradeText(row.after)}</strong>
                            {row.reason ? <span style={{ color: "var(--eduflow-text-secondary)" }}> · Raison : {row.reason}</span> : null}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                            {new Date(row.at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}
                            {row.author ? ` · par ${row.author}` : ""}
                        </div>
                    </li>
                ))}
            </ul>
            {isLast && data.nextBefore ? (
                <div className="px-5 py-4">
                    <Button variant="secondary" size="sm" onClick={() => onMore(data.nextBefore!)}>Voir les modifications plus anciennes</Button>
                </div>
            ) : null}
        </>
    );
}
