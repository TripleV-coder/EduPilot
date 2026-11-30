/**
 * PERF-01 — le premier contenu utile des écrans lourds doit être dans le HTML,
 * pas après la session client puis un second aller-retour. Ces fonctions sont
 * pures : le serveur et le client s'en servent pour viser exactement la même clé.
 */

export function cursorPageKey(baseUrl: string, limit: number, cursor: string | null = null): string {
    const url = new URL(baseUrl, "http://placeholder.local");
    url.searchParams.set("limit", String(limit));
    if (cursor) url.searchParams.set("cursor", cursor);
    else url.searchParams.delete("cursor");
    return `${url.pathname}${url.search}`;
}

/** Même construction que le tableau de bord finance (année et période « ALL » omises). */
export function financeDashboardKey(
    schoolId: string,
    academicYearId = "ALL",
    periodId = "ALL",
): string {
    const params = new URLSearchParams();
    params.set("schoolId", schoolId);
    if (academicYearId !== "ALL") params.set("academicYearId", academicYearId);
    if (periodId !== "ALL") params.set("periodId", periodId);
    return `/api/finance/dashboard?${params.toString()}`;
}

export function classesListKey(role: string | undefined): string {
    return role === "TEACHER" ? "/api/classes?mine=1" : "/api/classes";
}

/** Tableau, `{ data }` ou `{ classes }` — les trois formes renvoyées par les listes. */
export function asList<T extends { id: string }>(payload: unknown): T[] {
    const rows = Array.isArray(payload)
        ? payload
        : payload && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
            ? (payload as { data: unknown[] }).data
            : payload && typeof payload === "object" && Array.isArray((payload as { classes?: unknown }).classes)
                ? (payload as { classes: unknown[] }).classes
                : [];
    return rows.filter(
        (row): row is T =>
            !!row && typeof row === "object" && typeof (row as { id?: unknown }).id === "string",
    );
}

/** Classe demandée dans l'adresse, sinon la seule classe de la personne. */
export function chosenClassId(
    classes: readonly { id: string }[],
    requested: string | undefined,
): string {
    if (requested && classes.some((c) => c.id === requested)) return requested;
    if (classes.length === 1) return classes[0].id;
    return "";
}

export function defaultPeriodId(
    periods: readonly { id: string; startDate?: string; endDate?: string }[],
    now = Date.now(),
): string {
    const current = periods.find((p) => {
        if (!p.startDate || !p.endDate) return false;
        const start = new Date(p.startDate).getTime();
        const end = new Date(p.endDate).getTime();
        return start <= now && now <= end;
    });
    return current?.id ?? "";
}

export interface RollStudent {
    id: string;
    matricule?: string;
    user?: { firstName?: string | null; lastName?: string | null } | null;
}

export interface RollRecord {
    studentId: string;
    studentName: string;
    matricule: string;
    status: "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";
    notes: string;
}

const ROLL_STATUS = new Set(["PRESENT", "LATE", "ABSENT", "EXCUSED"]);

export function buildRollCall(
    students: readonly RollStudent[],
    existing: readonly { studentId?: string; status?: string; reason?: string | null }[],
): { records: Record<string, RollRecord>; orderedIds: string[]; callRecorded: boolean } {
    const records: Record<string, RollRecord> = {};
    const orderedIds: string[] = [];
    for (const stu of students) {
        orderedIds.push(stu.id);
        const found = existing.find((r) => r.studentId === stu.id);
        const status = found?.status && ROLL_STATUS.has(found.status) ? found.status : "PRESENT";
        const fullName = `${stu.user?.lastName || ""} ${stu.user?.firstName || ""}`.trim();
        records[stu.id] = {
            studentId: stu.id,
            studentName: fullName || "Inconnu",
            matricule: stu.matricule ?? `00${stu.id.slice(-4).toUpperCase()}`,
            status: status as RollRecord["status"],
            notes: found?.reason ?? "",
        };
    }
    return { records, orderedIds, callRecorded: existing.length > 0 };
}

export interface GradeEntryBootstrap {
    classes: { id: string; name: string }[];
    periods: { id: string; name: string; startDate?: string; endDate?: string }[];
    evalTypes: { id: string; name: string }[];
    selectedClassId: string;
    classSubjects: { id: string; subject?: { name: string } }[];
    students: { id: string; matricule?: string; user?: { firstName?: string; lastName?: string } }[];
    selectedSubjectId: string;
    /** L'effectif de la classe choisie a été lu : ne pas le recharger au premier affichage. */
    rosterReady: boolean;
}

export interface RollCallInitial {
    classes: { id: string; name: string }[];
    selectedClassId: string;
    date: string;
    records: Record<string, RollRecord>;
    orderedIds: string[];
    callRecorded: boolean;
    rosterReady: boolean;
}
