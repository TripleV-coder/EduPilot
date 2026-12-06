// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { SWRConfig } from "swr";

/**
 * Quand l'écran affiche des données gardées sur l'appareil (bandeau visible),
 * « Payer » est désactivé et explique pourquoi : le serveur décide du montant
 * payable, une copie périmée ne doit jamais servir à initier un paiement.
 */
const served = { value: null as number | null };
vi.mock("@/lib/offline/runtime", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/offline/runtime")>()),
    getServedSnapshot: () => served.value,
}));
vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams("enfant=s1"),
    useRouter: () => ({ replace: vi.fn() }),
    usePathname: () => "/dashboard/finance",
}));

import { ParentFinanceView } from "@/components/dashboard/finance/parent-finance-view";

const child = { studentId: "s1", firstName: "Awa", lastName: "Kora", schoolId: "A", schoolName: "École A", className: "CM1 — A", academicYearName: "2026-2027", remaining: 80000, reserved: 0 };
const detail = {
    child: { ...child, matricule: "M1" },
    totals: { billed: 90000, settled: 10000, reserved: 0, remaining: 80000, available: 80000 },
    fees: [
        {
            feeId: "fee1", name: "Scolarité", description: null, dueDate: null, isRequired: true,
            billed: 90000, settled: 10000, reserved: 0, remaining: 80000, available: 80000, installments: null,
            options: { nextInstallment: null, fullBalance: 80000, maxAmount: 80000, blockedByPending: false },
        },
    ],
    payments: [],
    online: { available: true, message: "Paiement en ligne disponible." },
};
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    served.value = null;
});

function view() {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url === "/api/finance/my-children" ? json({ children: [child] }) : json(detail))));
    return render(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
            <ParentFinanceView />
        </SWRConfig>,
    );
}

describe("Payer avec des données gardées", () => {
    it("désactive « Payer » et explique, tant que des données gardées sont affichées", async () => {
        served.value = Date.UTC(2026, 11, 6, 8, 5);
        view();
        const pay = await screen.findByRole("button", { name: /^Payer/ });
        expect(pay).toBeDisabled();
        expect(screen.getAllByText("Paiement possible une fois la connexion revenue").length).toBeGreaterThan(0);
    });

    it("« Payer » reste actif avec des données fraîches, sans message", async () => {
        view();
        const pay = await screen.findByRole("button", { name: /^Payer/ });
        expect(pay).toBeEnabled();
        expect(screen.queryByText("Paiement possible une fois la connexion revenue")).toBeNull();
    });
});
