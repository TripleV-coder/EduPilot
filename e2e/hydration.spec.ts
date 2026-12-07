import { test, expect, type Browser } from "@playwright/test";
import path from "node:path";

/**
 * Garde-fou d'hydratation (phase 01, C4) : le HTML rendu par le serveur doit
 * être identique au premier rendu du navigateur. Une différence produit les
 * erreurs React #418 / #423 / #425 (version de production) ou « Hydration
 * failed » (développement), et React refait alors toute la page côté client.
 *
 * Pages de l'accueil et de l'analyse, plus les pages réservées au
 * SUPER_ADMIN qui renvoient vers l'accueil, pour trois rôles.
 */
const HYDRATION = /Minified React error #(418|423|425)|Hydration failed|hydrat/i;

const ROUTES = [
    "/dashboard",
    "/dashboard/analytics",
    "/dashboard/root-control",
    "/dashboard/system/info",
    "/dashboard/students",
    "/dashboard/grades",
    "/dashboard/finance",
    "/dashboard/settings",
];

const ROLES = [
    { role: "SCHOOL_ADMIN", state: "admin.json" },
    { role: "TEACHER", state: "teacher.json" },
    { role: "PARENT", state: "parent.json" },
];

async function hydrationErrors(browser: Browser, state: string, role: string): Promise<string[]> {
    const context = await browser.newContext({ storageState: path.join(__dirname, ".auth", state) });
    const page = await context.newPage();
    const found: string[] = [];
    let current = "";
    page.on("pageerror", (error) => {
        if (HYDRATION.test(error.message)) found.push(`${role} ${current} : ${error.message.split("\n")[0]}`);
    });
    page.on("console", (message) => {
        if (message.type() === "error" && HYDRATION.test(message.text())) {
            found.push(`${role} ${current} : ${message.text().split("\n")[0]}`);
        }
    });
    for (const route of ROUTES) {
        current = route;
        await page.goto(route, { waitUntil: "load" });
        await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
    }
    await context.close();
    return found;
}

for (const { role, state } of ROLES) {
    test(`aucune erreur d'hydratation (${role})`, async ({ browser }) => {
        test.setTimeout(180_000);
        expect(await hydrationErrors(browser, state, role)).toEqual([]);
    });
}
