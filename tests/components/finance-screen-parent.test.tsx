// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

/**
 * « Paiements » du menu parent ouvre /dashboard/finance. La vue du parent était rendue
 * derrière la garde de la gestion (rôles de direction et FINANCE_READ) : le parent voyait
 * « Accès refusé » (relevé par le contrôle des écrans de la démonstration, phase 07).
 * Le parent a sa vue ; aucun tableau de bord de l'établissement n'est demandé pour lui ;
 * un élève reste refusé.
 */
const session = vi.hoisted(() => ({ role: "PARENT" }));
vi.mock("next-auth/react", () => ({
    useSession: () => ({ data: { user: { id: "u", role: session.role, roles: [] } }, status: "authenticated" }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/dashboard/finance", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/providers/school-provider", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/components/dashboard/finance/parent-finance-view", () => ({
    ParentFinanceView: () => <h1>Scolarité et paiements de mes enfants</h1>,
}));

import FinanceScreen from "@/app/(dashboard)/dashboard/finance/finance-screen";

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "indisponible" }), { status: 503, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    session.role = "PARENT";
});

describe("Écran Finances ouvert par un parent", () => {
    it("affiche la vue du parent, pas « Accès refusé »", async () => {
        render(<FinanceScreen />);
        expect(await screen.findByText("Scolarité et paiements de mes enfants")).toBeInTheDocument();
        expect(screen.queryByText("Accès refusé")).not.toBeInTheDocument();
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/api/finance/dashboard")).length).toBe(0);
    });

    it("un élève reste refusé, sans appel d'API", async () => {
        session.role = "STUDENT";
        render(<FinanceScreen />);
        expect(await screen.findByText("Accès refusé")).toBeInTheDocument();
        expect(screen.queryByText("Scolarité et paiements de mes enfants")).not.toBeInTheDocument();
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/api/")).length).toBe(0);
    });
});
