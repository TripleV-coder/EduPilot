import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import type { JWT } from "next-auth/jwt";
import type { UserRole } from "@prisma/client";
import prisma from "./owner-db";
import { callRoute, createSchool, uniqueCode } from "./helpers";

vi.mock("@/lib/notifications/family-channel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/notifications/family-channel")>();
  return { ...actual, queueFamilyMessages: vi.fn(async () => ({ whatsapp: 1, sms: 0, skipped: 0 })) };
});

import { queueFamilyMessages } from "@/lib/notifications/family-channel";
import { authConfig, authorizePhoneCode } from "@/lib/auth/config";
import { MAX_CODE_ATTEMPTS, hashLoginCode, requestLoginCode, PHONE_CODE_PER_IP_LIMIT } from "@/lib/auth/phone-login";
import { POST as requestCode } from "@/app/api/auth/phone-code/request/route";

/**
 * Connexion par numéro de téléphone (décisions 2026-12-03) sur un vrai
 * PostgreSQL : parents et élèves seulement, 6 chiffres, 10 minutes, 5 essais,
 * usage unique, empreinte seule en base, réponse identique pour un numéro
 * inconnu, 2FA toujours exigée.
 */
const sent = vi.mocked(queueFamilyMessages);
let schoolId: string;

/** Numéro béninois valide (13 chiffres internationaux), unique par appel. */
function newPhone(): { local: string; digits: string } {
  const tail = String(randomInt(0, 10 ** 8)).padStart(8, "0");
  return { local: `01${tail}`, digits: `22901${tail}` };
}

async function createUser(role: UserRole, phone: string | null, extra: Record<string, unknown> = {}) {
  return prisma.user.create({
    data: {
      email: `${uniqueCode("tel")}@integration.test`,
      password: "x",
      firstName: "Prénom",
      lastName: "Nom",
      role,
      schoolId,
      phone,
      ...extra,
    },
  });
}

/** Dernier code envoyé : lu dans le message confié au canal (jamais en base). */
function lastSentCode(): string {
  const items = sent.mock.calls.at(-1)?.[0] ?? [];
  const match = /\b(\d{6})\b/.exec(items[0]?.message ?? "");
  if (!match) throw new Error("aucun code envoyé");
  return match[1];
}

async function login(phone: string, code: string) {
  return authorizePhoneCode({ phone, code });
}

async function failure(phone: string, code: string): Promise<string> {
  try {
    await login(phone, code);
  } catch (error) {
    return (error as { code?: string }).code ?? "inconnu";
  }
  return "connecté";
}

beforeAll(async () => {
  schoolId = (await createSchool("IT-TEL")).id;
});

beforeEach(() => {
  sent.mockClear();
});

describe("connexion par téléphone — code correct", () => {
  it("un parent se connecte avec le code reçu ; le code n'est jamais stocké en clair", async () => {
    const { local, digits } = newPhone();
    const parent = await createUser("PARENT", `+229 ${local.slice(0, 2)} ${local.slice(2)}`);

    expect(await requestLoginCode({ phone: local, ip: "10.0.0.1" })).toEqual({ status: "accepted" });
    expect(sent).toHaveBeenCalledTimes(1);
    const message = sent.mock.calls[0][0][0];
    expect(message).toMatchObject({ userId: parent.id, schoolId, smsFallback: true, sensitive: true });
    const code = lastSentCode();

    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.codeHash).toBe(hashLoginCode(code, digits));
    expect(JSON.stringify(row)).not.toContain(code);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan(9.9 * 60_000);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeLessThanOrEqual(10 * 60_000 + 1000);

    const user = await authorizePhoneCode({ phone: "+229 " + local, code });
    expect(user).toMatchObject({ id: parent.id, role: "PARENT", isTwoFactorAuthenticated: true });
    const audit = await prisma.auditLog.findFirst({ where: { userId: parent.id, action: "LOGIN_SUCCESS" } });
    expect(audit?.newValues).toMatchObject({ method: "PHONE_CODE" });
  });

  it("un élève se connecte aussi ; le jeton de session est celui d'une connexion normale", async () => {
    const { local } = newPhone();
    const student = await createUser("STUDENT", local);
    await requestLoginCode({ phone: local, ip: "10.0.0.2" });
    const authUser = await login(local, lastSentCode());
    expect(authUser?.id).toBe(student.id);

    const token = (await authConfig.callbacks!.jwt!({ token: {}, user: authUser, trigger: "signIn" } as never)) as JWT;
    expect(token.role).toBe("STUDENT");
    expect(token.isTwoFactorAuthenticated).toBe(true);
  });

  it("le numéro enregistré avec espaces ou indicatif est retrouvé", async () => {
    const { local } = newPhone();
    const user = await createUser("PARENT", `00229 ${local}`);
    await requestLoginCode({ phone: `+229${local}`, ip: "10.0.0.3" });
    expect((await login(local, lastSentCode()))?.id).toBe(user.id);
  });
});

describe("connexion par téléphone — codes refusés", () => {
  it("un code faux est refusé, puis le bon code passe encore (usage unique ensuite)", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: "10.0.0.4" });
    const code = lastSentCode();
    const wrong = code === "000000" ? "111111" : "000000";

    expect(await failure(local, wrong)).toBe("invalid_code");
    expect(await login(local, code)).not.toBeNull();
    // Réutilisé : déjà consommé
    expect(await failure(local, code)).toBe("code_expired");
  });

  it("le 5e essai faux bloque le code : même le bon code est ensuite refusé", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: "10.0.0.5" });
    const code = lastSentCode();
    const wrong = code === "123456" ? "654321" : "123456";

    for (let i = 1; i < MAX_CODE_ATTEMPTS; i++) expect(await failure(local, wrong)).toBe("invalid_code");
    expect(await failure(local, wrong)).toBe("too_many_attempts");
    expect(await failure(local, code)).toBe("too_many_attempts");
  });

  it("des essais simultanés ne dépassent pas 5", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: "10.0.0.6" });
    const code = lastSentCode();
    const wrong = code === "123456" ? "654321" : "123456";

    await Promise.all(Array.from({ length: 12 }, () => failure(local, wrong)));
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    expect(row.attempts).toBe(MAX_CODE_ATTEMPTS);
    expect(await failure(local, code)).toBe("too_many_attempts");
  });

  it("deux connexions simultanées avec le bon code : une seule réussit", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: "10.0.0.7" });
    const code = lastSentCode();
    const results = await Promise.all([failure(local, code), failure(local, code)]);
    expect(results.filter((r) => r === "connecté")).toHaveLength(1);
  });

  it("un code expiré est refusé", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: "10.0.0.8" });
    const code = lastSentCode();
    await prisma.loginCode.updateMany({ where: { phoneDigits: digits }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await failure(local, code)).toBe("code_expired");
  });

  it("un nouveau code annule le précédent", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: "10.0.0.9" });
    const first = lastSentCode();
    await requestLoginCode({ phone: local, ip: "10.0.0.9" });
    const second = lastSentCode();
    if (first !== second) expect(await failure(local, first)).toBe("invalid_code");
    expect(await login(local, second)).not.toBeNull();
  });

  it("un format de code invalide ne consomme aucun essai", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: "10.0.0.10" });
    expect(await login(local, "12ab56")).toBeNull();
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    expect(row.attempts).toBe(0);
  });
});

describe("connexion par téléphone — pas d'énumération des comptes", () => {
  it("numéro inconnu : même réponse HTTP qu'un numéro connu, aucun envoi, mêmes états ensuite", async () => {
    const known = newPhone();
    const unknown = newPhone();
    await createUser("PARENT", known.local);

    const reqOf = (phone: string) => callRoute(requestCode, { method: "POST", path: "/api/auth/phone-code/request", body: { phone } });
    const a = await reqOf(known.local);
    const b = await reqOf(unknown.local);
    expect(b.status).toBe(a.status);
    expect(b.body).toEqual(a.body);
    expect(sent).toHaveBeenCalledTimes(1);

    // Un leurre existe pour le numéro inconnu : il vit, compte ses essais, bloque au 5e
    const decoy = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: unknown.digits } });
    expect(decoy.userId).toBeNull();
    for (let i = 1; i < MAX_CODE_ATTEMPTS; i++) expect(await failure(unknown.local, "123456")).toBe("invalid_code");
    expect(await failure(unknown.local, "123456")).toBe("too_many_attempts");
  });

  it("numéro mal formé : 400 sans rapport avec un compte", async () => {
    const res = await callRoute(requestCode, { method: "POST", path: "/api/auth/phone-code/request", body: { phone: "abc" } });
    expect(res.status).toBe(400);
  });

  it("numéro partagé par deux comptes famille : aucun envoi, même réponse", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local);
    await createUser("STUDENT", local);
    expect(await requestLoginCode({ phone: local, ip: "10.0.0.11" })).toEqual({ status: "accepted" });
    expect(sent).not.toHaveBeenCalled();
  });

  it("compte désactivé ou école suspendue : aucun envoi", async () => {
    const inactive = newPhone();
    await createUser("PARENT", inactive.local, { isActive: false });
    await requestLoginCode({ phone: inactive.local, ip: "10.0.0.12" });
    const suspended = newPhone();
    const school = await prisma.school.create({ data: { name: "Suspendue", code: uniqueCode("SUS"), level: "PRIMARY", isActive: false } });
    await createUser("PARENT", suspended.local, { schoolId: school.id });
    await requestLoginCode({ phone: suspended.local, ip: "10.0.0.12" });
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("connexion par téléphone — le personnel n'entre jamais par code", () => {
  const STAFF: UserRole[] = ["TEACHER", "STAFF", "ACCOUNTANT", "DIRECTOR", "SCHOOL_ADMIN", "NETWORK_ADMIN", "SUPER_ADMIN"];

  it.each(STAFF)("%s avec un téléphone : aucun code envoyé, aucun code accepté", async (role) => {
    const { local } = newPhone();
    await createUser(role, local);
    expect(await requestLoginCode({ phone: local, ip: "10.0.0.20" })).toEqual({ status: "accepted" });
    expect(sent).not.toHaveBeenCalled();
    expect(await failure(local, "123456")).toBe("invalid_code");
  });

  it("même avec un code valide inscrit pour lui, le personnel est refusé (défense en profondeur)", async () => {
    const { local, digits } = newPhone();
    const teacher = await createUser("TEACHER", local);
    await prisma.loginCode.create({
      data: { phoneDigits: digits, userId: teacher.id, schoolId, codeHash: hashLoginCode("424242", digits), expiresAt: new Date(Date.now() + 60_000) },
    });
    expect(await login(local, "424242")).toBeNull();
  });

  it("un parent qui est aussi enseignant (cumul de rôles) est refusé", async () => {
    const { local, digits } = newPhone();
    const hybrid = await createUser("PARENT", local, { roles: ["PARENT", "TEACHER"] });
    await requestLoginCode({ phone: local, ip: "10.0.0.21" });
    expect(sent).not.toHaveBeenCalled();
    await prisma.loginCode.create({
      data: { phoneDigits: digits, userId: hybrid.id, schoolId, codeHash: hashLoginCode("424242", digits), expiresAt: new Date(Date.now() + 60_000) },
    });
    expect(await login(local, "424242")).toBeNull();
  });
});

describe("connexion par téléphone — 2FA et verrouillage", () => {
  it("2FA activée : le code n'est que le premier facteur, la session reste non validée", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local, { isTwoFactorEnabled: true, twoFactorSecret: "secret" });
    await requestLoginCode({ phone: local, ip: "10.0.0.30" });
    const authUser = await login(local, lastSentCode());
    expect(authUser).toMatchObject({ role: "PARENT", isTwoFactorEnabled: true, isTwoFactorAuthenticated: false });
    const token = (await authConfig.callbacks!.jwt!({ token: {}, user: authUser, trigger: "signIn" } as never)) as JWT;
    expect(token.isTwoFactorAuthenticated).toBe(false);
  });

  it("compte verrouillé : refusé même avec le bon code", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local, { lockedUntil: new Date(Date.now() + 3_600_000) });
    await requestLoginCode({ phone: local, ip: "10.0.0.31" });
    // Le compte verrouillé reçoit un code (rien ne doit le révéler), mais n'entre pas
    expect(await login(local, lastSentCode())).toBeNull();
  });

  it("école suspendue après l'envoi : connexion refusée", async () => {
    const { local } = newPhone();
    const school = await prisma.school.create({ data: { name: "À suspendre", code: uniqueCode("SUS"), level: "PRIMARY" } });
    await createUser("PARENT", local, { schoolId: school.id });
    await requestLoginCode({ phone: local, ip: "10.0.0.32" });
    const code = lastSentCode();
    await prisma.school.update({ where: { id: school.id }, data: { isActive: false } });
    expect(await failure(local, code)).toBe("school_suspended");
  });
});

describe("connexion par téléphone — limites de débit et plafond", () => {
  it("4e demande pour le même numéro dans le quart d'heure : 429", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local);
    const call = () => callRoute(requestCode, { method: "POST", path: "/api/auth/phone-code/request", body: { phone: local } });
    expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(200);
    const blocked = await call();
    expect(blocked.status).toBe(429);
    // Même limite pour un numéro inconnu : la limite ne révèle rien
    const unknown = newPhone().local;
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await callRoute(requestCode, { method: "POST", path: "/api/auth/phone-code/request", body: { phone: unknown } })).status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it("limite par adresse : au-delà de 30 demandes, 429 même pour des numéros différents", async () => {
    const ip = `10.9.${randomInt(1, 250)}.${randomInt(1, 250)}`;
    for (let i = 0; i < PHONE_CODE_PER_IP_LIMIT.maxAttempts; i++) {
      expect((await requestLoginCode({ phone: newPhone().local, ip })).status).toBe("accepted");
    }
    expect((await requestLoginCode({ phone: newPhone().local, ip })).status).toBe("rate_limited");
  });

  it("plafond quotidien par école : au-delà, aucun envoi mais la même réponse, avec trace d'audit", async () => {
    const capped = await createSchool("IT-TEL-CAP");
    await prisma.configOption.create({
      data: {
        schoolId: capped.id,
        category: "SCHOOL_PARAMETERS",
        code: "DEFAULT",
        label: "Paramètres",
        isActive: true,
        metadata: { services: { phoneLoginDailyCodes: 10 } },
      },
    });
    const first = newPhone();
    const parent = await createUser("PARENT", first.local, { schoolId: capped.id });
    await prisma.loginCode.createMany({
      data: Array.from({ length: 10 }, () => ({
        phoneDigits: newPhone().digits,
        userId: parent.id,
        schoolId: capped.id,
        codeHash: "0".repeat(64),
        expiresAt: new Date(Date.now() + 60_000),
      })),
    });

    expect(await requestLoginCode({ phone: first.local, ip: "10.0.0.40" })).toEqual({ status: "accepted" });
    expect(sent).not.toHaveBeenCalled();
    const audit = await prisma.auditLog.findFirst({ where: { userId: parent.id, action: "PHONE_CODE_DAILY_CAP_REACHED" } });
    expect(audit).not.toBeNull();
  });
});
