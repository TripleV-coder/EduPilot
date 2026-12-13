import { SWRConfig } from "swr";

import { preloadStudentsList } from "@/lib/perf/preload-screens";
import StudentsScreen from "./students-screen";

export const dynamic = "force-dynamic";

/** Première page d'élèves déjà dans le HTML (PERF-01). */
export default async function StudentsPage() {
    const preloaded = await preloadStudentsList();
    return (
        <SWRConfig value={{ fallback: preloaded ? { [preloaded.key]: preloaded.data } : {} }}>
            <StudentsScreen />
        </SWRConfig>
    );
}
