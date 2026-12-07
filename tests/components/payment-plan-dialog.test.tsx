// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PaymentPlanDialog } from "@/components/students/payment-plan-dialog";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("Échelonner les frais (0b)", () => {
    it("montre les tranches entières qui tombent juste, puis crée l'échéancier", async () => {
        const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "p1" }), { status: 201 }));
        const onCreated = vi.fn();
        render(<PaymentPlanDialog studentId="s1" feeId="f1" feeName="Scolarité" billed={100000} onCreated={onCreated} />);
        fireEvent.click(screen.getByRole("button", { name: "Échelonner" }));
        const list = await screen.findByRole("list", { name: "Aperçu des échéances" });
        const amounts = Array.from(list.querySelectorAll("li span.font-semibold")).map((el) => Number((el.textContent ?? "").replace(/\D/g, "")));
        expect(amounts).toHaveLength(3);
        const sum = amounts.reduce((acc, n) => acc + n, 0);
        expect(sum).toBe(100000);
        fireEvent.click(screen.getByRole("button", { name: "Créer l'échéancier" }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
        expect(body).toMatchObject({ studentId: "s1", feeId: "f1", installments: 3 });
    });

    it("refuse d'échelonner un frais entièrement couvert par les bourses", async () => {
        render(<PaymentPlanDialog studentId="s1" feeId="f1" feeName="Scolarité" billed={0} onCreated={vi.fn()} />);
        fireEvent.click(screen.getByRole("button", { name: "Échelonner" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("entièrement couvert par les bourses");
        expect(screen.getByRole("button", { name: "Créer l'échéancier" })).toBeDisabled();
    });
});
