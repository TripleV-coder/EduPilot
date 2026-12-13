"use client";

import { useState, useEffect } from "react";
import Link from "next/link";

import { PageGuard } from "@/components/guard/page-guard";
import { Permission } from "@/lib/rbac/permissions";

import { Badge, Button, Card, Icon } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageLoading } from "@/components/layout/page-states";
import { useSchoolThresholds } from "@/hooks/use-school-thresholds";
import type { SchoolThresholds } from "@/lib/schools/school-thresholds";
import { toast } from "sonner";

/** Ce que le bulletin imprime (DECISIONS §9quinquies) : rien d'autre n'est affiché ici. */
type BulletinSubject = {
    subjectId: string;
    subjectName: string;
    coefficient: number;
    /** Moyenne des interrogations, devoirs 1 et 2 : secondaire seulement. */
    interroAverage?: number | null;
    devoir1?: number | null;
    devoir2?: number | null;
    /** null = « NC » (non classé dans la matière) */
    average: number | null;
};

type BulletinData = {
    school: { name: string } | null;
    student: { id: string; matricule: string; firstName: string; lastName: string };
    class: { id: string; name: string; level: string; cycle: "PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE" };
    academicYear: string;
    period: string;
    subjects: BulletinSubject[];
    generalAverage: number | null;
    rank: number | string | null;
    classSize: number | null;
    annual: { average: number | null; isProvisional: boolean } | null;
    referenceNumber: string;
    seal?: {
        state: "SIGNED" | "MODIFIED" | "UNSIGNED";
        signedAt?: string;
        signerName?: string;
        delegated?: boolean;
    };
};

type SigningStatus = {
    councilValidated: boolean;
    total: number;
    signed: number;
    modified: number;
    unsigned: number;
    canSign: boolean;
    via: "CHIEF" | "DELEGATE" | null;
    reason: string | null;
};

type ClassOption = { id: string; name: string };
type PeriodOption = { id: string; name: string };
type StudentOption = { id: string; user?: { firstName: string; lastName: string } };

const FR_NUM = (v: number, digits = 2) => v.toFixed(digits).replace(".", ",");

const FR_DATE_LONG = (iso: string) => {
    try {
        return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    } catch {
        return iso;
    }
};

const ALL_STUDENTS = "ALL";

export default function BulletinsPage() {
    // Garde avant chargement (TD-024) : aucune requête tant que le rôle n'est pas admis.
    return (
        <PageGuard permission={Permission.EVALUATION_READ} roles={["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STUDENT", "PARENT"]}>
            <BulletinsPageContent />
        </PageGuard>
    );
}

function BulletinsPageContent() {
    const thresholds = useSchoolThresholds();
    const [classes, setClasses] = useState<ClassOption[]>([]);
    const [periods, setPeriods] = useState<PeriodOption[]>([]);
    const [students, setStudents] = useState<StudentOption[]>([]);

    const [selectedClass, setSelectedClass] = useState("");
    const [selectedPeriod, setSelectedPeriod] = useState("");
    const [selectedStudent, setSelectedStudent] = useState("");

    const [bulletin, setBulletin] = useState<BulletinData | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Refus expliqués du PDF (matière, case ou note manquante, texte trop long, modèle non prouvé). */
    const [refusals, setRefusals] = useState<string[]>([]);
    const [pdfBusy, setPdfBusy] = useState(false);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const studentId = params.get("studentId");
        const periodId = params.get("periodId");
        if (!studentId || !periodId) return;
        setSelectedStudent(studentId);
        setSelectedPeriod(periodId);
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError(null);
            try {
                const res = await fetch(`/api/bulletins?studentId=${studentId}&periodId=${periodId}`);
                const data = await res.json();
                if (cancelled) return;
                if (!res.ok) throw new Error(data.error || "Erreur lors de la génération du bulletin");
                setBulletin(data);
            } catch (err) {
                if (!cancelled) setError(err instanceof Error ? err.message : "Erreur inconnue");
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        const fetchInitial = async () => {
            try {
                const [clsRes, perRes] = await Promise.all([fetch("/api/classes"), fetch("/api/periods")]);
                if (clsRes.ok) {
                    const d = await clsRes.json();
                    setClasses(Array.isArray(d) ? d : d.data || d.classes || []);
                }
                if (perRes.ok) {
                    const d = await perRes.json();
                    setPeriods(Array.isArray(d) ? d : d.data || []);
                }
            } catch {
                setError("Erreur lors du chargement des classes et périodes.");
            }
        };
        fetchInitial();
    }, []);

    useEffect(() => {
        if (!selectedClass) {
            setStudents([]);
            setSelectedStudent("");
            return;
        }
        const fetchStudents = async () => {
            try {
                // Effectif complet de la classe (N19) : jusqu'à 1000 avec ?classId=
                const stuRes = await fetch(`/api/students?classId=${selectedClass}&limit=1000`);
                if (stuRes.ok) {
                    const d = await stuRes.json();
                    setStudents(Array.isArray(d) ? d : d.data || d.students || []);
                }
            } catch {
                setError("Erreur lors du chargement des élèves.");
            }
        };
        fetchStudents();
    }, [selectedClass]);

    const handleGenerate = async () => {
        if (!selectedStudent || !selectedPeriod) return;
        setError(null);
        setRefusals([]);
        setBulletin(null);
        if (selectedStudent === ALL_STUDENTS) return;
        setLoading(true);
        try {
            const res = await fetch(`/api/bulletins?studentId=${selectedStudent}&periodId=${selectedPeriod}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Erreur lors de la génération du bulletin");
            setBulletin(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Erreur inconnue");
        } finally {
            setLoading(false);
        }
    };

    /** Ouvre le bulletin PDF (un élève, ou toute la classe en un seul document). */
    const openPdf = async () => {
        if (!selectedPeriod) return;
        setPdfBusy(true);
        setRefusals([]);
        setError(null);
        try {
            const url =
                selectedStudent === ALL_STUDENTS
                    ? `/api/bulletins/pdf?classId=${selectedClass}&periodId=${selectedPeriod}`
                    : `/api/bulletins/pdf?studentId=${selectedStudent}&periodId=${selectedPeriod}`;
            const res = await fetch(url);
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                setError(data.error || "Le bulletin n'a pas pu être produit.");
                setRefusals(Array.isArray(data.refusals) ? data.refusals : []);
                return;
            }
            const blob = await res.blob();
            const objectUrl = URL.createObjectURL(blob);
            window.open(objectUrl, "_blank", "noopener");
            setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
        } catch {
            setError("Le bulletin n'a pas pu être produit.");
        } finally {
            setPdfBusy(false);
        }
    };

    return (
        <>
            <PageShell>
                <div className="flex flex-wrap items-center gap-3">
                    <Link href="/dashboard/grades">
                        <Button variant="secondary" size="sm">
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <Icon name="chevron" size={14} style={{ transform: "scaleX(-1)" }} />
                                Retour
                            </span>
                        </Button>
                    </Link>
                    <PageHeader
                        title="Bulletins de notes"
                        description="Le bulletin est produit sur le modèle de votre école."
                        breadcrumbs={[{ label: "Pédagogie", href: "/dashboard/grades" }, { label: "Bulletins" }]}
                    />
                </div>

                <Card padding={0} style={{ display: "block" }}>
                    <div className="flex items-center gap-2 border-b px-5 py-4" style={{ borderColor: "var(--eduflow-border-subtle)" }}>
                        <Icon name="cards" size={18} color="var(--brand-700)" />
                        <h2 className="eduflow-display" style={{ fontSize: 16, margin: 0 }}>
                            Choisir le bulletin
                        </h2>
                    </div>
                    <div className="px-5 py-5">
                        <div className="grid items-end gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr)) auto" }}>
                            <FieldSelect label="Classe" value={selectedClass} onChange={setSelectedClass} placeholder="Choisir une classe…" options={classes.map((c) => ({ value: c.id, label: c.name }))} />
                            <FieldSelect
                                label="Élève"
                                value={selectedStudent}
                                onChange={setSelectedStudent}
                                disabled={!selectedClass}
                                placeholder={selectedClass ? "Choisir un élève…" : "Choisir une classe d'abord"}
                                options={[
                                    ...(students.length > 1 ? [{ value: ALL_STUDENTS, label: `Toute la classe (${students.length} élèves)` }] : []),
                                    ...students.map((s) => ({ value: s.id, label: s.user ? `${s.user.firstName} ${s.user.lastName}` : s.id })),
                                ]}
                            />
                            <FieldSelect label="Période" value={selectedPeriod} onChange={setSelectedPeriod} placeholder="Choisir la période…" options={periods.map((p) => ({ value: p.id, label: p.name }))} />
                            <div className="flex gap-2">
                                <Button variant="secondary" loading={loading} onClick={handleGenerate} disabled={!selectedStudent || selectedStudent === ALL_STUDENTS || !selectedPeriod || loading}>
                                    Voir les notes
                                </Button>
                                <Button icon="download" loading={pdfBusy} onClick={openPdf} disabled={!selectedStudent || !selectedPeriod || pdfBusy}>
                                    Bulletin PDF
                                </Button>
                            </div>
                        </div>
                    </div>
                </Card>

                {error ? (
                    <Card padding={14} style={{ border: "1px solid var(--eduflow-danger-200)", background: "var(--eduflow-danger-50)" }}>
                        <div className="flex items-start gap-3" role="alert">
                            <Icon name="warning" size={18} color="var(--eduflow-danger-600)" />
                            <div>
                                <p style={{ margin: 0, fontSize: 13, color: "var(--eduflow-danger-800)", fontWeight: 600 }}>{error}</p>
                                {refusals.length > 0 ? (
                                    <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13, color: "var(--eduflow-danger-800)" }}>
                                        {refusals.map((r, i) => (
                                            <li key={i}>{r}</li>
                                        ))}
                                    </ul>
                                ) : null}
                            </div>
                        </div>
                    </Card>
                ) : null}

                {!bulletin && !loading ? (
                    <Card padding={36}>
                        <div className="flex flex-col items-center gap-3 text-center">
                            <div className="grid place-items-center" style={{ width: 60, height: 60, borderRadius: 16, background: "var(--brand-50)" }}>
                                <Icon name="cards" size={26} color="var(--brand-700)" />
                            </div>
                            <h2 className="eduflow-display" style={{ fontSize: 16, margin: 0 }}>
                                Aucun bulletin affiché
                            </h2>
                            <p style={{ fontSize: 13, color: "var(--eduflow-text-secondary)", maxWidth: 480, lineHeight: 1.55, margin: 0 }}>
                                Choisissez une classe, un élève et une période, puis « Bulletin PDF » : il s&apos;ouvre sur le modèle de votre école (ou sur un bulletin standard si l&apos;école n&apos;a pas encore déposé le sien).
                            </p>
                        </div>
                    </Card>
                ) : null}

                {selectedClass && selectedPeriod ? (
                    <SigningPanel
                        classId={selectedClass}
                        periodId={selectedPeriod}
                        onSigned={() => {
                            if (selectedStudent && selectedStudent !== ALL_STUDENTS) void handleGenerate();
                        }}
                    />
                ) : null}

                {bulletin ? <BulletinSummary bulletin={bulletin} thresholds={thresholds} /> : null}

                {loading ? <PageLoading label="Chargement des notes…" /> : null}
            </PageShell>
        </>
    );
}

/** Les notes telles qu'elles seront imprimées : coefficient, MI, devoirs, moyenne ; puis le bas du bulletin. */
function BulletinSummary({ bulletin, thresholds }: { bulletin: BulletinData; thresholds: SchoolThresholds }) {
    const secondary = bulletin.class.cycle !== "PRIMARY";
    const cell: React.CSSProperties = { padding: "8px 10px", fontSize: 13, textAlign: "center", borderBottom: "1px solid var(--eduflow-border-subtle)" };
    const head: React.CSSProperties = { ...cell, fontWeight: 700, color: "var(--eduflow-text-tertiary)", fontSize: 12 };
    const num = (v: number | null | undefined) => (v === null || v === undefined ? "NC" : FR_NUM(v));
    return (
        <Card padding={0} style={{ display: "block" }}>
            <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4" style={{ borderColor: "var(--eduflow-border-subtle)" }}>
                <div>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>
                        {bulletin.student.lastName.toUpperCase()} {bulletin.student.firstName}
                    </div>
                    <div style={{ fontSize: 13, color: "var(--eduflow-text-tertiary)", marginTop: 2 }}>
                        {bulletin.class.name} · {bulletin.period} · {bulletin.academicYear}
                    </div>
                </div>
                {bulletin.generalAverage !== null ? (
                    <Badge variant={pickAverageVariant(bulletin.generalAverage, thresholds)} size="sm">
                        Moyenne {FR_NUM(bulletin.generalAverage)}/20
                    </Badge>
                ) : null}
                {bulletin.rank !== null && bulletin.classSize !== null ? (
                    <Badge variant="neutral" size="sm" icon="trophy">
                        Rang {bulletin.rank} sur {bulletin.classSize}
                    </Badge>
                ) : null}
                {bulletin.annual && bulletin.annual.average !== null ? (
                    <Badge variant="brand" size="sm">
                        Moyenne annuelle {FR_NUM(bulletin.annual.average)}
                        {bulletin.annual.isProvisional ? " (provisoire)" : ""}
                    </Badge>
                ) : null}
            </div>
            <div className="w-full overflow-x-auto">
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 480 }}>
                    <thead>
                        <tr>
                            <th style={{ ...head, textAlign: "left" }}>Matière</th>
                            <th style={head}>Coef</th>
                            {secondary ? (
                                <>
                                    <th style={head}>MI</th>
                                    <th style={head}>Devoir 1</th>
                                    <th style={head}>Devoir 2</th>
                                </>
                            ) : null}
                            <th style={head}>Moyenne</th>
                        </tr>
                    </thead>
                    <tbody>
                        {bulletin.subjects.map((s) => (
                            <tr key={s.subjectId}>
                                <td style={{ ...cell, textAlign: "left", fontWeight: 600 }}>{s.subjectName}</td>
                                <td style={cell}>{s.coefficient}</td>
                                {secondary ? (
                                    <>
                                        <td style={cell}>{num(s.interroAverage)}</td>
                                        <td style={cell}>{num(s.devoir1)}</td>
                                        <td style={cell}>{num(s.devoir2)}</td>
                                    </>
                                ) : null}
                                <td style={{ ...cell, fontWeight: 700 }}>{num(s.average)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="px-5 py-3" style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                {bulletin.seal?.state === "SIGNED"
                    ? `Signé ${bulletin.seal.delegated ? "par délégation " : ""}par ${bulletin.seal.signerName ?? "le chef d'établissement"}${bulletin.seal.signedAt ? `, le ${FR_DATE_LONG(bulletin.seal.signedAt)}` : ""}.`
                    : bulletin.seal?.state === "MODIFIED"
                      ? "Notes modifiées depuis la signature : en attente d'une nouvelle signature."
                      : "Pas encore signé."}{" "}
                Référence {bulletin.referenceNumber}.
            </div>
        </Card>
    );
}


/**
 * « Signer les bulletins de la classe » : visible du chef d'établissement et des
 * personnes à qui il a délégué la signature pour la période. Masqué pour les
 * autres rôles (la route refuse leur consultation).
 */
function SigningPanel({ classId, periodId, onSigned }: { classId: string; periodId: string; onSigned: () => void }) {
    const [status, setStatus] = useState<SigningStatus | null>(null);
    const [busy, setBusy] = useState(false);

    const load = async () => {
        try {
            const res = await fetch(`/api/bulletins/sign?classId=${classId}&periodId=${periodId}`);
            setStatus(res.ok ? ((await res.json()) as SigningStatus) : null);
        } catch {
            setStatus(null);
        }
    };

    useEffect(() => {
        void load();
    }, [classId, periodId]);

    if (!status) return null;
    // Rien à proposer à quelqu'un qui n'a pas le droit de signer et pour qui rien n'est signé
    if (!status.canSign && status.signed === 0 && status.modified === 0) return null;

    const sign = async () => {
        setBusy(true);
        try {
            const res = await fetch("/api/bulletins/sign", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ classId, periodId }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "La signature a échoué.");
            const done = (data.signed ?? 0) + (data.resigned ?? 0);
            toast.success(done > 0 ? `${done} bulletin${done > 1 ? "s" : ""} signé${done > 1 ? "s" : ""}.` : "Tous les bulletins étaient déjà signés.");
            await load();
            onSigned();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "La signature a échoué.");
        } finally {
            setBusy(false);
        }
    };

    const pending = status.unsigned + status.modified;
    return (
        <Card padding={16} className="">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <Icon name="check" size={18} color="var(--brand-700)" />
                    <div>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>Signature des bulletins de la classe</div>
                        <div style={{ fontSize: 13, color: "var(--eduflow-text-secondary)", marginTop: 2 }}>
                            {status.signed} signé{status.signed > 1 ? "s" : ""} sur {status.total}
                            {status.modified > 0 ? ` · ${status.modified} modifié${status.modified > 1 ? "s" : ""} depuis la signature` : ""}
                            {status.unsigned > 0 ? ` · ${status.unsigned} à signer` : ""}
                        </div>
                        {!status.councilValidated ? (
                            <div role="status" style={{ fontSize: 13, color: "var(--eduflow-warning-700)", marginTop: 4 }}>
                                Le conseil de classe n&apos;est pas encore validé pour cette période : la signature sera possible après sa validation.
                            </div>
                        ) : null}
                        {status.via === "DELEGATE" ? (
                            <div style={{ fontSize: 13, color: "var(--eduflow-text-tertiary)", marginTop: 4 }}>
                                Vous signez par délégation du chef d&apos;établissement.
                            </div>
                        ) : null}
                    </div>
                </div>
                {status.canSign ? (
                    <Button variant="primary" icon="check" loading={busy} disabled={!status.councilValidated || pending === 0 || busy} onClick={sign}>
                        {status.modified > 0 && status.unsigned === 0 ? "Signer de nouveau les bulletins modifiés" : "Signer les bulletins de la classe"}
                    </Button>
                ) : null}
            </div>
        </Card>
    );
}

function pickAverageVariant(
    avg: number,
    t: SchoolThresholds
): "success" | "brand" | "warning" | "danger" {
    if (avg >= t.performance.excellentFrom) return "success";
    if (avg >= t.performance.veryGoodFrom) return "brand";
    if (avg >= t.passingGrade) return "warning";
    return "danger";
}

function FieldSelect({
    label,
    value,
    onChange,
    options,
    placeholder,
    disabled,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    options: { value: string; label: string }[];
    placeholder: string;
    disabled?: boolean;
}) {
    return (
        <label className="block">
            <span
                style={{
                    display: "block",
                    fontSize: 12,
                    fontWeight: 600,
                    color: "var(--eduflow-text-tertiary)",
                    marginBottom: 6,
                }}
            >
                {label}
            </span>
            <select
                value={value}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled}
                style={{
                    width: "100%",
                    height: 38,
                    padding: "0 12px",
                    borderRadius: "var(--eduflow-radius-input)",
                    border: "1px solid var(--eduflow-border-default)",
                    background: "var(--eduflow-surface-card)",
                    fontFamily: "inherit",
                    fontSize: 13,
                    fontWeight: value ? 600 : 500,
                    color: value
                        ? "var(--eduflow-text-primary)"
                        : "var(--eduflow-text-tertiary)",
                    cursor: disabled ? "not-allowed" : "pointer",
                    opacity: disabled ? 0.55 : 1,
                    outline: "none",
                }}
            >
                <option value="">{placeholder}</option>
                {options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                        {opt.label}
                    </option>
                ))}
            </select>
        </label>
    );
}
