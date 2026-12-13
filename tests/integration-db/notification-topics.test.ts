import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import prisma from "./owner-db";
import { actAs, callRoute, createSchool, sessionFor, uniqueCode } from "./helpers";
import { queueFamilyMessages } from "@/lib/notifications/family-channel";
import { runAsSystem } from "@/lib/db/db-context";
import { queuePushForItems } from "@/lib/push/dispatch";
import * as prefs from "@/app/api/user/notification-preferences/route";

/**
 * Notifications par thème et par canal (phase 05, TD-029), sur PostgreSQL réel : un thème coupé ne part
 * ni en push ni en WhatsApp/SMS ; un autre thème, un message à secret et une autre personne ne sont pas
 * touchés. Fournisseurs simulés (fetch) ; files d'envoi réelles.
 */
const ENV: Record<string, string> = {
    NEXTAUTH_SECRET: "secret-maitre-de-test-preferences-0123456789",
    WHATSAPP_PHONE_ID: "123456",
    WHATSAPP_ACCESS_TOKEN: "jeton-meta",
    WHATSAPP_TEMPLATE_NAME: "annonce_ecole",
    WHATSAPP_TEMPLATE_ATTENDANCE: "absence_eleve",
    SMS_WEBHOOK_URL: "https://sms.fournisseur.example/send",
    VAPID_SUBJECT: "mailto:exploitation@edupilot.test",
};
let schoolId: string;
let muter: string;
let other: string;

const waJobs = () => prisma.backgroundJob.count({ where: { schoolId, type: "whatsapp.send" } });

beforeAll(async () => {
    for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    schoolId = (await createSchool("prefs")).id;
    const mk = async (label: string) =>
        (await prisma.user.create({ data: { email: `${uniqueCode(label)}@integration.test`, password: "x", firstName: "P", lastName: label, role: "PARENT", schoolId } })).id;
    muter = await mk("muter");
    other = await mk("other");
    for (const userId of [muter, other]) {
        await prisma.pushSubscription.create({ data: { userId, endpoint: `https://fcm.googleapis.com/fcm/send/${uniqueCode("e")}`, p256dh: "p", auth: "a" } });
    }
}, 120_000);

afterAll(async () => {
    await prisma.backgroundJob.deleteMany({ where: { schoolId } });
    await prisma.communicationLog.deleteMany({ where: { schoolId } });
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("réglage par thème et par canal", () => {
    it("la personne enregistre ses choix ; une clé inventée est ignorée", async () => {
        actAs(sessionFor("PARENT", schoolId, muter));
        const res = await callRoute(prefs.PUT, { method: "PUT", path: "/api/user/notification-preferences", body: { muted: ["FAMILY:PAIEMENTS", "PUSH:NOTES", "PUSH:SECURITE"] } });
        expect(res.status).toBe(200);
        expect((res.body as { muted: string[] }).muted).toEqual(["FAMILY:PAIEMENTS", "PUSH:NOTES"]);
        const read = await callRoute(prefs.GET, { path: "/api/user/notification-preferences" });
        expect((read.body as { muted: string[] }).muted).toEqual(["FAMILY:PAIEMENTS", "PUSH:NOTES"]);
    });

    it("WhatsApp/SMS : thème coupé → rien ne part ; autre thème, message à secret et autre parent → envoyés", async () => {
        const before = await waJobs();
        const result = await runAsSystem("test", () => queueFamilyMessages([
            { phone: "+22997000001", message: "Rappel de paiement", kind: "PAYMENT", schoolId, userId: muter, smsFallback: true },
            { phone: "+22997000001", message: "Absence ce matin", kind: "ATTENDANCE", schoolId, userId: muter, smsFallback: true },
            { phone: "+22997000001", message: "Code 123456", kind: "PAYMENT", schoolId, userId: muter, smsFallback: true, sensitive: true },
            { phone: "+22997000002", message: "Rappel de paiement", kind: "PAYMENT", schoolId, userId: other, smsFallback: true },
        ]));
        expect(result.skipped).toBe(1);
        expect((await waJobs()) - before).toBe(3);
    });

    it("push : notification de notes coupée pour cette personne seulement ; paiement toujours envoyé", async () => {
        const item = (userId: string, type: string) => ({ userId, title: "T", body: "B", link: null, notificationId: null, type });
        const before = await prisma.backgroundJob.findMany({ where: { type: "push.send" }, select: { id: true } });
        await queuePushForItems([item(muter, "GRADE"), item(muter, "PAYMENT"), item(other, "GRADE")], false);
        const jobs = await prisma.backgroundJob.findMany({ where: { type: "push.send", id: { notIn: before.map((b) => b.id) } } });
        const sent = jobs.flatMap((j) => (j.payload as { items: Array<{ userId: string; type: string }> }).items);
        expect(sent).toEqual(expect.arrayContaining([expect.objectContaining({ userId: muter, type: "PAYMENT" }), expect.objectContaining({ userId: other, type: "GRADE" })]));
        expect(sent.some((i) => i.userId === muter && i.type === "GRADE")).toBe(false);
        await prisma.backgroundJob.deleteMany({ where: { id: { in: jobs.map((j) => j.id) } } });
    });
});
