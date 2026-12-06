"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";

import { fetcher } from "@/lib/fetcher";
import { fetchStudentList } from "@/lib/api/student-list";
import { PageGuard } from "@/components/guard/page-guard";
import { Permission } from "@/lib/rbac/permissions";
import { useSidebar } from "@/components/dashboard/DashboardLayoutClient";
import { toast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";

import { Avatar, Button, Card, Icon, Spinner } from "@/components/edu";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageEmpty, PageLoading, PageError } from "@/components/layout/page-states";
import { FamilyAttendance } from "@/components/attendance/family-attendance";
import { canSaveAttendanceCall } from "@/lib/attendance/can-save-call";
import { PendingJustifications } from "@/components/attendance/pending-justifications";
import { OfflineOutboxNotice } from "@/components/offline/offline-outbox";
import { useOfflineOutbox } from "@/hooks/use-offline-outbox";
import { isNetworkError } from "@/lib/offline/outbox";
import type { AttendancePayload } from "@/lib/offline/senders";
import { buildRollCall, type RollCallInitial } from "@/lib/perf/first-paint";

type RawStudent = {
    id: string;
    matricule?: string;
    user?: { firstName: string | null; lastName: string | null } | null;
};

type AttendanceStatus = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";
type AttendanceRecord = {
    studentId: string;
    studentName: string;
    matricule: string;
    status: AttendanceStatus;
    notes: string;
};

interface ClassOption {
    id: string;
    name: string;
}

const STATUS_BUTTONS: {
    key: AttendanceStatus;
    letter: string;
    label: string;
    bg: string;
    glow: string;
}[] = [
    {
        key: "PRESENT",
        letter: "P",
        label: "Présent",
        bg: "var(--eduflow-success-600)",
        glow: "0 6px 16px rgba(5, 150, 105, 0.35)",
    },
    {
        key: "LATE",
        letter: "R",
        label: "Retard",
        bg: "var(--eduflow-info-600)",
        glow: "0 6px 16px rgba(37, 99, 235, 0.35)",
    },
    {
        key: "EXCUSED",
        letter: "E",
        label: "Excusé",
        bg: "var(--eduflow-warning-500)",
        glow: "0 6px 16px rgba(245, 158, 11, 0.35)",
    },
    {
        key: "ABSENT",
        letter: "A",
        label: "Absent",
        bg: "var(--eduflow-danger-600)",
        glow: "0 6px 16px rgba(220, 38, 38, 0.35)",
    },
];

/* Famille : absences de ses enfants et justificatifs ; personnel : feuille d'appel. */
export default function AttendancePage({ initial = null }: { initial?: RollCallInitial | null }) {
    return (
        <PageGuard roles={["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STAFF", "PARENT", "STUDENT"]}>
            <AttendanceByRole initial={initial} />
        </PageGuard>
    );
}

function AttendanceByRole({ initial }: { initial: RollCallInitial | null }) {
    const { data: session, status } = useSession();
    const role = session?.user?.role;
    if (status === "loading") return <PageLoading label="Chargement…" />;
    if (role === "PARENT" || role === "STUDENT") return <FamilyAttendance role={role} />;
    return <RollCallPage initial={initial} />;
}

function RollCallPage({ initial }: { initial: RollCallInitial | null }) {
    const router = useRouter();
    const { data: session } = useSession();
    const canReviewJustifications = ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "STAFF", "TEACHER"].includes(session?.user?.role ?? "");
    const { isFocusMode } = useSidebar();
    const outbox = useOfflineOutbox();

    const [classes, setClasses] = useState<ClassOption[]>(initial?.classes ?? []);
    const [selectedClassId, setSelectedClassId] = useState(initial?.selectedClassId ?? "");
    const [selectedDate, setSelectedDate] = useState(
        initial?.date ?? new Date().toISOString().split("T")[0]
    );
    /** Créneau matin/après-midi (appel discontinu béninois). */
    const [timeSlot, setTimeSlot] = useState<"MORNING" | "AFTERNOON">("MORNING");
    const [attendanceBySlot, setAttendanceBySlot] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [saving, setSaving] = useState(false);
    const [isFetchingData, setIsFetchingData] = useState(
        Boolean(initial?.selectedClassId) && !initial?.rosterReady
    );

    const [attendanceData, setAttendanceData] = useState<
        Record<string, AttendanceRecord>
    >(initial?.records ?? {});
    const [initialAttendanceData, setInitialAttendanceData] = useState<
        Record<string, AttendanceRecord>
    >(initial?.records ?? {});
    const [orderedStudentIds, setOrderedStudentIds] = useState<string[]>(initial?.orderedIds ?? []);
    const skipRosterFetch = useRef(
        initial?.rosterReady ? `${initial.selectedClassId}|${initial.date}|MORNING` : "",
    );

    // Enseignant : ses classes seulement (la seule est alors ouverte d'office)
    const { data: classesData, error: loadError, mutate: reloadPage } = useSWR(
        session ? (session.user?.role === "TEACHER" ? "/api/classes?mine=1" : "/api/classes") : null,
        fetcher,
    );
    useEffect(() => {
        if (classesData)
            setClasses(
                Array.isArray(classesData) ? classesData : classesData.data || []
            );
    }, [classesData]);

    // Ouverture en un geste : ?classId= (depuis « Ma journée »), ou la seule classe
    // de l'enseignant (maître du primaire) — sans passer par la liste.
    useEffect(() => {
        if (selectedClassId || classes.length === 0) return;
        const requested = new URLSearchParams(window.location.search).get("classId");
        if (requested && classes.some((c) => c.id === requested)) setSelectedClassId(requested);
        else if (classes.length === 1) setSelectedClassId(classes[0].id);
    }, [classes, selectedClassId]);

    useEffect(() => {
        if (!selectedClassId || !selectedDate) return;
        if (skipRosterFetch.current === `${selectedClassId}|${selectedDate}|${timeSlot}`) {
            skipRosterFetch.current = "";
            return;
        }

        const fetchData = async () => {
            setIsFetchingData(true);
            try {
                const slotQuery = `&timeSlot=${timeSlot}`;
                const [studentsList, attRes] = await Promise.all([
                    fetchStudentList<RawStudent>(`classId=${selectedClassId}&limit=1000`),
                    fetch(
                        `/api/attendance/bulk?classId=${selectedClassId}&date=${selectedDate}${slotQuery}`
                    ),
                ]);

                const payload = attRes.ok ? await attRes.json() : null;
                const existingRecords: { studentId: string; status: string; reason?: string }[] = Array.isArray(payload)
                    ? payload
                    : Array.isArray(payload?.records)
                      ? payload.records
                      : [];
                if (payload && typeof payload === "object" && !Array.isArray(payload) && typeof payload.attendanceBySlot === "boolean") {
                    setAttendanceBySlot(payload.attendanceBySlot);
                }
                const built = buildRollCall(studentsList, existingRecords);

                setAttendanceData(built.records);
                setInitialAttendanceData(built.records);
                setCallRecorded(built.callRecorded);
                setOrderedStudentIds(built.orderedIds);
            } catch {
                toast({
                    title: "Erreur",
                    description: "Impossible de charger les données",
                    variant: "destructive",
                });
            } finally {
                setIsFetchingData(false);
            }
        };
        fetchData();
    }, [selectedClassId, selectedDate, timeSlot]);

    const handleStatusChange = (studentId: string, status: AttendanceStatus) => {
        setAttendanceData((prev) => ({
            ...prev,
            [studentId]: { ...prev[studentId], status },
        }));
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const records = Object.values(attendanceData).map((rec) => ({
                studentId: rec.studentId,
                status: rec.status,
                notes: rec.notes,
            }));

            const payload: AttendancePayload = {
                classId: selectedClassId,
                date: selectedDate,
                ...(attendanceBySlot ? { timeSlot } : { timeSlot: null }),
                records,
            };
            // OFF-01 : sans réseau, l'appel est gardé sur l'appareil et part au retour du réseau
            const keepOffline = async () => {
                const className = classes.find((c) => c.id === selectedClassId)?.name ?? "classe";
                await outbox.enqueue("attendance", `Appel ${className} du ${new Date(selectedDate).toLocaleDateString("fr-FR")}`, payload);
                setInitialAttendanceData(attendanceData);
                setCallRecorded(true);
                toast({
                    title: "Appel gardé sur cet appareil",
                    description: "Pas de réseau : il sera envoyé automatiquement dès le retour de la connexion. Ne vous déconnectez pas d'ici là.",
                });
            };
            if (typeof navigator !== "undefined" && !navigator.onLine) {
                await keepOffline();
                return;
            }
            let res: Response;
            try {
                res = await fetch("/api/attendance/bulk", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });
            } catch (error) {
                if (isNetworkError(error)) {
                    await keepOffline();
                    return;
                }
                throw error;
            }

            if (!res.ok) throw new Error("Erreur de sauvegarde");
            setInitialAttendanceData(attendanceData);
            setCallRecorded(true);
            toast({
                title: t("attendance.toasts.savedTitle"),
                description: t("attendance.toasts.savedDescription"),
                action: {
                    label: t("attendance.toasts.viewAnalytics"),
                    onClick: () => router.push("/dashboard/analytics"),
                },
            });
        } catch {
            toast({
                title: "Erreur",
                description: "Erreur lors de la sauvegarde",
                variant: "destructive",
            });
        } finally {
            setSaving(false);
        }
    };

    // Appel du jour pas encore enregistré : « tous présents » (état par défaut)
    // doit pouvoir être enregistré tel quel, sans modification préalable.
    const [callRecorded, setCallRecorded] = useState(initial?.callRecorded ?? false);

    const dirtyCount = useMemo(() => {
        return orderedStudentIds.reduce((acc, id) => {
            const current = attendanceData[id];
            const initial = initialAttendanceData[id];
            if (!current || !initial) return acc;
            if (
                current.status !== initial.status ||
                (current.notes || "") !== (initial.notes || "")
            ) {
                return acc + 1;
            }
            return acc;
        }, 0);
    }, [attendanceData, initialAttendanceData, orderedStudentIds]);

    const canSave = canSaveAttendanceCall(dirtyCount, callRecorded);

    const filteredIds = useMemo(
        () =>
            orderedStudentIds.filter((id) =>
                attendanceData[id]?.studentName
                    .toLowerCase()
                    .includes(searchQuery.toLowerCase())
            ),
        [orderedStudentIds, attendanceData, searchQuery]
    );

    const stats = useMemo(() => {
        const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
        Object.values(attendanceData).forEach((curr) => {
            counts[curr.status as AttendanceStatus] = (counts[curr.status as AttendanceStatus] || 0) + 1;
        });
        return counts;
    }, [attendanceData]);

    const totalCount = orderedStudentIds.length;

    const handleAllPresent = () => {
        const next = { ...attendanceData };
        Object.keys(next).forEach((id) => {
            next[id] = { ...next[id], status: "PRESENT" };
        });
        setAttendanceData(next);
    };

    return (
        <PageGuard
            permission={Permission.ATTENDANCE_READ}
            roles={["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STAFF"]}
        >
            <PageShell className="pb-32">
                {loadError ? (
                    <PageError error={loadError} message="Impossible de charger les présences." onRetry={() => void reloadPage()} />
                ) : null}

                <PageHeader
                    title="Feuille d'appel"
                    description={
                        isFocusMode
                            ? "Mode focus — marquage rapide P / R / E / A."
                            : "Saisissez les présences quotidiennes par classe et par date."
                    }
                    breadcrumbs={[
                        { label: "Tableau de bord", href: "/dashboard" },
                        { label: "Feuille d'appel" },
                    ]}
                    actions={
                        !isFocusMode ? (
                            <Button
                                variant="ghost"
                                size="sm"
                                icon="cards"
                                onClick={() => window.print()}
                            >
                                Imprimer
                            </Button>
                        ) : undefined
                    }
                />

                <OfflineOutboxNotice kind="attendance" />

                {canReviewJustifications && !isFocusMode ? <PendingJustifications /> : null}

                {/* Config card */}
                <Card padding={0}>
                    <div className="px-5 py-5">
                        <div
                            className="grid items-end gap-4"
                            style={{
                                gridTemplateColumns:
                                    "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                            }}
                        >
                            <FieldSelect
                                label="Classe"
                                value={selectedClassId}
                                onChange={setSelectedClassId}
                                placeholder="Choisir une classe…"
                                options={classes.map((c) => ({
                                    value: c.id,
                                    label: c.name,
                                }))}
                            />
                            <FieldDate
                                label="Date de l'appel"
                                value={selectedDate}
                                onChange={setSelectedDate}
                            />
                            {attendanceBySlot ? (
                                <FieldSelect
                                    label="Créneau"
                                    value={timeSlot}
                                    onChange={(value) =>
                                        setTimeSlot(value === "AFTERNOON" ? "AFTERNOON" : "MORNING")
                                    }
                                    placeholder="Matin ou après-midi…"
                                    options={[
                                        { value: "MORNING", label: "Matin" },
                                        { value: "AFTERNOON", label: "Après-midi" },
                                    ]}
                                />
                            ) : null}
                            <StatsStrip stats={stats} total={totalCount} />
                        </div>
                    </div>
                </Card>

                {!selectedClassId ? (
                    <PageEmpty
                        icon="check"
                        title="Sélectionnez une classe pour démarrer l'appel"
                        description="Choisissez la classe et la date, puis marquez les présences avec les boutons P / R / E / A (présent, retard, excusé, absent). Enregistrez l'appel via le bouton en bas de page."
                    />
                ) : null}

                {selectedClassId ? (
                    <Card padding={0}>
                        <div
                            className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3"
                            style={{ borderColor: "var(--eduflow-border-subtle)" }}
                        >
                            <div
                                className="flex h-9 items-center gap-2 px-3"
                                style={{
                                    width: "100%",
                                    maxWidth: 280,
                                    background: "var(--eduflow-surface-sunken)",
                                    border: "1px solid transparent",
                                    borderRadius: "var(--eduflow-radius-md)",
                                }}
                            >
                                <Icon
                                    name="search"
                                    size={14}
                                    color="var(--eduflow-text-tertiary)"
                                />
                                <input
                                    type="search"
                                    aria-label="Rechercher un élève dans la classe"
                                    placeholder="Rechercher un élève…"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="flex-1 bg-transparent outline-none"
                                    style={{
                                        border: 0,
                                        fontFamily: "inherit",
                                        fontSize: 13,
                                        color: "var(--eduflow-text-primary)",
                                    }}
                                />
                            </div>
                            {!isFocusMode && totalCount > 0 ? (
                                <Button
                                    variant="soft"
                                    size="sm"
                                    icon="check"
                                    onClick={handleAllPresent}
                                >
                                    Tous présents
                                </Button>
                            ) : null}
                        </div>

                        {dirtyCount > 0 ? (
                            <div
                                className="flex items-center gap-2 border-b px-5 py-2"
                                style={{
                                    background: "var(--brand-50)",
                                    borderColor: "var(--brand-100)",
                                    color: "var(--brand-800)",
                                    fontSize: 12,
                                    fontWeight: 600,
                                }}
                            >
                                <span
                                    style={{
                                        width: 8,
                                        height: 8,
                                        borderRadius: 4,
                                        background: "var(--brand-600)",
                                        animation: "eduflowPulse 1.4s ease-in-out infinite",
                                    }}
                                />
                                {dirtyCount} modification
                                {dirtyCount > 1 ? "s" : ""} non enregistrée
                                {dirtyCount > 1 ? "s" : ""}
                            </div>
                        ) : null}

                        {isFetchingData ? (
                            <PageLoading label="Chargement de la feuille d'appel…" />
                        ) : filteredIds.length === 0 ? (
                            <PageEmpty
                                icon="users"
                                title="Aucun élève à afficher"
                                description="Aucun élève ne correspond à la recherche, ou la classe ne contient pas encore d'inscriptions actives."
                            />
                        ) : (
                            <div className="overflow-x-auto">
                                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                                    {/* Mobile : en-tête masqué, chaque ligne se lit nom → statuts. */}
                                    <thead className="hidden md:table-header-group">
                                        <tr
                                            style={{
                                                background: "var(--eduflow-surface-sunken)",
                                                textAlign: "left",
                                            }}
                                        >
                                            <Th>Élève</Th>
                                            <Th width={200} center>
                                                Statut
                                            </Th>
                                            {!isFocusMode ? (
                                                <Th>Observations / Justificatifs</Th>
                                            ) : null}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredIds.map((id, idx) => {
                                            const rec = attendanceData[id];
                                            if (!rec) return null;
                                            const isDirty =
                                                rec.status !== initialAttendanceData[id]?.status ||
                                                rec.notes !== (initialAttendanceData[id]?.notes ?? "");
                                            const statusButtons = STATUS_BUTTONS.map((b) => (
                                                <StatusButton
                                                    key={b.key}
                                                    active={rec.status === b.key}
                                                    letter={b.letter}
                                                    label={b.label}
                                                    bg={b.bg}
                                                    glow={b.glow}
                                                    onClick={() => handleStatusChange(id, b.key)}
                                                    who={rec.studentName}
                                                />
                                            ));
                                            const observation = (
                                                <input
                                                    aria-label={`Observation pour ${rec.studentName}`}
                                                    value={rec.notes}
                                                    onChange={(e) =>
                                                        setAttendanceData((p) => ({
                                                            ...p,
                                                            [id]: {
                                                                ...p[id],
                                                                notes: e.target.value,
                                                            },
                                                        }))
                                                    }
                                                    placeholder="Justificatif…"
                                                    style={{
                                                        width: "100%",
                                                        height: 32,
                                                        padding: "0 10px",
                                                        border:
                                                            "1px solid var(--eduflow-border-default)",
                                                        borderRadius: 8,
                                                        background:
                                                            "var(--eduflow-surface-card)",
                                                        fontFamily: "inherit",
                                                        fontSize: 12,
                                                        color: "var(--eduflow-text-primary)",
                                                        outline: "none",
                                                    }}
                                                />
                                            );
                                            return (
                                                <tr
                                                    key={id}
                                                    style={{
                                                        borderTop:
                                                            "1px solid var(--eduflow-border-subtle)",
                                                        background: isDirty
                                                            ? "var(--brand-50)"
                                                            : "transparent",
                                                        transition:
                                                            "background var(--eduflow-motion-fast) var(--eduflow-ease-out)",
                                                    }}
                                                >
                                                    <td className="px-4 py-3 md:px-5" style={{ verticalAlign: "top" }}>
                                                        <div className="flex items-center gap-3">
                                                            <span
                                                                className="eduflow-mono"
                                                                style={{
                                                                    width: 24,
                                                                    fontSize: 12,
                                                                    color: "var(--eduflow-text-tertiary)",
                                                                    fontWeight: 600,
                                                                }}
                                                            >
                                                                {idx + 1}
                                                            </span>
                                                            <Avatar name={rec.studentName} size="sm" />
                                                            <div className="min-w-0">
                                                                <div
                                                                    style={{
                                                                        fontSize: 13,
                                                                        fontWeight: 600,
                                                                        color: "var(--eduflow-text-primary)",
                                                                    }}
                                                                >
                                                                    {rec.studentName}
                                                                </div>
                                                                <div
                                                                    className="eduflow-mono"
                                                                    style={{
                                                                        fontSize: 12,
                                                                        color: "var(--eduflow-text-tertiary)",
                                                                    }}
                                                                >
                                                                    {rec.matricule}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        {/* Mobile : statuts sous le nom (le tableau défilait à l'horizontale
                                                            et masquait le nom de l'élève qu'on venait de marquer). */}
                                                        <div className="mt-2 flex items-center gap-2 md:hidden">{statusButtons}</div>
                                                        {!isFocusMode && (rec.status !== "PRESENT" || rec.notes) ? (
                                                            <div className="mt-2 md:hidden">{observation}</div>
                                                        ) : null}
                                                    </td>
                                                    <td className="hidden md:table-cell" style={{ padding: "12px 20px" }}>
                                                        <div className="flex items-center justify-center gap-2">{statusButtons}</div>
                                                    </td>
                                                    {!isFocusMode ? (
                                                        <td className="hidden md:table-cell" style={{ padding: "12px 20px" }}>
                                                            {observation}
                                                        </td>
                                                    ) : null}
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                ) : null}

                {/* Sticky save bar — full-width pill, brand-tinted shadow */}
                {selectedClassId && filteredIds.length > 0 ? (
                    <div
                        className="fixed left-1/2 z-40 w-full max-w-md -translate-x-1/2 px-4"
                        style={{ bottom: "calc(1rem + var(--mobile-nav-h, 0px) + var(--consent-banner-h, 0px))", pointerEvents: saving ? "none" : "auto" }}
                    >
                        <button
                            type="button"
                            onClick={handleSave}
                            disabled={saving || !canSave}
                            className="touch-target flex w-full items-center justify-center gap-2"
                            style={{
                                height: 52,
                                padding: "0 24px",
                                border: 0,
                                borderRadius: "var(--eduflow-radius-pill)",
                                background:
                                    !canSave
                                        ? "var(--eduflow-neutral-300)"
                                        : "var(--brand-700)",
                                color: "var(--eduflow-text-on-brand)",
                                fontFamily: "inherit",
                                fontSize: 13,
                                fontWeight: 700,
                                cursor:
                                    saving || !canSave ? "not-allowed" : "pointer",
                                opacity: saving ? 0.7 : 1,
                                boxShadow:
                                    canSave
                                        ? "var(--eduflow-shadow-cta)"
                                        : "var(--eduflow-shadow-sm)",
                                transition:
                                    "all var(--eduflow-motion-fast) var(--eduflow-ease-out)",
                            }}
                        >
                            {saving ? (
                                <Spinner size={18} color="#fff" />
                            ) : (
                                <Icon name="check" size={18} />
                            )}
                            {dirtyCount > 0
                                ? t("common.saveWithCount", { count: dirtyCount })
                                : !callRecorded
                                  ? t("attendance.saveCall")
                                  : t("common.noChanges")}
                        </button>
                    </div>
                ) : null}
            </PageShell>
        </PageGuard>
    );
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function StatusButton({
    active,
    letter,
    label,
    bg,
    glow,
    onClick,
    who,
}: {
    active: boolean;
    letter: string;
    label: string;
    bg: string;
    glow: string;
    onClick: () => void;
    /** Nom de l'élève : sans lui, un lecteur d'écran entend « Absent » 30 fois. */
    who?: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={label}
            aria-label={who ? `${label} : ${who}` : label}
            aria-pressed={active}
            className="touch-target flex items-center justify-center"
            style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                border: active ? 0 : "1.5px solid var(--eduflow-border-default)",
                background: active ? bg : "transparent",
                color: active ? "#fff" : "var(--eduflow-text-tertiary)",
                fontFamily: "inherit",
                fontWeight: 700,
                fontSize: 14,
                cursor: "pointer",
                boxShadow: active ? glow : "none",
                transform: active ? "scale(1.06)" : "scale(1)",
                transition:
                    "transform var(--eduflow-motion-tap) var(--eduflow-ease-out), background var(--eduflow-motion-fast) var(--eduflow-ease-out), box-shadow var(--eduflow-motion-fast) var(--eduflow-ease-out)",
            }}
        >
            {letter}
        </button>
    );
}

function StatsStrip({
    stats,
    total,
}: {
    stats: { PRESENT: number; LATE: number; ABSENT: number; EXCUSED: number };
    total: number;
}) {
    const items: { key: AttendanceStatus; label: string; tone: "success" | "info" | "danger" | "warning" }[] = [
        { key: "PRESENT", label: "Présents", tone: "success" },
        { key: "LATE", label: "Retards", tone: "info" },
        { key: "EXCUSED", label: "Excusés", tone: "warning" },
        { key: "ABSENT", label: "Absents", tone: "danger" },
    ];
    return (
        <div
            className="grid items-center gap-2"
            style={{
                gridTemplateColumns: "repeat(4, 1fr)",
                background: "var(--eduflow-surface-sunken)",
                border: "1px solid var(--eduflow-border-subtle)",
                borderRadius: "var(--eduflow-radius-md)",
                padding: "8px 6px",
            }}
        >
            {items.map((item) => {
                const count = stats[item.key] ?? 0;
                const ratio = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                    <div key={item.key} className="px-2 text-center">
                        <div
                            style={{
                                fontSize: 12,
                                fontWeight: 700,
                                color: `var(--eduflow-${item.tone}-700)`,
                            }}
                        >
                            {item.label}
                        </div>
                        <div
                            className="eduflow-display eduflow-tabular"
                            style={{
                                fontSize: 22,
                                fontWeight: 700,
                                color: "var(--eduflow-text-primary)",
                                lineHeight: 1.05,
                            }}
                        >
                            {count}
                        </div>
                        <div
                            style={{
                                fontSize: 12,
                                color: "var(--eduflow-text-tertiary)",
                            }}
                        >
                            {total > 0 ? `${ratio}%` : "—"}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function FieldSelect({
    label,
    value,
    onChange,
    options,
    placeholder,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    options: { value: string; label: string }[];
    placeholder: string;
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
                    cursor: "pointer",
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

function FieldDate({
    label,
    value,
    onChange,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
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
            <div
                className="flex h-[38px] items-center gap-2 px-3"
                style={{
                    borderRadius: "var(--eduflow-radius-input)",
                    border: "1px solid var(--eduflow-border-default)",
                    background: "var(--eduflow-surface-card)",
                }}
            >
                <Icon name="calendar" size={14} color="var(--eduflow-text-tertiary)" />
                <input
                    aria-label={label}
                    type="date"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    className="flex-1 bg-transparent outline-none"
                    style={{
                        border: 0,
                        fontFamily: "inherit",
                        fontSize: 13,
                        color: "var(--eduflow-text-primary)",
                    }}
                />
            </div>
        </label>
    );
}

function Th({
    children,
    width,
    center,
}: {
    children: React.ReactNode;
    width?: number;
    center?: boolean;
}) {
    return (
        <th
            style={{
                padding: "10px 20px",
                fontSize: 12,
                fontWeight: 700,
                color: "var(--eduflow-text-tertiary)",
                textAlign: center ? "center" : "left",
                width,
            }}
        >
            {children}
        </th>
    );
}

