import { auth } from "@/lib/auth";
import { preloadRollCall } from "@/lib/perf/preload-screens";
import AttendanceScreen from "./attendance-screen";

export const dynamic = "force-dynamic";

/** Feuille d'appel déjà dans le HTML quand la classe est connue (PERF-01). */
export default async function AttendancePage({
    searchParams,
}: {
    searchParams: Promise<{ classId?: string | string[] }>;
}) {
    const query = await searchParams;
    const classId = Array.isArray(query.classId) ? query.classId[0] : query.classId;
    const session = await auth();
    const initial = await preloadRollCall(session, classId);
    return <AttendanceScreen initial={initial} />;
}
