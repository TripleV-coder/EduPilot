import { describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

/**
 * La connexion par téléphone passe par la même limite d'ÉCHECS que le mot de
 * passe (audit H4) : 10 par numéro et par adresse, puis 429 sans même
 * vérifier le code. Une connexion réussie rend l'unité consommée.
 */
const { authPostMock } = vi.hoisted(() => ({ authPostMock: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  GET: vi.fn(),
  POST: (...args: unknown[]) => authPostMock(...args),
}));

import { POST } from "@/app/api/auth/[...nextauth]/route";

const TOKEN = "f".repeat(64);
let counter = 0;
const freshIp = () => `203.0.113.${++counter}`;

function phoneRequest(ip: string, phone: string): NextRequest {
  return new Request("http://localhost:3000/api/auth/callback/phone-code", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-auth-return-redirect": "1",
      "x-forwarded-for": ip,
      "x-edupilot-peer-token": TOKEN,
    },
    body: new URLSearchParams({ phone, code: "000000" }).toString(),
  }) as unknown as NextRequest;
}

describe("limite d'échecs de la connexion par téléphone", () => {
  it("refuse en 429 après 10 échecs sur un numéro, quelle que soit son écriture", async () => {
    authPostMock.mockImplementation(async () => Response.json({ url: "http://localhost:3000/login?error=CredentialsSignin&code=invalid_code" }));
    const ip = freshIp();
    const writings = ["0197000000", "+229 01 97 00 00 00", "97000000", "00229 0197000000", "0197 00 00 00"];
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await POST(phoneRequest(ip, writings[i % writings.length]))).status);

    expect(statuses.slice(0, 10).every((status) => status !== 429)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    expect(authPostMock).toHaveBeenCalledTimes(10);
  });

  it("une connexion réussie ne consomme pas la limite", async () => {
    authPostMock.mockClear();
    authPostMock.mockImplementation(async () => {
      const headers = new Headers({ "content-type": "application/json" });
      headers.append("set-cookie", "authjs.session-token=eyJ; Path=/; HttpOnly");
      return new Response(JSON.stringify({ url: "http://localhost:3000/dashboard" }), { headers });
    });
    const ip = freshIp();
    for (let i = 0; i < 15; i++) expect((await POST(phoneRequest(ip, "0197111111"))).status).not.toBe(429);
  });
});
