"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePrintElement } from "@/hooks/use-print-element";

import { PageGuard } from "@/components/guard/page-guard";
import { Permission } from "@/lib/rbac/permissions";

import { Badge, Button, Card, Icon, Logo } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageLoading } from "@/components/layout/page-states";
import { useSchoolThresholds } from "@/hooks/use-school-thresholds";
import type { SchoolThresholds } from "@/lib/schools/school-thresholds";
import { toast } from "sonner";
import QRCode from "qrcode";
import { resolveDesign, type BulletinDesign } from "@/lib/bulletins/design";

type BulletinSubject = {
    subjectId: string;
    subjectName: string;
    coefficient: number;
    /** null = « NC » (non classé dans la matière) */
    average: number | null;
    /** Moyenne des interrogations (MI) */
    interroAverage: number | null;
    previousAverage: number | null;
    classAverage: number | null;
    classMin: number | null;
    classMax: number | null;
    appreciation: string;
    evaluationsCount: number;
    /** Formule particulière décidée par l'enseignant pour cet élève. */
    adaptedFormula?: string | null;
    adaptationReason?: string | null;
    /** Notes que l'enseignant ne compte pas pour cet élève. */
    excludedGrades?: number;
};

type BulletinData = {
    school: {
        name: string;
        address: string | null;
        phone: string | null;
        email: string | null;
        mempCode: string | null;
        motto: string | null;
        logo: string | null;
    } | null;
    student: {
        id: string;
        matricule: string;
        educmasterMatricule?: string | null;
        firstName: string;
        lastName: string;
        dateOfBirth: string | null;
    };
    class: { id: string; name: string; level: string };
    academicYear: string;
    period: string;
    periodSequence: number | null;
    previousPeriod: { id: string; name: string } | null;
    subjects: BulletinSubject[];
    generalAverage: number | null;
    /** false tant qu'une note attendue n'est ni saisie ni justifiée */
    /** Notes « NC » (non tranchées par le professeur) : exclues du calcul, rien n'est bloqué */
    ncGrades: number;
    promotionRank: number | null;
    promotionSize: number | null;
    annual: { average: number | null; isProvisional: boolean; rank: number | null } | null;
    councilValidated: boolean;
    /** Décision du conseil, calculée par le serveur comme à l'écran du conseil. */
    councilDecision?: string | null;
    previousGeneralAverage: number | null;
    classGeneralAverage: number | null;
    rank: string | null;
    classSize: number;
    appreciation: string;
    vieScolaire: {
        absences: number;
        lates: number;
        excused: number;
        incidents: number;
    };
    referenceNumber: string;
    generatedAt: string;
    /** Modèle et réglages de l'école (absent sur d'anciennes réponses : modèle officiel). */
    design?: BulletinDesign;
    seal?: {
        state: "SIGNED" | "MODIFIED" | "UNSIGNED";
        signedAt?: string;
        signerName?: string;
        delegated?: boolean;
        verificationPath?: string;
    };
    signatureImageUrl?: string | null;
    stampImageUrl?: string | null;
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

const FR_NUM = (v: number, digits = 2) =>
    v.toFixed(digits).replace(".", ",");

const FR_DATE_SHORT = (iso: string) => {
    try {
        const d = new Date(iso);
        return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
    } catch {
        return iso;
    }
};

const FR_DATE_LONG = (iso: string) => {
    try {
        const d = new Date(iso);
        return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    } catch {
        return iso;
    }
};

const ALL_STUDENTS = "ALL";

export default function BulletinsPage() {
    // Garde avant chargement (TD-024) : aucune requête tant que le rôle n'est pas admis.
    return (
        <PageGuard permission={Permission.EVALUATION_READ} roles={["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STUDENT", "PARENT"]} >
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
    // « Toute la classe » : un bulletin par élève, imprimés en un seul document.
    const [classBulletins, setClassBulletins] = useState<BulletinData[]>([]);
    const [classMissing, setClassMissing] = useState<string[]>([]);
    const classPrintRef = useRef<HTMLDivElement>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const printRef = useRef<HTMLDivElement>(null);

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
                const [clsRes, perRes] = await Promise.all([
                    fetch("/api/classes"),
                    fetch("/api/periods"),
                ]);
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
        setLoading(true);
        setError(null);
        setBulletin(null);
        setClassBulletins([]);
        setClassMissing([]);
        if (selectedStudent === ALL_STUDENTS) {
            await generateClass();
            setLoading(false);
            return;
        }
        try {
            const res = await fetch(
                `/api/bulletins?studentId=${selectedStudent}&periodId=${selectedPeriod}`
            );
            const data = await res.json();
            if (!res.ok)
                throw new Error(data.error || "Erreur lors de la génération du bulletin");
            setBulletin(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Erreur inconnue");
        } finally {
            setLoading(false);
        }
    };

    const handlePrint = usePrintElement(
        printRef,
        bulletin ? `Bulletin_${bulletin.student.lastName}_${bulletin.period}` : "Bulletin",
    );

    const handlePrintClass = usePrintElement(
        classPrintRef,
        `Bulletins_${classes.find((c) => c.id === selectedClass)?.name ?? "classe"}_${
            periods.find((p) => p.id === selectedPeriod)?.name ?? ""
        }`,
    );

    const generateClass = async () => {
        const ready: BulletinData[] = [];
        const missing: string[] = [];
        // Par paquets de 4 : une classe de 60 élèves ne sature pas le serveur.
        for (let i = 0; i < students.length; i += 4) {
            const chunk = students.slice(i, i + 4);
            const results = await Promise.all(
                chunk.map(async (s) => {
                    const res = await fetch(`/api/bulletins?studentId=${s.id}&periodId=${selectedPeriod}`);
                    return res.ok ? ((await res.json()) as BulletinData) : null;
                }),
            );
            results.forEach((data, index) => {
                const s = chunk[index];
                const name = s.user ? `${s.user.firstName} ${s.user.lastName}` : s.id;
                if (!data) missing.push(name);
                else ready.push(data);
            });
        }
        setClassBulletins(ready);
        setClassMissing(missing);
        if (ready.length === 0) setError("Aucun bulletin n'a pu être préparé pour cette classe et cette période.");
    };

    return (
        <>
            <PageShell>
                <div className="flex flex-wrap items-center gap-3 print:hidden">
                    <Link href="/dashboard/grades">
                        <Button variant="secondary" size="sm">
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <Icon
                                    name="chevron"
                                    size={14}
                                    style={{ transform: "scaleX(-1)" }}
                                />
                                Retour
                            </span>
                        </Button>
                    </Link>
                    <PageHeader
                        title="Bulletins de notes"
                        description="Génération et impression des bulletins périodiques officiels."
                        breadcrumbs={[
                            { label: "Pédagogie", href: "/dashboard/grades" },
                            { label: "Bulletins" },
                        ]}
                    />
                </div>

                {/* Selector Card */}
                <Card padding={0} style={{ display: "block" }} className="print:hidden">
                    <div
                        className="flex items-center gap-2 border-b px-5 py-4"
                        style={{ borderColor: "var(--eduflow-border-subtle)" }}
                    >
                        <Icon name="cards" size={18} color="var(--brand-700)" />
                        <h2 className="eduflow-display" style={{ fontSize: 16, margin: 0 }}>
                            Configurer le bulletin
                        </h2>
                    </div>
                    <div className="px-5 py-5">
                        <div
                            className="grid items-end gap-3"
                            style={{
                                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr)) auto",
                            }}
                        >
                            <FieldSelect
                                label="Classe"
                                value={selectedClass}
                                onChange={setSelectedClass}
                                placeholder="Choisir une classe…"
                                options={classes.map((c) => ({ value: c.id, label: c.name }))}
                            />
                            <FieldSelect
                                label="Élève"
                                value={selectedStudent}
                                onChange={setSelectedStudent}
                                disabled={!selectedClass}
                                placeholder={
                                    selectedClass
                                        ? "Choisir un élève…"
                                        : "Choisir une classe d'abord"
                                }
                                options={[
                                    ...(students.length > 1
                                        ? [{ value: ALL_STUDENTS, label: `Toute la classe (${students.length} élèves)` }]
                                        : []),
                                    ...students.map((s) => ({
                                        value: s.id,
                                        label: s.user
                                            ? `${s.user.firstName} ${s.user.lastName}`
                                            : s.id,
                                    })),
                                ]}
                            />
                            <FieldSelect
                                label="Période"
                                value={selectedPeriod}
                                onChange={setSelectedPeriod}
                                placeholder="Choisir la période…"
                                options={periods.map((p) => ({ value: p.id, label: p.name }))}
                            />
                            <Button
                                icon={loading ? undefined : "cards"}
                                loading={loading}
                                onClick={handleGenerate}
                                disabled={!selectedStudent || !selectedPeriod || loading}
                            >
                                Générer
                            </Button>
                        </div>
                    </div>
                </Card>

                {error ? (
                    <Card
                        padding={14}
                        style={{
                            border: "1px solid var(--eduflow-danger-200)",
                            background: "var(--eduflow-danger-50)",
                        }}
                        className="print:hidden"
                    >
                        <div className="flex items-center gap-3">
                            <Icon name="warning" size={18} color="var(--eduflow-danger-600)" />
                            <p
                                style={{
                                    margin: 0,
                                    fontSize: 13,
                                    color: "var(--eduflow-danger-800)",
                                    fontWeight: 500,
                                }}
                            >
                                {error}
                            </p>
                        </div>
                    </Card>
                ) : null}

                {!bulletin && !loading ? (
                    <Card padding={36} className="print:hidden">
                        <div className="flex flex-col items-center gap-3 text-center">
                            <div
                                className="grid place-items-center"
                                style={{
                                    width: 60,
                                    height: 60,
                                    borderRadius: 16,
                                    background: "var(--brand-50)",
                                }}
                            >
                                <Icon name="cards" size={26} color="var(--brand-700)" />
                            </div>
                            <h2 className="eduflow-display" style={{ fontSize: 16, margin: 0 }}>
                                Aucun bulletin généré
                            </h2>
                            <p
                                style={{
                                    fontSize: 13,
                                    color: "var(--eduflow-text-secondary)",
                                    maxWidth: 480,
                                    lineHeight: 1.55,
                                    margin: 0,
                                }}
                            >
                                Sélectionne une classe, un élève et une période ci-dessus, puis clique
                                sur « Générer » pour afficher le bulletin officiel.
                            </p>
                        </div>
                    </Card>
                ) : null}

                {selectedClass && selectedPeriod ? (
                    <SigningPanel
                        classId={selectedClass}
                        periodId={selectedPeriod}
                        onSigned={() => {
                            if (selectedStudent) void handleGenerate();
                        }}
                    />
                ) : null}

                {bulletin ? (
                    <div className="flex flex-col gap-4">
                        {/* Action bar (above the printable area) */}
                        <Card padding={14} className="print:hidden">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <Icon name="cards" size={18} color="var(--brand-700)" />
                                    <div>
                                        <div
                                            style={{
                                                fontSize: 14,
                                                fontWeight: 600,
                                                color: "var(--eduflow-text-primary)",
                                            }}
                                        >
                                            {bulletin.student.firstName} {bulletin.student.lastName}
                                        </div>
                                        <div
                                            style={{
                                                fontSize: 12,
                                                color: "var(--eduflow-text-tertiary)",
                                                marginTop: 2,
                                            }}
                                        >
                                            {bulletin.class.name} · {bulletin.period} ·{" "}
                                            {bulletin.academicYear}
                                        </div>
                                    </div>
                                    {bulletin.generalAverage !== null ? (
                                        <Badge
                                            variant={pickAverageVariant(bulletin.generalAverage, thresholds)}
                                            size="sm"
                                        >
                                            Moyenne {FR_NUM(bulletin.generalAverage)}/20
                                        </Badge>
                                    ) : null}
                                    {bulletin.rank ? (
                                        <Badge variant="neutral" size="sm" icon="trophy">
                                            Rang {bulletin.rank}
                                        </Badge>
                                    ) : null}
                                </div>
                                <div className="flex gap-2">
                                    <Button
                                        variant="secondary"
                                        icon="download"
                                        onClick={handlePrint}
                                    >
                                        Imprimer ou enregistrer en PDF
                                    </Button>
                                </div>
                            </div>
                            {bulletin.ncGrades > 0 ? (
                                <div
                                    role="status"
                                    className="mt-3 rounded-lg px-3 py-2"
                                    style={{
                                        fontSize: 13,
                                        background: "var(--eduflow-warning-50)",
                                        color: "var(--eduflow-warning-700)",
                                    }}
                                >
                                    {bulletin.ncGrades} note{bulletin.ncGrades > 1 ? "s" : ""} « NC » : non tranchée
                                    {bulletin.ncGrades > 1 ? "s" : ""} par le professeur, exclue
                                    {bulletin.ncGrades > 1 ? "s" : ""} du calcul. Le professeur peut saisir la note ou
                                    indiquer l&apos;absence (justifiée : exclue ; non justifiée : 0).
                                </div>
                            ) : null}
                        </Card>

                        {/* Printable A4 — pixel-perfect per student-suite.jsx Bulletin */}
                        <div className="w-full overflow-x-auto">
                            <div
                                ref={printRef}
                                className="bulletin-a4 mx-auto"
                                style={{
                                    width: 794,
                                    minHeight: 1123,
                                    padding: 48,
                                    background: "#fff",
                                    color: "#0F172A",
                                    fontFamily: "Inter, system-ui, sans-serif",
                                    position: "relative",
                                    boxShadow: "var(--shadow-lg)",
                                }}
                            >
                                <BulletinDocument bulletin={bulletin} />
                            </div>
                        </div>
                    </div>
                ) : null}

                {classBulletins.length > 0 ? (
                    <div className="space-y-4">
                        <Card padding={16} className="print:hidden">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <div style={{ fontSize: 15, fontWeight: 700 }}>
                                        {classBulletins.length} bulletin{classBulletins.length > 1 ? "s" : ""} prêt
                                        {classBulletins.length > 1 ? "s" : ""}
                                    </div>
                                    {classMissing.length > 0 ? (
                                        <div style={{ fontSize: 13, color: "var(--eduflow-warning-700)" }}>
                                            Sans bulletin ({classMissing.length}) : {classMissing.join(", ")}
                                        </div>
                                    ) : null}
                                </div>
                                <Button icon="download" onClick={handlePrintClass}>
                                    Imprimer la classe ou enregistrer en PDF
                                </Button>
                            </div>
                        </Card>
                        <div className="w-full overflow-x-auto">
                            <div ref={classPrintRef}>
                                {classBulletins.map((b) => (
                                    <div
                                        key={b.student.id}
                                        className="bulletin-a4 bulletin-page mx-auto"
                                        style={{
                                            width: 794,
                                            minHeight: 1123,
                                            padding: 48,
                                            marginBottom: 24,
                                            background: "#fff",
                                            color: "#0F172A",
                                            fontFamily: "Inter, system-ui, sans-serif",
                                            position: "relative",
                                            boxShadow: "var(--shadow-lg)",
                                        }}
                                    >
                                        <BulletinDocument bulletin={b} />
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                ) : null}

                {loading ? (
                    <PageLoading
                        label={selectedStudent === ALL_STUDENTS ? "Préparation des bulletins de la classe…" : "Génération du bulletin…"}
                    />
                ) : null}
            </PageShell>

            <style jsx global>{`
                @media print {
                    .bulletin-a4 {
                        box-shadow: none !important;
                        margin: 0 !important;
                    }
                    .bulletin-page {
                        break-after: page;
                    }
                }
            `}</style>
        </>
    );
}

function BulletinDocument({ bulletin }: { bulletin: BulletinData }) {
    const schoolName = bulletin.school?.name || "Établissement";
    const schoolAddr = bulletin.school?.address || "—";
    const schoolMemp = bulletin.school?.mempCode
        ? `Code MEMP ${bulletin.school.mempCode}`
        : "";
    const schoolPhone = bulletin.school?.phone || "";
    const schoolEmail = bulletin.school?.email || "";
    const periodLabel = bulletin.period;
    const periodSubtitle = bulletin.periodSequence
        ? `Bulletin du ${ordinalFr(bulletin.periodSequence)} trimestre`
        : `Bulletin · ${periodLabel}`;
    const generatedLabel = `Année ${bulletin.academicYear} · édité le ${FR_DATE_LONG(bulletin.generatedAt)}`;
    const thresholds = useSchoolThresholds();
    // Décision du conseil calculée par le serveur (incidents compris) : jamais recalculée ici
    const councilDecision = bulletin.councilDecision && bulletin.councilDecision !== "Aucune" ? bulletin.councilDecision : null;
    const councilDecisionPositive = councilDecision === "Tableau d'honneur" || councilDecision === "Encouragements";
    const sanctionsCount = bulletin.vieScolaire.incidents;
    const design = bulletin.design ?? resolveDesign(null);
    const shown = (id: string) => id === "subject" || design.columns.includes(id as BulletinDesign["columns"][number]);
    const showAppreciationColumn = shown("appreciation") && design.showAppreciations;
    const compact = design.template === "COMPACT";
    const seal = bulletin.seal;

    return (
        <>
            {design.ministryHeader ? (
                <div
                    style={{ textAlign: "center", fontSize: 12, fontWeight: 700, whiteSpace: "pre-line", marginBottom: 14, color: "var(--eduflow-text-secondary)" }}
                >
                    {design.ministryHeader}
                </div>
            ) : null}
            {/* Header */}
            <div
                style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    paddingBottom: 18,
                    borderBottom: `2px solid ${design.primaryColor}`,
                    marginBottom: 24,
                }}
            >
                <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                    {design.showLogo ? (
                        bulletin.school?.logo ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={bulletin.school.logo} alt={`Logo de ${schoolName}`} style={{ width: 56, height: 56, objectFit: "contain" }} />
                        ) : (
                            <Logo size={56} />
                        )
                    ) : null}
                    <div>
                        <div
                            className="eduflow-display"
                            style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em" }}
                        >
                            {schoolName}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                            {[schoolAddr, schoolMemp].filter(Boolean).join(" · ")}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                            {[schoolPhone && `Tél ${schoolPhone}`, schoolEmail]
                                .filter(Boolean)
                                .join(" · ") || " "}
                        </div>
                    </div>
                </div>
                <div style={{ textAlign: "right" }}>
                    <div
                        className="eduflow-display"
                        style={{
                            fontSize: 14,
                            fontWeight: 700,
                        }}
                    >
                        {periodSubtitle}
                    </div>
                    {!bulletin.councilValidated ? (
                        // Avant la validation du conseil, moyennes, rang et décision peuvent encore changer
                        <div role="note" style={{ fontSize: 12, fontWeight: 700, color: "var(--eduflow-warning-700, #B45309)" }}>
                            Provisoire · conseil de classe non validé
                        </div>
                    ) : null}
                    <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                        {generatedLabel}
                    </div>
                    <div
                        className="eduflow-mono"
                        style={{
                            fontSize: 12,
                            color: "var(--eduflow-text-tertiary)",
                            marginTop: 4,
                            fontFamily: "var(--font-mono, 'JetBrains Mono', ui-monospace, monospace)",
                            fontVariantNumeric: "tabular-nums",
                        }}
                    >
                        Réf. {bulletin.referenceNumber}
                    </div>
                </div>
            </div>

            {/* Student card */}
            <div
                style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1fr",
                    padding: 14,
                    background: `${design.primaryColor}14`,
                    borderRadius: 10,
                    marginBottom: 20,
                    gap: 16,
                }}
            >
                <CardCell label="Élève">
                    <div style={{ fontSize: 16, fontWeight: 800, marginTop: 4 }}>
                        {bulletin.student.lastName.toUpperCase()} {bulletin.student.firstName}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--eduflow-text-secondary)" }}>
                        {bulletin.student.dateOfBirth
                            ? `née/né le ${FR_DATE_SHORT(bulletin.student.dateOfBirth)}`
                            : " "}
                    </div>
                </CardCell>
                <CardCell label="Classe">
                    <div style={{ fontSize: 16, fontWeight: 800, marginTop: 4 }}>
                        {bulletin.class.name} · {bulletin.classSize} élèves
                    </div>
                    <div style={{ fontSize: 12, color: "var(--eduflow-text-secondary)" }}>
                        {bulletin.class.level}
                    </div>
                </CardCell>
                <CardCell label="Matricule">
                    <div
                        className="eduflow-mono"
                        style={{
                            fontSize: 14,
                            fontWeight: 700,
                            marginTop: 4,
                            fontFamily: "var(--font-mono, 'JetBrains Mono', ui-monospace, monospace)",
                            fontVariantNumeric: "tabular-nums",
                        }}
                    >
                        {bulletin.student.matricule}
                    </div>
                    {bulletin.student.educmasterMatricule ? (
                        <div style={{ fontSize: 12, color: "var(--eduflow-text-secondary)" }}>
                            EducMaster : <span className="eduflow-mono">{bulletin.student.educmasterMatricule}</span>
                        </div>
                    ) : null}
                    <div style={{ fontSize: 12, color: "var(--eduflow-text-secondary)" }}>
                        Année {bulletin.academicYear}
                    </div>
                </CardCell>
            </div>

            {/* Grades table */}
            <table
                style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: 12,
                    marginBottom: 20,
                }}
            >
                <thead>
                    <tr style={{ background: design.primaryColor, color: "#fff" }}>
                        {[
                            { id: "subject", label: "Matière" },
                            { id: "coefficient", label: "Coef." },
                            { id: "interro", label: "Moy. interro" },
                            { id: "previous", label: bulletin.previousPeriod ? `Moy. ${bulletin.previousPeriod.name}` : "Moy. préc." },
                            { id: "average", label: `Moy. ${bulletin.period}` },
                            { id: "classAverage", label: "Moy. classe" },
                            { id: "minMax", label: "Min · Max" },
                            { id: "appreciation", label: "Appréciation" },
                        ]
                            .filter((h) => (h.id === "appreciation" ? showAppreciationColumn : shown(h.id)))
                            .map((h) => (
                                <th
                                    key={h.id}
                                    style={{
                                        padding: compact ? "6px 8px" : "8px 10px",
                                        textAlign: "left",
                                        fontSize: 12,
                                        fontWeight: 700,
                                    }}
                                >
                                    {h.label}
                                </th>
                            ))}
                    </tr>
                </thead>
                <tbody>
                    {bulletin.subjects.map((s) => {
                        const cur = s.average;
                        const cellColor =
                            cur === null
                                ? "var(--eduflow-text-tertiary)"
                                : cur >= thresholds.performance.veryGoodFrom
                                ? "var(--eduflow-success-700, #047857)"
                                : cur < thresholds.passingGrade
                                ? "var(--eduflow-danger-700, #B91C1C)"
                                : "var(--eduflow-text-primary)";
                        return (
                            <tr
                                key={s.subjectId}
                                style={{
                                    borderBottom:
                                        "1px solid var(--eduflow-border-subtle, #E2E8F0)",
                                }}
                            >
                                <td hidden={!shown("subject")} style={{ padding: "9px 10px", fontWeight: 600 }}>
                                    {s.subjectName}
                                </td>
                                <td hidden={!shown("coefficient")}
                                    style={{ padding: "9px 10px" }}
                                    className="tabular"
                                >
                                    {s.coefficient}
                                </td>
                                <td hidden={!shown("interro")}
                                    style={{
                                        padding: "9px 10px",
                                        color: "var(--eduflow-text-secondary)",
                                    }}
                                    className="tabular"
                                >
                                    {s.interroAverage !== null ? FR_NUM(s.interroAverage) : "—"}
                                </td>
                                <td hidden={!shown("previous")}
                                    style={{
                                        padding: "9px 10px",
                                        color: "var(--eduflow-text-secondary)",
                                    }}
                                    className="tabular"
                                >
                                    {s.previousAverage !== null
                                        ? FR_NUM(s.previousAverage)
                                        : "—"}
                                </td>
                                <td hidden={!shown("average")}
                                    style={{
                                        padding: "9px 10px",
                                        fontWeight: 700,
                                        color: cellColor,
                                    }}
                                    className="tabular"
                                >
                                    {cur !== null ? FR_NUM(cur) : s.evaluationsCount > 0 ? "NC" : "—"}
                                    {s.adaptedFormula || (s.excludedGrades ?? 0) > 0 ? (
                                        <sup title="Calcul adapté pour cet élève (voir la note sous le tableau)"> *</sup>
                                    ) : null}
                                </td>
                                <td hidden={!shown("classAverage")}
                                    style={{
                                        padding: "9px 10px",
                                        color: "var(--eduflow-text-secondary)",
                                    }}
                                    className="tabular"
                                >
                                    {s.classAverage !== null
                                        ? FR_NUM(s.classAverage)
                                        : "—"}
                                </td>
                                <td hidden={!shown("minMax")}
                                    style={{
                                        padding: "9px 10px",
                                        color: "var(--eduflow-text-tertiary)",
                                        fontSize: 12,
                                    }}
                                    className="tabular"
                                >
                                    {s.classMin !== null && s.classMax !== null
                                        ? `${FR_NUM(s.classMin, 0)}—${FR_NUM(s.classMax, 0)}`
                                        : "—"}
                                </td>
                                <td hidden={!showAppreciationColumn}
                                    style={{
                                        padding: "9px 10px",
                                        fontSize: 12,
                                        color: "var(--eduflow-text-secondary)",
                                        fontStyle: "italic",
                                    }}
                                >
                                    {s.appreciation || "—"}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
                <tfoot>
                    <tr style={{ background: `${design.primaryColor}14` }}>
                        <td hidden={!shown("subject")} style={{ padding: "12px 10px", fontWeight: 800 }}>
                            MOYENNE GÉNÉRALE
                        </td>
                        <td hidden={!shown("coefficient")} style={{ padding: "12px 10px" }} className="tabular">
                            <strong>
                                {bulletin.subjects.reduce((sum, s) => sum + s.coefficient, 0)}
                            </strong>
                        </td>
                        <td hidden={!shown("interro")} style={{ padding: "12px 10px" }} />
                        <td hidden={!shown("previous")} style={{ padding: "12px 10px" }} className="tabular">
                            <strong>
                                {bulletin.previousGeneralAverage !== null
                                    ? FR_NUM(bulletin.previousGeneralAverage)
                                    : "—"}
                            </strong>
                        </td>
                        <td hidden={!shown("average")}
                            style={{
                                padding: "12px 10px",
                                fontSize: 16,
                                color: "var(--brand-800)",
                            }}
                            className="tabular"
                        >
                            <strong>
                                {bulletin.generalAverage !== null
                                    ? FR_NUM(bulletin.generalAverage)
                                    : "—"}
                            </strong>
                        </td>
                        <td hidden={!shown("classAverage")} style={{ padding: "12px 10px" }} className="tabular">
                            <strong>
                                {bulletin.classGeneralAverage !== null
                                    ? FR_NUM(bulletin.classGeneralAverage)
                                    : "—"}
                            </strong>
                        </td>
                        <td
                            colSpan={2}
                            style={{ padding: "12px 10px", textAlign: "right" }}
                        >
                            Rang :{" "}
                            <strong style={{ fontSize: 14 }}>
                                {bulletin.rank ? `${bulletin.rank} / ${bulletin.classSize}` : "—"}
                            </strong>
                            {bulletin.promotionRank !== null && bulletin.promotionSize !== null ? (
                                <div style={{ fontSize: 12 }}>
                                    Rang promotion : {bulletin.promotionRank} / {bulletin.promotionSize}
                                </div>
                            ) : null}
                        </td>
                    </tr>
                    {bulletin.annual ? (
                        <tr style={{ background: "var(--brand-50)" }}>
                            <td colSpan={4} style={{ padding: "10px", fontWeight: 800 }}>
                                MOYENNE ANNUELLE{bulletin.annual.isProvisional ? " (provisoire)" : ""}
                            </td>
                            <td style={{ padding: "10px", fontSize: 15 }} className="tabular">
                                <strong>
                                    {bulletin.annual.average !== null ? FR_NUM(bulletin.annual.average) : "—"}
                                </strong>
                            </td>
                            <td colSpan={3} style={{ padding: "10px", textAlign: "right" }}>
                                Rang annuel :{" "}
                                <strong>
                                    {bulletin.annual.rank ? `${bulletin.annual.rank} / ${bulletin.classSize}` : "—"}
                                </strong>
                            </td>
                        </tr>
                    ) : null}
                </tfoot>
            </table>

            {/* Calculs adaptés par l'enseignant pour cet élève : toujours expliqués */}
            {bulletin.subjects.some((s) => s.adaptedFormula || (s.excludedGrades ?? 0) > 0) ? (
                <div style={{ fontSize: 12, color: "var(--eduflow-text-secondary)", margin: "-8px 0 16px" }}>
                    {bulletin.subjects
                        .filter((s) => s.adaptedFormula || (s.excludedGrades ?? 0) > 0)
                        .map((s) => (
                            <p key={s.subjectId} style={{ margin: "2px 0" }}>
                                * {s.subjectName} : calcul adapté par l&apos;enseignant
                                {(s.excludedGrades ?? 0) > 0
                                    ? ` — ${s.excludedGrades} note${(s.excludedGrades ?? 0) > 1 ? "s" : ""} non comptée${(s.excludedGrades ?? 0) > 1 ? "s" : ""}`
                                    : ""}
                                {s.adaptedFormula ? ` — formule ${s.adaptedFormula}` : ""}
                                {s.adaptationReason ? ` (${s.adaptationReason})` : ""}.
                            </p>
                        ))}
                </div>
            ) : null}

            {/* Discipline + appreciation */}
            <div
                style={{
                    display: "grid",
                    gridTemplateColumns: design.showAppreciations && !compact ? "1fr 2fr" : "1fr",
                    gap: 14,
                    marginBottom: 20,
                }}
            >
                <div
                    style={{
                        padding: 14,
                        border: "1px solid var(--eduflow-border-subtle, #E2E8F0)",
                        borderRadius: 10,
                    }}
                >
                    <div
                        style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: "var(--eduflow-text-tertiary)",
                        }}
                    >
                        Vie scolaire
                    </div>
                    <div
                        style={{
                            marginTop: 8,
                            fontSize: 12,
                            color: "var(--eduflow-text-secondary)",
                            lineHeight: 1.7,
                        }}
                    >
                        Absences :{" "}
                        <strong>
                            {bulletin.vieScolaire.absences + bulletin.vieScolaire.excused} demi-journées
                        </strong>{" "}
                        ({bulletin.vieScolaire.excused} justifiées)
                        <br />
                        Retards : <strong>{bulletin.vieScolaire.lates}</strong>
                        <br />
                        Sanctions :{" "}
                        <strong>{sanctionsCount === 0 ? "aucune" : sanctionsCount}</strong>
                        <br />
                        Décision du conseil :{" "}
                        <strong
                            style={{
                                color: councilDecision
                                    ? councilDecisionPositive
                                        ? "var(--eduflow-success-700, #047857)"
                                        : "var(--eduflow-danger-700, #B91C1C)"
                                    : undefined,
                            }}
                        >
                            {councilDecision || "—"}
                        </strong>
                    </div>
                </div>
                {design.showAppreciations ? (
                <div
                    style={{
                        padding: 14,
                        border: "1px solid var(--eduflow-border-subtle, #E2E8F0)",
                        borderRadius: 10,
                    }}
                >
                    <div
                        style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: "var(--eduflow-text-tertiary)",
                        }}
                    >
                        Appréciation du conseil de classe
                    </div>
                    <div
                        style={{
                            marginTop: 8,
                            fontSize: 12,
                            color: "var(--eduflow-text-primary)",
                            lineHeight: 1.65,
                            fontStyle: "italic",
                        }}
                    >
                        {bulletin.appreciation ||
                            "Le conseil de classe se réunira pour statuer sur les résultats."}
                    </div>
                </div>
                ) : null}
            </div>

            {/* Signatures */}
            <div
                style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, 1fr)",
                    gap: 16,
                    marginTop: 32,
                }}
            >
                {[
                    { l: "Le professeur principal", n: " " },
                    { l: "La Direction", n: " " },
                    { l: "Le parent / tuteur", n: " " },
                ].map((s) => s.l === "La Direction" ? (
                    <div key={s.l} style={{ paddingTop: 8, borderTop: "1px solid var(--eduflow-border-strong, #CBD5E1)" }}>
                        <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>{s.l}</div>
                        <SealBlock bulletin={bulletin} />
                    </div>
                ) : (
                    <div
                        key={s.l}
                        style={{
                            paddingTop: 24,
                            borderTop: "1px solid var(--eduflow-border-strong, #CBD5E1)",
                        }}
                    >
                        <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                            {s.l}
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 600, marginTop: 4 }}>
                            {s.n}
                        </div>
                    </div>
                ))}
            </div>

            {/* Footer */}
            <div
                style={{
                    position: "absolute",
                    bottom: 20,
                    left: 48,
                    right: 48,
                    paddingTop: 12,
                    borderTop: "1px solid var(--eduflow-border-subtle, #E2E8F0)",
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 12,
                    color: "var(--eduflow-text-tertiary)",
                }}
            >
                <span>
                    {design.footerText ??
                        (seal?.state === "SIGNED"
                            ? "Document signé · authenticité vérifiable en scannant le code QR"
                            : "Document non signé")}
                </span>
                <span
                    className="eduflow-mono"
                    style={{
                        fontFamily: "var(--font-mono, 'JetBrains Mono', ui-monospace, monospace)",
                        fontVariantNumeric: "tabular-nums",
                    }}
                >
                    #{bulletin.referenceNumber.split("-").slice(-2).join("-")}
                </span>
            </div>
        </>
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
        <Card padding={16} className="print:hidden">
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

function SealBlock({ bulletin }: { bulletin: BulletinData }) {
    const seal = bulletin.seal;
    const [qr, setQr] = useState<string | null>(null);
    const path = seal?.state === "SIGNED" ? seal.verificationPath : undefined;

    useEffect(() => {
        if (!path) {
            setQr(null);
            return;
        }
        let cancelled = false;
        QRCode.toDataURL(`${window.location.origin}${path}`, { margin: 0, width: 160 })
            .then((url) => {
                if (!cancelled) setQr(url);
            })
            .catch(() => {
                if (!cancelled) setQr(null);
            });
        return () => {
            cancelled = true;
        };
    }, [path]);

    if (!seal || seal.state === "UNSIGNED") return <div style={{ height: 56 }} />;
    if (seal.state === "MODIFIED") {
        return (
            <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: "var(--eduflow-danger-700, #B91C1C)" }}>
                Bulletin modifié depuis la signature : en attente de nouvelle signature.
            </div>
        );
    }
    return (
        <div style={{ marginTop: 6, display: "flex", gap: 10, alignItems: "flex-start" }}>
            <div style={{ flex: 1, fontSize: 12 }}>
                {bulletin.signatureImageUrl && !seal.delegated ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={bulletin.signatureImageUrl} alt="Signature du chef d'établissement" style={{ maxHeight: 48, maxWidth: "100%", objectFit: "contain" }} />
                ) : null}
                {bulletin.stampImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={bulletin.stampImageUrl} alt="Cachet de l'établissement" style={{ maxHeight: 56, maxWidth: "100%", objectFit: "contain" }} />
                ) : null}
                <div style={{ fontWeight: 600, marginTop: 2 }}>
                    {seal.delegated ? "Par délégation : " : ""}
                    {seal.signerName}
                </div>
                {seal.signedAt ? <div style={{ color: "var(--eduflow-text-tertiary)" }}>Signé le {FR_DATE_LONG(seal.signedAt)}</div> : null}
            </div>
            {qr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr} alt="Code QR de vérification du bulletin" width={64} height={64} />
            ) : null}
        </div>
    );
}

function CardCell({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div>
            <div
                style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: "var(--eduflow-text-tertiary)",
                }}
            >
                {label}
            </div>
            {children}
        </div>
    );
}

function ordinalFr(n: number): string {
    if (n === 1) return "1er";
    return `${n}ᵉ`;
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
