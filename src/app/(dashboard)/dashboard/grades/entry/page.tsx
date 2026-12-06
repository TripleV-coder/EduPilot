import { auth } from "@/lib/auth";
import { preloadGradeEntry } from "@/lib/perf/preload-screens";
import GradesEntryScreen from "./entry-screen";

export const dynamic = "force-dynamic";

/** Grille de saisie déjà dans le HTML (PERF-01). */
export default async function GradesEntryPage({
    searchParams,
}: {
    searchParams: Promise<{ classId?: string | string[]; classSubjectId?: string | string[] }>;
}) {
    const query = await searchParams;
    const classId = Array.isArray(query.classId) ? query.classId[0] : query.classId;
    const classSubjectId = Array.isArray(query.classSubjectId) ? query.classSubjectId[0] : query.classSubjectId;
    const session = await auth();
    const initial = await preloadGradeEntry(session, { classId, classSubjectId });
    return <GradesEntryScreen initial={initial} />;
}
