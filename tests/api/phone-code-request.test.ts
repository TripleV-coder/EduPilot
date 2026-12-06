import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeRequest } from "./test-helpers";

const { requestLoginCodeMock } = vi.hoisted(() => ({ requestLoginCodeMock: vi.fn() }));

vi.mock("@/lib/auth/phone-login", () => ({
  CODE_TTL_MS: 600_000,
  requestLoginCode: requestLoginCodeMock,
}));

import { POST } from "@/app/api/auth/phone-code/request/route";

const call = (body: unknown) =>
  POST(makeRequest("http://localhost:3000/api/auth/phone-code/request", { method: "POST", body: body as Record<string, unknown> }));

describe("POST /api/auth/phone-code/request", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestLoginCodeMock.mockResolvedValue({ status: "accepted" });
  });

  it("répond 200 avec un message qui ne dit rien de l'existence du compte", async () => {
    const response = await call({ phone: "+229 01 97 00 00 00" });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: "Si ce numéro correspond à un compte parent ou élève, un code vient d'être envoyé.",
      expiresInSeconds: 600,
    });
    expect(requestLoginCodeMock).toHaveBeenCalledWith(expect.objectContaining({ phone: "+229 01 97 00 00 00" }));
  });

  it("répond 400 sans appeler le service quand le numéro manque ou n'est pas un texte", async () => {
    expect((await call({})).status).toBe(400);
    expect((await call({ phone: 12345678 })).status).toBe(400);
    expect((await call({ phone: "" })).status).toBe(400);
    expect(requestLoginCodeMock).not.toHaveBeenCalled();
  });

  it("répond 400 pour un numéro mal formé", async () => {
    requestLoginCodeMock.mockResolvedValue({ status: "invalid_phone" });
    const response = await call({ phone: "abcdefg" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("Numéro invalide");
  });

  it("répond 503 quand les compteurs partagés sont indisponibles : aucun envoi sans limite fiable", async () => {
    requestLoginCodeMock.mockResolvedValue({ status: "unavailable" });
    const response = await call({ phone: "0197000000" });
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("30");
  });

  it("répond 429 avec Retry-After quand la limite est atteinte", async () => {
    requestLoginCodeMock.mockResolvedValue({ status: "rate_limited", reset: new Date(Date.now() + 120_000) });
    const response = await call({ phone: "0197000000" });
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(100);
    expect((await response.json()).error).toContain("Trop de demandes");
  });
});
