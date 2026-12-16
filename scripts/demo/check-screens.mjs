#!/usr/bin/env node
/**
 * Contrôle des écrans de la démonstration (phase 07, critère « aucun écran vide, aucun
 * graphique sans données » ; resservira avant chaque tournage de la phase 08).
 *
 *   DEMO_BASE_URL=http://localhost:3104 node scripts/demo/check-screens.mjs
 *
 * Se connecte avec les comptes de scripts/demo/seed-demo.ts et ouvre les pages des films
 * (docs/reprise/SPEC_VIDEOS.md §3-4), en 1920 px ou en téléphone (390 px) comme à l'écran.
 * Une page échoue si : statut HTTP ≥ 400, erreur JavaScript, requête d'API en échec, page
 * d'erreur, contenu principal vide, texte technique (undefined, NaN, Invalid Date), phrase
 * d'état vide (« Aucune donnée », « Aucun élève »…), ou graphique dessiné sans données.
 * Sortie : une ligne JSON par page, puis ÉCHECS=n ; code de sortie 1 s'il y a un échec.
 */
import { chromium } from "playwright";

const BASE = process.env.DEMO_BASE_URL || "http://localhost:3104";
const PASSWORD = "DemoEduPilot!2026";
const DOMAIN = "demo.edupilot.invalid";
const DESKTOP = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 844 };

const SCENES = [
  {
    who: "direction (F0, F1, F5)", email: "directeur.demo", viewport: DESKTOP,
    paths: ["/dashboard", "/dashboard/students", "/dashboard/attendance", "/dashboard/grades", "/dashboard/grades/councils",
      "/dashboard/grades/bulletins", "/dashboard/settings/bulletins", "/dashboard/finance", "/dashboard/analytics", "/dashboard/messages",
      "/dashboard/risks/failure"],
  },
  {
    who: "enseignant (F0, F2)", email: "prof.demo", viewport: PHONE,
    paths: ["/dashboard", "/dashboard/attendance", "/dashboard/grades", "/dashboard/grades/entry", "/dashboard/schedule"],
  },
  {
    who: "enseignant bureau (F0 notes)", email: "prof.demo", viewport: DESKTOP,
    paths: ["/dashboard/grades/entry", "/dashboard/grades/cahier"],
  },
  {
    who: "comptable (F3)", email: "comptable.demo", viewport: DESKTOP,
    paths: ["/dashboard", "/dashboard/finance", "/dashboard/finance/fees", "/dashboard/finance/reconciliation", "/dashboard/finance/reports", "/dashboard/accounting"],
  },
  {
    who: "parent (F0, F4)", email: "parent.demo", viewport: PHONE,
    paths: ["/dashboard", "/dashboard/grades", "/dashboard/attendance", "/dashboard/finance", "/dashboard/messages", "/dashboard/notifications"],
  },
  {
    who: "élève", email: "eleve.demo", viewport: PHONE,
    paths: ["/dashboard", "/dashboard/grades", "/dashboard/schedule", "/dashboard/attendance"],
  },
  {
    who: "réseau (F6)", email: "reseau.demo", viewport: DESKTOP,
    paths: ["/dashboard", "/dashboard/students", "/dashboard/finance"],
  },
];

// Texte technique, ou note écrite à l'anglaise (« 8.1/20 » au lieu de « 8,1/20 »).
const TECHNICAL = /\bundefined\b|\bNaN\b|Invalid Date|\[object Object\]|\b\d+\.\d+\s?\/\s?20\b/;
// « Aucun élève en difficulté détecté » est un message rassurant, pas une page vide.
const EMPTY_STATE = /Aucune donnée|Aucun élève(?! en difficulté)|Aucune note|Aucun paiement|Aucune classe|Aucun résultat|Aucune évaluation|Pas encore de données|Rien à afficher/i;
const ERROR_PAGE = /Une erreur est survenue|Application error|Internal Server Error|Page introuvable|Accès refusé/i;

async function login(page, email) {
  await page.goto(`${BASE}/login`);
  await page.locator("#email").fill(`${email}@${DOMAIN}`);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: /se connecter/i }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
}

async function inspect(page, path) {
  const jsErrors = [];
  const failedApi = [];
  const onError = (e) => jsErrors.push(String(e).slice(0, 200));
  const onResponse = (res) => {
    const url = new URL(res.url());
    if (url.pathname.startsWith("/api/") && res.status() >= 400) failedApi.push(`${res.status()} ${url.pathname}`);
  };
  page.on("pageerror", onError);
  page.on("response", onResponse);
  const response = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(800);
  const main = (await page.locator("main").first().innerText().catch(() => "")).trim();
  const h1 = (await page.locator("h1").first().innerText().catch(() => "")).trim();
  // Un graphique Recharts sans données garde son cadre mais aucune barre, ligne ni part.
  const emptyCharts = await page.evaluate(() =>
    [...document.querySelectorAll(".recharts-wrapper")].filter(
      (w) => !w.querySelector(".recharts-bar-rectangle path, .recharts-line-curve, .recharts-area-area, .recharts-pie-sector path, .recharts-scatter-symbol, .recharts-radar-polygon"),
    ).length,
  );
  page.off("pageerror", onError);
  page.off("response", onResponse);

  const problems = [];
  const status = response?.status() ?? 0;
  if (status >= 400) problems.push(`HTTP ${status}`);
  if (ERROR_PAGE.test(`${h1}\n${main}`)) problems.push(`page d'erreur : ${h1}`);
  if (main.length < 80) problems.push("contenu vide");
  const technical = main.match(TECHNICAL);
  if (technical) problems.push(`texte technique « ${technical[0]} »`);
  const empty = main.match(EMPTY_STATE);
  if (empty) problems.push(`état vide « ${empty[0]} »`);
  if (emptyCharts > 0) problems.push(`${emptyCharts} graphique(s) sans données`);
  if (jsErrors.length) problems.push(`erreur JS : ${jsErrors[0]}`);
  if (failedApi.length) problems.push(`API en échec : ${[...new Set(failedApi)].join(", ")}`);
  return { path, status, h1: h1.slice(0, 80), problems };
}

const browser = await chromium.launch();
let failures = 0;
try {
  for (const scene of SCENES) {
    const context = await browser.newContext({ viewport: scene.viewport, locale: "fr-FR" });
    const page = await context.newPage();
    await login(page, scene.email);
    for (const path of scene.paths) {
      const result = await inspect(page, path);
      if (result.problems.length) failures++;
      console.log(JSON.stringify({ qui: scene.who, largeur: scene.viewport.width, ...result }));
    }
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(`ÉCHECS=${failures}`);
process.exit(failures ? 1 : 0);
