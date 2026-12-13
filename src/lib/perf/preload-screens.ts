import { NextRequest } from "next/server";
import type { Session } from "next-auth";

import { GET as getStudents } from "@/app/api/students/route";
import { GET as getClasses } from "@/app/api/classes/route";
import { GET as getFinanceDashboard } from "@/app/api/finance/dashboard/route";
import { GET as getPeriods } from "@/app/api/periods/route";
import { GET as getEvaluationTypes } from "@/app/api/evaluation-types/route";
import { GET as getMySubjects } from "@/app/api/me/subjects/route";
import { GET as getClassSubjects } from "@/app/api/class-subjects/route";
import { GET as getAttendanceBulk } from "@/app/api/attendance/bulk/route";
import { roleSatisfies } from "@/lib/rbac/permissions";
import {
    asList,
    buildRollCall,
    chosenClassId,
    classesListKey,
    cursorPageKey,
    financeDashboardKey,
    type GradeEntryBootstrap,
    type RollCallInitial,
} from "@/lib/perf/first-paint";

/**
 * Appel en processus du gestionnaire de route, pendant le rendu de la page.
 * Le comptage de débit a déjà eu lieu sur la requête de page (proxy) : on ne
 * le refait pas. `auth()` lit les cookies de cette même requête.
 */
function internalGet(path: string): NextRequest {
    return new NextRequest(new URL(path, "http://127.0.0.1"), {
        headers: { "x-edupilot-edge-rl": "1" },
    });
}

async function readJson(
    load: (request: NextRequest) => Promise<Response>,
    path: string,
): Promise<unknown | null> {
    try {
        const response = await load(internalGet(path));
        if (!response.ok) return null;
        return await response.json();
    } catch {
        return null;
    }
}

const STUDENTS_PAGE_SIZE = 30;

/** Clé SWR de la première page élèves, et charge utile déjà lue. */
export async function preloadStudentsList(): Promise<{ key: string; data: unknown } | null> {
    const key = cursorPageKey("/api/students?", STUDENTS_PAGE_SIZE);
    const data = await readJson(getStudents, key);
    if (!data || typeof data !== "object") return null;
    return { key, data };
}

export async function preloadFinanceDashboard(
    session: Session | null,
): Promise<{ key: string; data: unknown } | null> {
    const role = session?.user?.role;
    const schoolId = session?.user?.schoolId;
    if (!schoolId || !roleSatisfies(role, ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"])) {
        return null;
    }
    const key = financeDashboardKey(schoolId);
    const data = await readJson(getFinanceDashboard, key);
    if (!data || typeof data !== "object" || !("summary" in data)) return null;
    return { key, data };
}

export async function preloadRollCall(
    session: Session | null,
    requestedClassId: string | undefined,
): Promise<RollCallInitial | null> {
    const role = session?.user?.role;
    if (!roleSatisfies(role, ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STAFF"])) {
        return null;
    }
    const date = new Date().toISOString().slice(0, 10);
    const classesPayload = await readJson(getClasses, classesListKey(role));
    const classes = asList<{ id: string; name: string }>(classesPayload).map((c) => ({
        id: c.id,
        name: c.name,
    }));
    const selectedClassId = chosenClassId(classes, requestedClassId);
    if (!selectedClassId) {
        return {
            classes,
            selectedClassId: "",
            date,
            records: {},
            orderedIds: [],
            callRecorded: false,
            rosterReady: false,
        };
    }
    const [studentsPayload, attendancePayload] = await Promise.all([
        readJson(getStudents, `/api/students?classId=${selectedClassId}&limit=1000`),
        readJson(getAttendanceBulk, `/api/attendance/bulk?classId=${selectedClassId}&date=${date}`),
    ]);
    if (!studentsPayload) {
        return {
            classes,
            selectedClassId,
            date,
            records: {},
            orderedIds: [],
            callRecorded: false,
            rosterReady: false,
        };
    }
    const students = asList<{
        id: string;
        matricule?: string;
        user?: { firstName?: string | null; lastName?: string | null } | null;
    }>(studentsPayload);
    const attendanceBody = attendancePayload as
        | { studentId?: string; status?: string; reason?: string | null }[]
        | { records?: { studentId?: string; status?: string; reason?: string | null }[] }
        | null;
    const existing = Array.isArray(attendanceBody)
        ? attendanceBody
        : Array.isArray(attendanceBody?.records)
          ? attendanceBody.records
          : [];
    const built = buildRollCall(students, existing);
    return {
        classes,
        selectedClassId,
        date,
        records: built.records,
        orderedIds: built.orderedIds,
        callRecorded: built.callRecorded,
        rosterReady: true,
    };
}

export async function preloadGradeEntry(
    session: Session | null,
    requested: { classId?: string; classSubjectId?: string },
): Promise<GradeEntryBootstrap | null> {
    const role = session?.user?.role;
    if (!roleSatisfies(role, ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER"])) return null;

    const [classesPayload, periodsPayload, typesPayload, minePayload] = await Promise.all([
        readJson(getClasses, "/api/classes"),
        readJson(getPeriods, "/api/periods"),
        readJson(getEvaluationTypes, "/api/evaluation-types"),
        role === "TEACHER" ? readJson(getMySubjects, "/api/me/subjects") : Promise.resolve(null),
    ]);
    if (!classesPayload && !periodsPayload && !typesPayload) return null;

    let classes = asList<{ id: string; name: string }>(classesPayload).map((c) => ({
        id: c.id,
        name: typeof c.name === "string" ? c.name : c.id,
    }));
    if (role === "TEACHER" && minePayload) {
        const classIds = new Set(
            asList<{ id: string; classId?: string }>(minePayload)
                .map((row) => row.classId)
                .filter((id): id is string => typeof id === "string" && id.length > 0),
        );
        classes = classes.filter((c) => classIds.has(c.id));
    }
    const periods = asList<{ id: string; name: string; startDate?: string; endDate?: string }>(
        periodsPayload,
    ).map((p) => ({
        id: p.id,
        name: typeof p.name === "string" ? p.name : p.id,
        startDate: typeof p.startDate === "string" ? p.startDate : undefined,
        endDate: typeof p.endDate === "string" ? p.endDate : undefined,
    }));
    const evalTypes = asList<{ id: string; name: string }>(typesPayload).map((t) => ({
        id: t.id,
        name: typeof t.name === "string" ? t.name : t.id,
    }));

    const selectedClassId = chosenClassId(classes, requested.classId);
    let classSubjects: GradeEntryBootstrap["classSubjects"] = [];
    let students: GradeEntryBootstrap["students"] = [];
    let rosterReady = false;
    if (selectedClassId) {
        const [subjectsPayload, studentsPayload] = await Promise.all([
            readJson(getClassSubjects, `/api/class-subjects?classId=${selectedClassId}`),
            readJson(getStudents, `/api/students?classId=${selectedClassId}&limit=1000`),
        ]);
        if (subjectsPayload && studentsPayload) {
            classSubjects = asList<GradeEntryBootstrap["classSubjects"][number]>(subjectsPayload);
            students = asList<GradeEntryBootstrap["students"][number]>(studentsPayload);
            rosterReady = true;
        }
    }
    const selectedSubjectId =
        requested.classSubjectId && classSubjects.some((s) => s.id === requested.classSubjectId)
            ? requested.classSubjectId
            : classSubjects.length === 1
                ? classSubjects[0].id
                : "";

    return {
        classes,
        periods,
        evalTypes,
        selectedClassId,
        classSubjects,
        students,
        selectedSubjectId,
        rosterReady,
    };
}
