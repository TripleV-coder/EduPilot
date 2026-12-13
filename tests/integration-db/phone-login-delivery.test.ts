import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import prisma from "./owner-db";
import { createSchool, uniqueCode } from "./helpers";
import { runAsSystem } from "@/lib/db/db-context";
import { JOB_HANDLERS } from "@/lib/jobs/handlers";
import { authorizePhoneCode } from "@/lib/auth/config";
import { requestLoginCode, unsealCode } from "@/lib/auth/phone-login";

/**
 * Envoi réel du code (tâche `login-code.send`), Meta et la passerelle SMS simulés
 * par fetch. La tâche ne porte que l'identifiant de la ligne `login_codes` : le
 * code n'est lu qu'au moment de l'envoi, et ne figure ni dans la file, ni dans
 * son historique, ni dans le journal des communications.
 */
const ENV: Record<string, string> = {
  NEXTAUTH_SECRET: "secret-maitre-de-test-connexion-telephone-0123",
  WHATSAPP_PHONE_ID: "123456",
  WHATSAPP_ACCESS_TOKEN: "jeton-meta",
  WHATSAPP_TEMPLATE_NAME: "annonce_ecole",
  SMS_WEBHOOK_URL: "https://sms.fournisseur.example/send",
};
let schoolId: string;
let ipCounter = 0;
const ip = () => `10.77.${randomInt(1, 250)}.${++ipCounter % 250}`;

async function newParent() {
  const local = `01${String(randomInt(0, 10 ** 8)).padStart(8, "0")}`;
  const digits = `229${local}`;
  const user = await prisma.user.create({
    data: {
      email: `${uniqueCode("tel")}@integration.test`,
      password: "x",
      firstName: "Awa",
      lastName: "Dossou",
      role: "PARENT",
      schoolId,
      phone: local,
      phoneVerifiedAt: new Date(),
      phoneVerifiedDigits: digits,
    },
  });
  return { local, digits, user };
}

const allJobs = () => prisma.backgroundJob.findMany({ where: { schoolId, type: "login-code.send" }, orderBy: { createdAt: "asc" } });
const run = (loginCodeId: string) => runAsSystem("test", () => JOB_HANDLERS["login-code.send"]({ loginCodeId }));
const fetched = () => vi.mocked(fetch).mock.calls.map(([url, init]) => ({ url: String(url), body: String((init as RequestInit | undefined)?.body ?? "") }));

beforeAll(async () => {
  for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
  schoolId = (await createSchool("tel-delivery")).id;
});
beforeEach(async () => {
  await prisma.backgroundJob.deleteMany({ where: { schoolId } });
  await prisma.communicationLog.deleteMany({ where: { schoolId } });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 })));
});
afterAll(async () => {
  await prisma.backgroundJob.deleteMany({ where: { schoolId } });
  await prisma.communicationLog.deleteMany({ where: { schoolId } });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("envoi du code de connexion", () => {
  it("la file ne porte qu'une référence : le code n'apparaît dans aucune ligne de background_jobs", async () => {
    const { local, digits } = await newParent();
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: ip() }));

    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    const code = unsealCode(row.codeSealed!);
    const jobs = await allJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0].payload).toEqual({ loginCodeId: row.id });
    expect(JSON.stringify(await prisma.backgroundJob.findMany({ where: { schoolId } }))).not.toContain(code);
  });

  it("part par WhatsApp avec le code déchiffré ; le journal ne le contient pas ; le code reçu ouvre la session", async () => {
    const { local, digits, user } = await newParent();
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: ip() }));
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    const code = unsealCode(row.codeSealed!);

    await run(row.id);

    const calls = fetched();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("graph.facebook.com");
    expect(calls[0].body).toContain(code);
    const log = await prisma.communicationLog.findFirstOrThrow({ where: { schoolId, userId: user.id } });
    expect(log).toMatchObject({ type: "AUTHENTICATION", channel: "WHATSAPP", status: "SENT", externalId: "wamid.1" });
    expect(JSON.stringify(log)).not.toContain(code);

    expect((await authorizePhoneCode({ phone: local, code }))?.id).toBe(user.id);
  });

  it("refus de WhatsApp : le SMS de secours part avec le code, sans le laisser dans le journal", async () => {
    const { local, digits } = await newParent();
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: ip() }));
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    const code = unsealCode(row.codeSealed!);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        new URL(String(url)).hostname === "graph.facebook.com"
          ? new Response(JSON.stringify({ error: { message: "numéro sans WhatsApp" } }), { status: 400 })
          : new Response(JSON.stringify({ id: "sms-1" }), { status: 200 }),
      ),
    );

    await run(row.id);

    const calls = fetched();
    expect(calls.map((call) => call.url.includes("sms.fournisseur"))).toEqual([false, true]);
    expect(calls[1].body).toContain(code);
    const logs = await prisma.communicationLog.findMany({ where: { schoolId }, orderBy: { createdAt: "asc" } });
    expect(logs.map((log) => `${log.channel}:${log.status}`)).toEqual(["WHATSAPP:FAILED", "SMS:SENT"]);
    expect(JSON.stringify(logs)).not.toContain(code);
  });

  it("WhatsApp non configuré : le code part directement par SMS", async () => {
    vi.stubEnv("WHATSAPP_PHONE_ID", "");
    const { local, digits } = await newParent();
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: ip() }));
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    await run(row.id);
    expect(fetched().map((call) => call.url)).toEqual(["https://sms.fournisseur.example/send"]);
    vi.stubEnv("WHATSAPP_PHONE_ID", ENV.WHATSAPP_PHONE_ID);
  });

  it("code déjà utilisé, expiré ou épuisé : la tâche n'envoie rien", async () => {
    const { local, digits } = await newParent();
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: ip() }));
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    await prisma.loginCode.update({ where: { id: row.id }, data: { consumedAt: new Date(), codeSealed: null } });
    await run(row.id);
    await run("inexistant");
    expect(fetched()).toHaveLength(0);
  });

  it("un renvoi pendant la validité remet le même code en file, toujours par référence", async () => {
    const { local, digits } = await newParent();
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: ip() }));
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: ip() }));
    const row = await prisma.loginCode.findFirstOrThrow({ where: { phoneDigits: digits } });
    expect(row.sends).toBe(2);
    expect((await allJobs()).map((job) => job.payload)).toEqual([{ loginCodeId: row.id }, { loginCodeId: row.id }]);
  });
});
