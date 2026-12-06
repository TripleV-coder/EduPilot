import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import prisma from "./owner-db";
import { createSchool, uniqueCode } from "./helpers";

/**
 * M2 — le temps de réponse ne doit pas distinguer un vrai compte d'un leurre :
 * plafond d'école, audit et mise en file ne partent qu'APRÈS la réponse.
 * Le planificateur est capté ici pour vérifier ce qui est fait avant et après.
 */
const { tasks } = vi.hoisted(() => ({ tasks: [] as Array<() => Promise<void>> }));
vi.mock("@/lib/system/run-in-background", () => ({
  runInBackground: vi.fn(),
  runAfterResponseOrNow: async (task: () => Promise<void>) => {
    tasks.push(task);
  },
}));

import { authorizePhoneCode } from "@/lib/auth/config";
import { requestLoginCode, unsealCode } from "@/lib/auth/phone-login";

let schoolId: string;
let n = 0;
const ip = () => `10.88.${randomInt(1, 250)}.${++n % 250}`;
const newPhone = () => {
  const tail = String(randomInt(0, 10 ** 8)).padStart(8, "0");
  return { local: `01${tail}`, digits: `22901${tail}` };
};
const jobsFor = async (ids: string[]) =>
  (await prisma.backgroundJob.findMany({ where: { type: "login-code.send" } })).filter((job) => ids.includes((job.payload as { loginCodeId: string }).loginCodeId));

beforeAll(async () => {
  schoolId = (await createSchool("IT-DEFER")).id;
});

describe("travail après la réponse (M2)", () => {
  it("vrai compte : seule la ligne du code est écrite avant la réponse ; audit et file partent après", async () => {
    const { local, digits } = newPhone();
    const user = await prisma.user.create({
      data: { email: `${uniqueCode("def")}@integration.test`, password: "x", firstName: "A", lastName: "B", role: "PARENT", schoolId, phone: local, phoneVerifiedAt: new Date(), phoneVerifiedDigits: digits },
    });
    tasks.length = 0;

    await requestLoginCode({ phone: local, ip: ip() });

    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    expect(tasks).toHaveLength(1);
    expect(await jobsFor([row.id])).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { userId: user.id, action: "PHONE_CODE_REQUESTED" } })).toBe(0);

    await tasks[0]();
    expect(await jobsFor([row.id])).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { userId: user.id, action: "PHONE_CODE_REQUESTED" } })).toBe(1);
  });

  it("numéro inconnu : rien à faire après la réponse (aucun travail de plus d'un côté que de l'autre avant elle)", async () => {
    const { local, digits } = newPhone();
    tasks.length = 0;
    await requestLoginCode({ phone: local, ip: ip() });
    expect(tasks).toHaveLength(0);
    expect(await prisma.loginCode.count({ where: { phoneDigits: digits } })).toBe(1);
  });

  it("échec de connexion lié à un vrai compte : l'audit part après la réponse", async () => {
    const { local, digits } = newPhone();
    const user = await prisma.user.create({
      data: { email: `${uniqueCode("def")}@integration.test`, password: "x", firstName: "A", lastName: "B", role: "PARENT", schoolId, phone: local, phoneVerifiedAt: new Date(), phoneVerifiedDigits: digits },
    });
    await requestLoginCode({ phone: local, ip: ip() });
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    const code = unsealCode(row.codeSealed!);
    tasks.length = 0;

    await expect(authorizePhoneCode({ phone: local, code: code === "000000" ? "111111" : "000000" })).rejects.toMatchObject({ code: "invalid_code" });

    expect(tasks).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { userId: user.id, action: "LOGIN_FAILED_PHONE_CODE" } })).toBe(0);
    await tasks[0]();
    expect(await prisma.auditLog.count({ where: { userId: user.id, action: "LOGIN_FAILED_PHONE_CODE" } })).toBe(1);
  });

  it("échec sur un numéro inconnu : aucun audit à planifier", async () => {
    tasks.length = 0;
    await expect(authorizePhoneCode({ phone: newPhone().local, code: "123456" })).rejects.toMatchObject({ code: "code_expired" });
    expect(tasks).toHaveLength(0);
  });
});
