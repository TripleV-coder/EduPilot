import { beforeAll, describe, expect, it } from "vitest";
import { randomInt } from "node:crypto";
import type { JWT } from "next-auth/jwt";
import type { UserRole } from "@prisma/client";
import prisma from "./owner-db";
import { callRoute, createSchool, uniqueCode } from "./helpers";
import { authConfig, authorizePhoneCode } from "@/lib/auth/config";
import {
  MAX_CODE_ATTEMPTS,
  PHONE_CODE_DAILY_PER_PHONE,
  PHONE_CODE_PER_IP_LIMIT,
  hashLoginCode,
  requestLoginCode,
  sealCode,
  unsealCode,
} from "@/lib/auth/phone-login";
import { checkRateLimitKeyStrict, createRateLimitKey } from "@/lib/rate-limit";
import { POST as requestCode } from "@/app/api/auth/phone-code/request/route";

/**
 * Connexion par numéro de téléphone (décisions 2026-12-03) sur un vrai
 * PostgreSQL : parents et élèves seulement, numéro VÉRIFIÉ, 6 chiffres,
 * 10 minutes, 5 essais, usage unique, code jamais en clair en base ni dans la
 * file de tâches, réponse identique pour un numéro inconnu, 2FA toujours exigée.
 */
let schoolId: string;
let ipCounter = 0;
const ip = () => `10.${randomInt(1, 250)}.${randomInt(1, 250)}.${++ipCounter % 250}`;

/** Numéro béninois valide (13 chiffres internationaux), unique par appel. */
function newPhone(): { local: string; digits: string } {
  const tail = String(randomInt(0, 10 ** 8)).padStart(8, "0");
  return { local: `01${tail}`, digits: `22901${tail}` };
}

async function createUser(role: UserRole, phone: string | null, extra: Record<string, unknown> = {}) {
  const digits = phone ? phone.replace(/\D/g, "") : null;
  const verified = extra.verified !== false && phone !== null;
  const { verified: _ignored, ...rest } = extra;
  return prisma.user.create({
    data: {
      email: `${uniqueCode("tel")}@integration.test`,
      password: "x",
      firstName: "Prénom",
      lastName: "Nom",
      role,
      schoolId,
      phone,
      ...(verified ? { phoneVerifiedAt: new Date(), phoneVerifiedDigits: `22901${digits!.slice(-8)}` } : {}),
      ...rest,
    },
  });
}

/** Dernier code émis pour ce numéro : relu en base, où il n'existe que scellé. */
async function lastCode(digits: string, purpose = "LOGIN"): Promise<string> {
  const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits, purpose }, orderBy: { createdAt: "desc" } });
  return unsealCode(row.codeSealed!);
}

/** Tâches d'envoi mises en file pour ce numéro. */
async function jobsFor(digits: string) {
  const rows = await prisma.loginCode.findMany({ where: { phoneDigits: digits }, select: { id: true } });
  const ids = new Set(rows.map((row) => row.id));
  const jobs = await prisma.backgroundJob.findMany({ where: { type: "login-code.send" } });
  return jobs.filter((job) => ids.has((job.payload as { loginCodeId: string }).loginCodeId));
}

const login = (phone: string, code: string) => authorizePhoneCode({ phone, code });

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

describe("connexion par téléphone — code correct", () => {
  it("un parent se connecte avec le code reçu ; le code n'est stocké qu'empreinté et scellé", async () => {
    const { local, digits } = newPhone();
    const parent = await createUser("PARENT", `+229 ${local.slice(0, 2)} ${local.slice(2)}`);

    expect(await requestLoginCode({ phone: local, ip: ip() })).toEqual({ status: "accepted" });
    expect(await jobsFor(digits)).toHaveLength(1);
    const code = await lastCode(digits);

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
    // Usage unique : le texte scellé est effacé avec la consommation
    expect((await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } })).codeSealed).toBeNull();
  });

  it("un élève se connecte aussi ; le jeton de session est celui d'une connexion normale", async () => {
    const { local, digits } = newPhone();
    const student = await createUser("STUDENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    const authUser = await login(local, await lastCode(digits));
    expect(authUser?.id).toBe(student.id);

    const token = (await authConfig.callbacks!.jwt!({ token: {}, user: authUser, trigger: "signIn" } as never)) as JWT;
    expect(token.role).toBe("STUDENT");
    expect(token.isTwoFactorAuthenticated).toBe(true);
  });

  it("le numéro saisi sous une autre écriture est reconnu", async () => {
    const { local, digits } = newPhone();
    const user = await createUser("PARENT", `00229 ${local}`);
    await requestLoginCode({ phone: `+229${local}`, ip: ip() });
    expect((await login(local, await lastCode(digits)))?.id).toBe(user.id);
  });
});

describe("connexion par téléphone — codes refusés", () => {
  it("un code faux est refusé, le bon passe, puis il ne sert plus", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    const code = await lastCode(digits);
    const wrong = code === "000000" ? "111111" : "000000";

    expect(await failure(local, wrong)).toBe("invalid_code");
    expect(await login(local, code)).not.toBeNull();
    expect(await failure(local, code)).toBe("code_expired");
  });

  it("le 5e essai faux bloque le code : même le bon code est ensuite refusé, et le texte scellé disparaît", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    const code = await lastCode(digits);
    const wrong = code === "123456" ? "654321" : "123456";

    for (let i = 1; i < MAX_CODE_ATTEMPTS; i++) expect(await failure(local, wrong)).toBe("invalid_code");
    expect(await failure(local, wrong)).toBe("too_many_attempts");
    expect(await failure(local, code)).toBe("too_many_attempts");
    expect((await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } })).codeSealed).toBeNull();
  });

  it("des essais simultanés ne dépassent pas 5", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    const code = await lastCode(digits);
    const wrong = code === "123456" ? "654321" : "123456";

    await Promise.all(Array.from({ length: 9 }, () => failure(local, wrong)));
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    expect(row.attempts).toBe(MAX_CODE_ATTEMPTS);
    expect(await failure(local, code)).toBe("too_many_attempts");
  });

  it("deux connexions simultanées avec le bon code : une seule réussit", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    const code = await lastCode(digits);
    const results = await Promise.all([failure(local, code), failure(local, code)]);
    expect(results.filter((r) => r === "connecté")).toHaveLength(1);
  });

  it("un code expiré est refusé", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    const code = await lastCode(digits);
    await prisma.loginCode.updateMany({ where: { phoneDigits: digits }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await failure(local, code)).toBe("code_expired");
  });

  it("un format de code invalide ne consomme aucun essai", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    expect(await login(local, "12ab56")).toBeNull();
    expect((await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } })).attempts).toBe(0);
  });

  it("un code de vérification de numéro ne sert pas à se connecter", async () => {
    const { local, digits } = newPhone();
    const parent = await createUser("PARENT", local);
    await prisma.loginCode.create({
      data: { phoneDigits: digits, purpose: "VERIFY", userId: parent.id, schoolId, codeHash: hashLoginCode("424242", digits), codeSealed: sealCode("424242"), expiresAt: new Date(Date.now() + 60_000) },
    });
    expect(await failure(local, "424242")).toBe("code_expired");
  });
});

describe("connexion par téléphone — code renvoyé à l'identique (M3)", () => {
  it("pendant sa validité, une nouvelle demande renvoie le MÊME code et n'invalide rien", async () => {
    const { local, digits } = newPhone();
    const user = await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    const first = await lastCode(digits);
    // Un tiers (autre adresse) redemande un code pour ce numéro
    expect(await requestLoginCode({ phone: local, ip: ip() })).toEqual({ status: "accepted" });
    expect(await prisma.loginCode.count({ where: { phoneDigits: digits } })).toBe(1);
    expect(await lastCode(digits)).toBe(first);
    expect(await jobsFor(digits)).toHaveLength(2);
    expect((await login(local, first))?.id).toBe(user.id);
  });

  it("la même adresse ne peut pas boucler sur un numéro : 4e demande refusée", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local);
    const same = ip();
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await requestLoginCode({ phone: local, ip: same })).status);
    expect(statuses).toEqual(["accepted", "accepted", "accepted", "rate_limited"]);
  });
});

describe("connexion par téléphone — numéro vérifié obligatoire (M4)", () => {
  it("un numéro non vérifié ne reçoit aucun code et ne permet pas de se connecter", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local, { verified: false });
    expect(await requestLoginCode({ phone: local, ip: ip() })).toEqual({ status: "accepted" });
    expect(await jobsFor(digits)).toHaveLength(0);
    expect(await failure(local, "123456")).toBe("invalid_code");
  });

  it("un changement de numéro, par n'importe quel chemin, retire la vérification", async () => {
    const { local } = newPhone();
    const user = await createUser("PARENT", local);
    expect(user.phoneVerifiedAt).not.toBeNull();
    const other = newPhone().local;
    await prisma.user.update({ where: { id: user.id }, data: { phone: other } });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.phoneVerifiedAt).toBeNull();
    expect(after.phoneVerifiedDigits).toBeNull();
    // Une écriture qui ne touche pas au numéro garde la vérification
    const verified = await createUser("PARENT", newPhone().local);
    await prisma.user.update({ where: { id: verified.id }, data: { firstName: "Autre" } });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: verified.id } })).phoneVerifiedAt).not.toBeNull();
  });

  it("un numéro vérifié est unique entre comptes", async () => {
    const { local } = newPhone();
    await createUser("PARENT", local);
    await expect(createUser("STUDENT", local)).rejects.toMatchObject({ code: "P2002" });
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
    expect(await jobsFor(known.digits)).toHaveLength(1);
    expect(await jobsFor(unknown.digits)).toHaveLength(0);

    const decoy = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: unknown.digits } });
    expect(decoy.userId).toBeNull();
    expect(decoy.codeSealed).toBeNull();
    for (let i = 1; i < MAX_CODE_ATTEMPTS; i++) expect(await failure(unknown.local, "123456")).toBe("invalid_code");
    expect(await failure(unknown.local, "123456")).toBe("too_many_attempts");
  });

  it("numéro mal formé : 400 sans rapport avec un compte", async () => {
    const res = await callRoute(requestCode, { method: "POST", path: "/api/auth/phone-code/request", body: { phone: "abc" } });
    expect(res.status).toBe(400);
  });

  it("compte désactivé ou école suspendue : aucun envoi", async () => {
    const inactive = newPhone();
    await createUser("PARENT", inactive.local, { isActive: false });
    await requestLoginCode({ phone: inactive.local, ip: ip() });
    const suspended = newPhone();
    const school = await prisma.school.create({ data: { name: "Suspendue", code: uniqueCode("SUS"), level: "PRIMARY", isActive: false } });
    await createUser("PARENT", suspended.local, { schoolId: school.id });
    await requestLoginCode({ phone: suspended.local, ip: ip() });
    expect(await jobsFor(inactive.digits)).toHaveLength(0);
    expect(await jobsFor(suspended.digits)).toHaveLength(0);
  });
});

describe("connexion par téléphone — le personnel n'entre jamais par code", () => {
  const STAFF: UserRole[] = ["TEACHER", "STAFF", "ACCOUNTANT", "DIRECTOR", "SCHOOL_ADMIN", "NETWORK_ADMIN", "SUPER_ADMIN"];

  it.each(STAFF)("%s avec un téléphone vérifié : aucun code envoyé, aucun code accepté", async (role) => {
    const { local, digits } = newPhone();
    await createUser(role, local);
    expect(await requestLoginCode({ phone: local, ip: ip() })).toEqual({ status: "accepted" });
    expect(await jobsFor(digits)).toHaveLength(0);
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
    await requestLoginCode({ phone: local, ip: ip() });
    expect(await jobsFor(digits)).toHaveLength(0);
    await prisma.loginCode.create({
      data: { phoneDigits: digits, userId: hybrid.id, schoolId, codeHash: hashLoginCode("424242", digits), expiresAt: new Date(Date.now() + 60_000) },
    });
    expect(await login(local, "424242")).toBeNull();
  });
});

describe("connexion par téléphone — 2FA et verrouillage", () => {
  it("2FA activée : le code n'est que le premier facteur, la session reste non validée", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local, { isTwoFactorEnabled: true, twoFactorSecret: "secret" });
    await requestLoginCode({ phone: local, ip: ip() });
    const authUser = await login(local, await lastCode(digits));
    expect(authUser).toMatchObject({ role: "PARENT", isTwoFactorEnabled: true, isTwoFactorAuthenticated: false });
    const token = (await authConfig.callbacks!.jwt!({ token: {}, user: authUser, trigger: "signIn" } as never)) as JWT;
    expect(token.isTwoFactorAuthenticated).toBe(false);
  });

  it("compte verrouillé : refusé même avec le bon code", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local, { lockedUntil: new Date(Date.now() + 3_600_000) });
    await requestLoginCode({ phone: local, ip: ip() });
    expect(await login(local, await lastCode(digits))).toBeNull();
  });

  it("école suspendue après l'envoi : connexion refusée", async () => {
    const { local, digits } = newPhone();
    const school = await prisma.school.create({ data: { name: "À suspendre", code: uniqueCode("SUS"), level: "PRIMARY" } });
    await createUser("PARENT", local, { schoolId: school.id });
    await requestLoginCode({ phone: local, ip: ip() });
    const code = await lastCode(digits);
    await prisma.school.update({ where: { id: school.id }, data: { isActive: false } });
    expect(await failure(local, code)).toBe("school_suspended");
  });
});

describe("connexion par téléphone — échecs comptés par numéro (E2)", () => {
  it("au-delà de 10 échecs par heure, la connexion par téléphone du numéro est bloquée — sans verrouiller le compte", async () => {
    const { local, digits } = newPhone();
    const user = await createUser("PARENT", local);
    await requestLoginCode({ phone: local, ip: ip() });
    const code = await lastCode(digits);
    const wrong = code === "123456" ? "654321" : "123456";

    const seen: string[] = [];
    for (let i = 0; i < 11; i++) seen.push(await failure(local, wrong));
    expect(seen.slice(0, 4)).toEqual(Array(4).fill("invalid_code"));
    expect(seen.slice(4, 10).every((state) => state === "too_many_attempts")).toBe(true);
    expect(seen[10]).toBe("phone_blocked");
    // Même le bon code est refusé pendant le blocage
    expect(await failure(local, code)).toBe("phone_blocked");

    // Le compte n'est pas verrouillé : le mot de passe reste utilisable
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.failedLoginAttempts).toBe(0);
    expect(after.lockedUntil).toBeNull();
  });

  it("un numéro inconnu suit exactement la même suite d'états et le même blocage", async () => {
    const known = newPhone();
    const unknown = newPhone();
    await createUser("PARENT", known.local);
    await requestLoginCode({ phone: known.local, ip: ip() });
    await requestLoginCode({ phone: unknown.local, ip: ip() });
    const wrongFor = async (digits: string) => {
      const code = await lastCode(digits).catch(() => "000000");
      return code === "123456" ? "654321" : "123456";
    };

    const sequence = async (phone: string, digits: string) => {
      const wrong = await wrongFor(digits);
      const states: string[] = [];
      for (let i = 0; i < 12; i++) states.push(await failure(phone, wrong));
      return states;
    };
    expect(await sequence(unknown.local, unknown.digits)).toEqual(await sequence(known.local, known.digits));
  });
});

describe("connexion par téléphone — limites de débit et plafonds", () => {
  it("7e demande pour le même numéro dans le quart d'heure : refusée, identique pour un numéro inconnu", async () => {
    const run = async (phone: string) => {
      const statuses: string[] = [];
      // Une adresse différente à chaque appel : seule la limite par numéro joue
      for (let i = 0; i < 7; i++) statuses.push((await requestLoginCode({ phone, ip: ip() })).status);
      return statuses;
    };
    const known = newPhone().local;
    await createUser("PARENT", known);
    const expected = [...Array(6).fill("accepted"), "rate_limited"];
    expect(await run(known)).toEqual(expected);
    expect(await run(newPhone().local)).toEqual(expected);
  });

  it("limite par adresse : au-delà de 30 demandes, 429 même pour des numéros différents", async () => {
    const address = `10.9.${randomInt(1, 250)}.${randomInt(1, 250)}`;
    for (let i = 0; i < PHONE_CODE_PER_IP_LIMIT.maxAttempts; i++) {
      expect((await requestLoginCode({ phone: newPhone().local, ip: address })).status).toBe("accepted");
    }
    expect((await requestLoginCode({ phone: newPhone().local, ip: address })).status).toBe("rate_limited");
  });

  it("plafond quotidien PAR NUMÉRO (E1) : au-delà de 8 envois, plus rien ne part, sans effet visible", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local);
    const key = createRateLimitKey("phone-code:daily", digits);
    for (let i = 0; i < PHONE_CODE_DAILY_PER_PHONE.maxAttempts; i++) await checkRateLimitKeyStrict(key, PHONE_CODE_DAILY_PER_PHONE);

    expect(await requestLoginCode({ phone: local, ip: ip() })).toEqual({ status: "accepted" });
    expect(await jobsFor(digits)).toHaveLength(0);
    expect(await prisma.loginCode.count({ where: { phoneDigits: digits } })).toBe(0);
  });

  it("plafond quotidien PAR ÉCOLE (E1) : compté de façon atomique, jamais dépassé en rafale ; alerte à 80 % une seule fois", async () => {
    const capped = await createSchool("IT-TEL-CAP");
    await prisma.configOption.create({
      data: { schoolId: capped.id, category: "SCHOOL_PARAMETERS", code: "DEFAULT", label: "Paramètres", isActive: true, metadata: { services: { phoneLoginDailyCodes: 10 } } },
    });
    const director = await prisma.user.create({
      data: { email: `${uniqueCode("dir")}@integration.test`, password: "x", firstName: "Chef", lastName: "Direction", role: "DIRECTOR", schoolId: capped.id },
    });
    const phones = await Promise.all(
      Array.from({ length: 15 }, async () => {
        const phone = newPhone();
        await createUser("PARENT", phone.local, { schoolId: capped.id });
        return phone;
      }),
    );

    await Promise.all(phones.map((phone) => requestLoginCode({ phone: phone.local, ip: ip() })));

    const queued = (await prisma.backgroundJob.findMany({ where: { type: "login-code.send", schoolId: capped.id } })).length;
    expect(queued).toBe(10);
    const capAudits = await prisma.auditLog.count({ where: { schoolId: capped.id, action: "PHONE_CODE_DAILY_CAP_REACHED" } });
    expect(capAudits).toBe(5);
    const alerts = await prisma.notification.findMany({ where: { userId: director.id, title: { contains: "80 %" } } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].message).toContain("8 codes sur 10");
  });
});
