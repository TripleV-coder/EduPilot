import { beforeAll, describe, expect, it } from "vitest";
import { randomInt } from "node:crypto";
import type { UserRole } from "@prisma/client";
import prisma from "./owner-db";
import { actAs, callRoute, createSchool, sessionFor, uniqueCode } from "./helpers";
import { authorizePhoneCode } from "@/lib/auth/config";
import { hashLoginCode, requestLoginCode, sealCode, unsealCode } from "@/lib/auth/phone-login";
import { POST as requestVerification } from "@/app/api/user/phone-verification/request/route";
import { POST as confirmVerification } from "@/app/api/user/phone-verification/confirm/route";

/**
 * Vérification du numéro depuis le profil connecté : sans elle, la connexion par
 * téléphone reste fermée. Un numéro vérifié est unique entre comptes.
 */
let schoolId: string;

function newPhone() {
  const tail = String(randomInt(0, 10 ** 8)).padStart(8, "0");
  return { local: `01${tail}`, digits: `22901${tail}` };
}

async function createUser(role: UserRole, phone: string | null, extra: Record<string, unknown> = {}) {
  return prisma.user.create({
    data: { email: `${uniqueCode("ver")}@integration.test`, password: "x", firstName: "Prénom", lastName: "Nom", role, schoolId, phone, ...extra },
  });
}

const asUser = (id: string, role: UserRole = "PARENT") => actAs(sessionFor(role, schoolId, id));
const request = () => callRoute(requestVerification, { method: "POST", path: "/api/user/phone-verification/request" });
const confirm = (code: string) => callRoute(confirmVerification, { method: "POST", path: "/api/user/phone-verification/confirm", body: { code } });

async function verifyCode(digits: string): Promise<string> {
  const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits, purpose: "VERIFY" }, orderBy: { createdAt: "desc" } });
  return unsealCode(row.codeSealed!);
}

beforeAll(async () => {
  schoolId = (await createSchool("IT-VER")).id;
});

describe("vérification du numéro depuis le profil", () => {
  it("demande, code reçu, confirmation : le numéro est vérifié et la connexion par téléphone s'ouvre", async () => {
    const { local, digits } = newPhone();
    const user = await createUser("PARENT", local);
    // Avant : aucun code de connexion n'est émis pour ce numéro
    await requestLoginCode({ phone: local, ip: "10.50.0.1" });
    expect((await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits, purpose: "LOGIN" } })).userId).toBeNull();

    asUser(user.id);
    const sent = await request();
    expect(sent.status).toBe(200);
    expect(await prisma.auditLog.findFirst({ where: { userId: user.id, action: "PHONE_VERIFICATION_REQUESTED" } })).not.toBeNull();

    const code = await verifyCode(digits);
    const wrong = code === "000000" ? "111111" : "000000";
    expect((await confirm(wrong)).status).toBe(400);
    expect((await confirm(code)).status).toBe(200);

    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.phoneVerifiedAt).not.toBeNull();
    expect(after.phoneVerifiedDigits).toBe(digits);
    expect(await prisma.auditLog.findFirst({ where: { userId: user.id, action: "PHONE_VERIFIED" } })).not.toBeNull();

    // Désormais un code de connexion est émis et accepté
    await prisma.loginCode.deleteMany({ where: { phoneDigits: digits } });
    await requestLoginCode({ phone: local, ip: "10.50.0.2" });
    const loginRow = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits, purpose: "LOGIN" } });
    expect((await authorizePhoneCode({ phone: local, code: unsealCode(loginRow.codeSealed!) }))?.id).toBe(user.id);
  });

  it("un code de vérification ne se rejoue pas, et ne peut pas être confirmé par un autre compte", async () => {
    const { local, digits } = newPhone();
    const owner = await createUser("PARENT", local);
    const intruder = await createUser("PARENT", newPhone().local);
    asUser(owner.id);
    await request();
    const code = await verifyCode(digits);

    asUser(intruder.id);
    expect((await confirm(code)).status).toBe(400);
    asUser(owner.id);
    expect((await confirm(code)).status).toBe(200);
    expect((await confirm(code)).status).toBe(400);
  });

  it("numéro déjà vérifié sur un autre compte : refus clair à la demande", async () => {
    const { local, digits } = newPhone();
    await createUser("PARENT", local, { phoneVerifiedAt: new Date(), phoneVerifiedDigits: digits });
    const second = await createUser("STUDENT", local);
    asUser(second.id, "STUDENT");
    const res = await request();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toContain("déjà vérifié sur un autre compte");
  });

  it("deux comptes en cours de vérification du même numéro : le second à confirmer est refusé (409)", async () => {
    const { local, digits } = newPhone();
    const first = await createUser("PARENT", local);
    const second = await createUser("STUDENT", local);
    for (const user of [first, second]) {
      await prisma.loginCode.create({
        data: { phoneDigits: digits, purpose: "VERIFY", userId: user.id, schoolId, codeHash: hashLoginCode("424242", digits), codeSealed: sealCode("424242"), expiresAt: new Date(Date.now() + 60_000) },
      });
    }
    // La ligne la plus récente est celle du second compte : le premier code est remplacé, on confirme dans l'ordre
    asUser(second.id, "STUDENT");
    expect((await confirm("424242")).status).toBe(200);
    asUser(first.id);
    await prisma.loginCode.create({
      data: { phoneDigits: digits, purpose: "VERIFY", userId: first.id, schoolId, codeHash: hashLoginCode("515151", digits), codeSealed: sealCode("515151"), expiresAt: new Date(Date.now() + 60_000) },
    });
    expect((await confirm("515151")).status).toBe(409);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: first.id } })).phoneVerifiedAt).toBeNull();
  });

  it("le numéro a changé depuis l'envoi du code : la vérification ne vaut plus", async () => {
    const { local, digits } = newPhone();
    const user = await createUser("PARENT", local);
    asUser(user.id);
    await request();
    const code = await verifyCode(digits);
    await prisma.user.update({ where: { id: user.id }, data: { phone: newPhone().local } });
    expect((await confirm(code)).status).toBe(400);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).phoneVerifiedAt).toBeNull();
  });

  it("le personnel ne peut pas faire vérifier un numéro pour la connexion par code (403)", async () => {
    const teacher = await createUser("TEACHER", newPhone().local);
    asUser(teacher.id, "TEACHER");
    expect((await request()).status).toBe(403);
  });

  it("sans numéro enregistré : 400 ; numéro déjà vérifié : 409 ; sans session : refusé", async () => {
    const noPhone = await createUser("PARENT", null);
    asUser(noPhone.id);
    expect((await request()).status).toBe(400);

    const { local, digits } = newPhone();
    const done = await createUser("PARENT", local, { phoneVerifiedAt: new Date(), phoneVerifiedDigits: digits });
    asUser(done.id);
    expect((await request()).status).toBe(409);

    actAs(null);
    expect([401, 403]).toContain((await request()).status);
  });

  it("confirmation : un code mal formé est refusé (400)", async () => {
    const user = await createUser("PARENT", newPhone().local);
    asUser(user.id);
    expect((await confirm("12")).status).toBe(400);
  });
});
