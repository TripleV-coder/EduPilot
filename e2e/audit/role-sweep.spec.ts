/**
 * Recette phase 06 : parcours par rôle (9 rôles) sur chaque page du menu,
 * en 1440 px et en 390 px. Vérifie statut HTTP, erreurs console, texte
 * technique visible (undefined/NaN/Invalid Date) et débordement horizontal.
 * Hors CI : ROLE_SWEEP=1.
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { navForRole } from "../../src/components/edu-shell/role-nav";

const AUTH_DIR = path.join(__dirname, "..", ".auth");
const OUT = path.join(process.cwd(), "test-results", "role-sweep.json");

const ROLES: Array<{ key: string; role: string; file: string }> = [
    { key: "super-admin", role: "SUPER_ADMIN", file: "super-admin.json" },
    { key: "network-admin", role: "NETWORK_ADMIN", file: "network-admin.json" },
    { key: "school-admin", role: "SCHOOL_ADMIN", file: "admin.json" },
    { key: "director", role: "DIRECTOR", file: "director.json" },
    { key: "teacher", role: "TEACHER", file: "teacher.json" },
    { key: "student", role: "STUDENT", file: "student.json" },
    { key: "parent", role: "PARENT", file: "parent.json" },
    { key: "accountant", role: "ACCOUNTANT", file: "accountant.json" },
    { key: "staff", role: "STAFF", file: "staff.json" },
];

type Report = {
    role: string;
    width: number;
    url: string;
    status: number | null;
    finalUrl: string;
    consoleErrors: string[];
    failedApi: string[];
    technicalText: string[];
    overflowPx: number;
};

const reports: Report[] = [];

async function inspect(page: Page, role: string, url: string, width: number) {
    const consoleErrors: string[] = [];
    const failedApi: string[] = [];
    const onConsole = (msg: import("@playwright/test").ConsoleMessage) => {
        if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300));
    };
    const onResponse = (res: import("@playwright/test").Response) => {
        const u = new URL(res.url());
        if (!u.pathname.startsWith("/api/")) return;
        if (res.status() >= 400) failedApi.push(`${res.status()} ${res.request().method()} ${u.pathname}${u.search}`);
    };
    page.on("console", onConsole);
    page.on("response", onResponse);

    const started = Date.now();
    let status: number | null = null;
    try {
        const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
        status = res?.status() ?? null;
        await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
        await page.waitForTimeout(900);
    } catch (e) {
        consoleErrors.push(`navigation: ${(e as Error).message.slice(0, 200)}`);
    }
    void started;

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const overflowPx = await page
        .evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        .catch(() => -1);
    const bodyText = await page.evaluate(() => document.body.innerText).catch(() => "");
    const technicalText = ["undefined", "NaN", "Invalid Date"].filter((word) => bodyText.includes(word));

    page.off("console", onConsole);
    page.off("response", onResponse);
    reports.push({
        role,
        width,
        url,
        status,
        finalUrl: page.url().replace(/^https?:\/\/[^/]+/, ""),
        consoleErrors,
        failedApi,
        technicalText,
        overflowPx,
    });
}

test.describe.configure({ mode: "serial" });
test.skip(!process.env.ROLE_SWEEP, "Parcours par rôle : ROLE_SWEEP=1");
test.setTimeout(2 * 60 * 60 * 1000);

for (const r of ROLES) {
    test(`${r.key} — pages du menu`, async ({ browser }) => {
        const context = await browser.newContext({
            storageState: path.join(AUTH_DIR, r.file),
            viewport: { width: 1440, height: 900 },
        });
        const page = await context.newPage();
        const urls = [...new Set(["/dashboard", ...navForRole(r.role).map((l) => l.href)])];
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
            for (const url of urls) await inspect(page, r.key, url, width);
        }
        await context.close();
    });
}

test.afterAll(() => {
    mkdirSync(path.dirname(OUT), { recursive: true });
    writeFileSync(OUT, JSON.stringify(reports, null, 2));
    const bad = reports.filter(
        (r) => r.status !== 200 || r.consoleErrors.length || r.failedApi.length || r.technicalText.length || r.overflowPx > 0,
    );
    expect(bad, `${bad.length} page(s) en échec — voir ${OUT}`).toEqual([]);
});
