import { SWRConfig } from "swr";

import { auth } from "@/lib/auth";
import { preloadFinanceDashboard } from "@/lib/perf/preload-screens";
import FinanceScreen from "./finance-screen";

export const dynamic = "force-dynamic";

/** Indicateurs financiers déjà dans le HTML (PERF-01). */
export default async function FinancePage() {
    const session = await auth();
    const preloaded = await preloadFinanceDashboard(session);
    return (
        <SWRConfig value={{ fallback: preloaded ? { [preloaded.key]: preloaded.data } : {} }}>
            <FinanceScreen />
        </SWRConfig>
    );
}
