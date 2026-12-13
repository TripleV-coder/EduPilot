// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

/**
 * Pages propres à une école : rien n'est affiché pendant un changement d'école. Le choix d'école par le
 * super-administrateur a été retiré (SEC-04 tranche B : il n'ouvre plus ces pages, le proxy le renvoie
 * vers sa console).
 */
const state = vi.hoisted(() => ({
    role: "SUPER_ADMIN" as string,
    schoolId: null as string | null,
    switching: false,
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { role: state.role } } }) }));
vi.mock("@/components/providers/school-provider", () => ({
    useSchool: () => ({
        schoolId: state.schoolId,
        isSwitchingSchool: state.switching,
        accessibleSchools: [{ id: "a", name: "École Alpha", code: "A", isActive: true }],
        setActiveSchoolId: vi.fn(),
    }),
}));

import { FinanceSchoolGate } from "@/components/finance/finance-school-gate";

const page = <FinanceSchoolGate><p>Chiffres de l&apos;école</p></FinanceSchoolGate>;

afterEach(() => {
    cleanup();
    Object.assign(state, { role: "SUPER_ADMIN", schoolId: null, switching: false });
});

describe("FinanceSchoolGate", () => {


    it("changement d'école en cours : les chiffres de l'école quittée disparaissent", () => {
        Object.assign(state, { schoolId: "a", switching: true });
        render(page);
        expect(screen.getByRole("status")).toHaveTextContent("Changement d'établissement");
        expect(screen.queryByText("Chiffres de l'école")).not.toBeInTheDocument();
    });

    it("école active : la page s'affiche", () => {
        state.schoolId = "a";
        render(page);
        expect(screen.getByText("Chiffres de l'école")).toBeInTheDocument();
    });

    it("comptable (école active) : la page s'affiche comme avant", () => {
        Object.assign(state, { role: "ACCOUNTANT", schoolId: "a" });
        render(page);
        expect(screen.getByText("Chiffres de l'école")).toBeInTheDocument();
    });
});

