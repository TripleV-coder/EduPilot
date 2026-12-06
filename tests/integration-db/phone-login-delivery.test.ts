import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import prisma from "./owner-db";
import { createSchool, uniqueCode } from "./helpers";
import { runAsSystem } from "@/lib/db/db-context";
import { JOB_HANDLERS } from "@/lib/jobs/handlers";
import { authorizePhoneCode } from "@/lib/auth/config";
import { requestLoginCode } from "@/lib/auth/phone-login";

/**
 * Envoi réel du code par le canal des familles (file d'envoi, journal des
 * communications), Meta et la passerelle SMS simulés par fetch : le code part
 * par WhatsApp, le SMS ne sert que de secours, et le journal ne garde jamais
 * le code.
 */
const ENV: Record<string, string> = {
  NEXTAUTH_SECRET: "secret-maitre-de-test-connexion-telephone-0123",
  WHATSAPP_PHONE_ID: "123456",
  WHATSAPP_ACCESS_TOKEN: "jeton-meta",
  WHATSAPP_TEMPLATE_NAME: "annonce_ecole",
  SMS_WEBHOOK_URL: "https://sms.fournisseur.example/send",
};
let schoolId: string;

const jobsOf = (type: string) => prisma.backgroundJob.findMany({ where: { schoolId, type }, orderBy: { createdAt: "asc" } });
const codeIn = (text: string) => /\b(\d{6})\b/.exec(text)![1];

async function newParent() {
  const local = `01${String(randomInt(0, 10 ** 8)).padStart(8, "0")}`;
  const user = await prisma.user.create({
    data: { email: `${uniqueCode("tel")}@integration.test`, password: "x", firstName: "Awa", lastName: "Dossou", role: "PARENT", schoolId, phone: local },
  });
  return { local, user };
}

beforeAll(async () => {
  for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
  schoolId = (await createSchool("tel-delivery")).id;
});
beforeEach(async () => {
  await prisma.backgroundJob.deleteMany({ where: { schoolId } });
  await prisma.communicationLog.deleteMany({ where: { schoolId } });
});
afterAll(async () => {
  await prisma.backgroundJob.deleteMany({ where: { schoolId } });
  await prisma.communicationLog.deleteMany({ where: { schoolId } });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("envoi du code de connexion", () => {
  it("part par WhatsApp ; le journal ne contient pas le code ; le code reçu ouvre la session", async () => {
    const { local, user } = await newParent();
    expect(await runAsSystem("test", () => requestLoginCode({ phone: local, ip: "10.1.0.1" }))).toEqual({ status: "accepted" });

    const jobs = await jobsOf("whatsapp.send");
    expect(jobs).toHaveLength(1);
    expect(await jobsOf("sms.send")).toHaveLength(0);
    const code = codeIn((jobs[0].payload as { text: string }).text);

    const log = await prisma.communicationLog.findFirstOrThrow({ where: { schoolId, userId: user.id } });
    expect(log.type).toBe("AUTHENTICATION");
    expect(JSON.stringify(log)).not.toContain(code);
    expect(log.metadata).toMatchObject({ sensitive: true, smsFallback: true });

    expect((await authorizePhoneCode({ phone: local, code }))?.id).toBe(user.id);
  });

  it("refus définitif de WhatsApp : le SMS de secours porte le code, sans le laisser dans le journal", async () => {
    const { local, user } = await newParent();
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: "10.1.0.2" }));
    const [job] = await jobsOf("whatsapp.send");
    const code = codeIn((job.payload as { text: string }).text);

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "numéro sans WhatsApp" } }), { status: 400 })));
    await runAsSystem("test", () => JOB_HANDLERS["whatsapp.send"](job.payload as never));

    const sms = await jobsOf("sms.send");
    expect(sms).toHaveLength(1);
    expect(codeIn((sms[0].payload as { message: string }).message)).toBe(code);
    const log = await prisma.communicationLog.findFirstOrThrow({ where: { schoolId, userId: user.id } });
    expect(log.status).toBe("FAILED");
    expect(JSON.stringify(log)).not.toContain(code);
    expect(log.metadata).toMatchObject({ fallback: "SMS" });
  });

  it("WhatsApp non configuré : le code part directement par SMS", async () => {
    vi.stubEnv("WHATSAPP_PHONE_ID", "");
    const { local } = await newParent();
    await runAsSystem("test", () => requestLoginCode({ phone: local, ip: "10.1.0.3" }));
    expect(await jobsOf("whatsapp.send")).toHaveLength(0);
    expect(await jobsOf("sms.send")).toHaveLength(1);
  });
});
