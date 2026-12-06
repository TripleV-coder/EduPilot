// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

const { pushMock, signInMock } = vi.hoisted(() => ({ pushMock: vi.fn(), signInMock: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock, refresh: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ signIn: signInMock }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PhoneLoginForm } from "@/components/auth/PhoneLoginForm";

function mockRequest(status: number, body: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

async function reachCodeStep() {
  mockRequest(200, { success: true, message: "ok" });
  fireEvent.change(screen.getByLabelText("Numéro de téléphone"), { target: { value: "0197000000" } });
  fireEvent.click(screen.getByRole("button", { name: /Recevoir un code/ }));
  await screen.findByLabelText("Code reçu");
}

describe("PhoneLoginForm", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("refuse un numéro vide sans appeler le serveur", async () => {
    mockRequest(200, {});
    render(<PhoneLoginForm destination="/dashboard" />);
    fireEvent.click(screen.getByRole("button", { name: /Recevoir un code/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Saisissez votre numéro");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("affiche l'erreur du serveur (limite de débit)", async () => {
    mockRequest(429, { error: "Trop de demandes de code. Réessayez dans quelques minutes." });
    render(<PhoneLoginForm destination="/dashboard" />);
    fireEvent.change(screen.getByLabelText("Numéro de téléphone"), { target: { value: "0197000000" } });
    fireEvent.click(screen.getByRole("button", { name: /Recevoir un code/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Trop de demandes");
  });

  it("code correct : ouvre la page demandée", async () => {
    render(<PhoneLoginForm destination="/dashboard/parent" />);
    await reachCodeStep();
    signInMock.mockResolvedValue({ error: null });
    fireEvent.change(screen.getByLabelText("Code reçu"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Se connecter/ }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard/parent"));
    expect(signInMock).toHaveBeenCalledWith("phone-code", expect.objectContaining({ phone: "0197000000", code: "123456", redirect: false }));
  });

  it("code expiré : message clair, saisie bloquée, nouveau code proposé", async () => {
    render(<PhoneLoginForm destination="/dashboard" />);
    await reachCodeStep();
    signInMock.mockResolvedValue({ error: "CredentialsSignin", code: "code_expired" });
    fireEvent.change(screen.getByLabelText("Code reçu"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Se connecter/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("expiré");
    expect(screen.getByLabelText("Code reçu")).toBeDisabled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("trop d'essais : message dédié", async () => {
    render(<PhoneLoginForm destination="/dashboard" />);
    await reachCodeStep();
    signInMock.mockResolvedValue({ error: "CredentialsSignin", code: "too_many_attempts" });
    fireEvent.change(screen.getByLabelText("Code reçu"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Se connecter/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Trop d'essais");
  });

  it("code faux : message, la saisie reste possible", async () => {
    render(<PhoneLoginForm destination="/dashboard" />);
    await reachCodeStep();
    signInMock.mockResolvedValue({ error: "CredentialsSignin", code: "invalid_code" });
    fireEvent.change(screen.getByLabelText("Code reçu"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Se connecter/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Code incorrect");
    expect(screen.getByLabelText("Code reçu")).not.toBeDisabled();
  });
});
