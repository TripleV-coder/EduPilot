// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PhoneVerificationCard } from "@/components/auth/PhoneVerificationCard";

function mockFetch(responses: Array<{ status: number; body: Record<string, unknown> }>) {
  const queue = [...responses];
  vi.stubGlobal("fetch", vi.fn(async () => {
    const next = queue.shift() ?? { status: 200, body: {} };
    return new Response(JSON.stringify(next.body), { status: next.status });
  }));
}

describe("PhoneVerificationCard", () => {
  afterEach(() => cleanup());

  it("numéro vérifié : l'état est affiché, aucune action proposée", () => {
    render(<PhoneVerificationCard savedPhone="0197000000" hasUnsavedChange={false} verifiedAt="2026-12-07T10:00:00Z" onVerified={vi.fn()} />);
    expect(screen.getByText(/Numéro vérifié/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Vérifier ce numéro/ })).toBeNull();
  });

  it("numéro modifié mais pas enregistré : la vérification est suspendue", () => {
    render(<PhoneVerificationCard savedPhone="0197000000" hasUnsavedChange verifiedAt="2026-12-07T10:00:00Z" onVerified={vi.fn()} />);
    expect(screen.getByText(/Numéro non vérifié/)).toBeInTheDocument();
    expect(screen.getByText(/Enregistrez d'abord/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Vérifier ce numéro/ })).toBeDisabled();
  });

  it("envoi du code puis confirmation : le profil est rafraîchi", async () => {
    const onVerified = vi.fn();
    mockFetch([{ status: 200, body: { success: true } }, { status: 200, body: { success: true } }]);
    render(<PhoneVerificationCard savedPhone="0197000000" hasUnsavedChange={false} verifiedAt={null} onVerified={onVerified} />);

    fireEvent.click(screen.getByRole("button", { name: /Vérifier ce numéro/ }));
    const input = await screen.findByLabelText("Code reçu");
    fireEvent.change(input, { target: { value: "12ab3456" } });
    expect(input).toHaveValue("123456");
    fireEvent.click(screen.getByRole("button", { name: /Confirmer le code/ }));

    await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual([
      "/api/user/phone-verification/request",
      "/api/user/phone-verification/confirm",
    ]);
  });

  it("numéro déjà vérifié ailleurs : le refus du serveur est affiché", async () => {
    mockFetch([{ status: 409, body: { error: "Ce numéro est déjà vérifié sur un autre compte." } }]);
    render(<PhoneVerificationCard savedPhone="0197000000" hasUnsavedChange={false} verifiedAt={null} onVerified={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Vérifier ce numéro/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("déjà vérifié sur un autre compte");
  });

  it("code incorrect : message du serveur, la saisie reste ouverte", async () => {
    mockFetch([{ status: 200, body: {} }, { status: 400, body: { error: "Code incorrect. Vérifiez le message reçu et réessayez." } }]);
    const onVerified = vi.fn();
    render(<PhoneVerificationCard savedPhone="0197000000" hasUnsavedChange={false} verifiedAt={null} onVerified={onVerified} />);
    fireEvent.click(screen.getByRole("button", { name: /Vérifier ce numéro/ }));
    fireEvent.change(await screen.findByLabelText("Code reçu"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirmer le code/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Code incorrect");
    expect(onVerified).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Code reçu")).toBeInTheDocument();
  });
});
