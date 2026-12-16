/**
 * Moteur de tournage des films de démonstration (phase 08, docs/reprise/SPEC_VIDEOS.md §2).
 *
 * On filme l'ÉCRAN d'un Chromium réel (Xvfb :99, capture ffmpeg x11grab à 60 images/s, sans
 * perte), pas la page : l'enregistrement de Playwright saccade. Le moteur joue une personne
 * calme : curseur visible qui glisse vers sa cible, onde de clic, frappe à vitesse humaine,
 * défilement doux, mise en avant, pauses de lecture. Les légendes sont horodatées sur le temps
 * réel de la capture (incrustées au montage). Toute erreur console, réponse ≥ 400 ou erreur
 * d'hydratation pendant une scène fait échouer la scène : aucun film ne garde une erreur.
 */
import { chromium, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const BASE_URL = process.env.DEMO_BASE_URL || "http://localhost:3104";
export const DISPLAY = process.env.FILM_DISPLAY || ":99";
const PASSWORD = "DemoEduPilot!2026";
const DOMAIN = "demo.edupilot.invalid";

export type Kind = "desktop" | "phone";

/** Fenêtre et échelle : 1745 × 982 à 1,1 = 1920 × 1080 à l'écran ; téléphone 390 × 844 à 1,2. */
export const WINDOW: Record<Kind, { width: number; height: number; scale: number }> = {
    desktop: { width: 1745, height: 982, scale: 1.1 },
    phone: { width: 390, height: 844, scale: 1.2 },
};
/** Zone du téléphone dans la capture (pixels d'écran), recadrée au montage. */
export const PHONE_CROP = { x: 0, y: 0, width: 468, height: 1013 };

export interface Cue { start: number; end: number; text: string }
export interface CaptureStats { frames: number; dup: number; drop: number }
export interface SceneResult {
    name: string;
    kind: Kind;
    rush: string;
    duration: number;
    cues: Cue[];
    stats: CaptureStats;
    errors: string[];
}

/** Graine fixe : la même frappe à chaque tournage. */
function seeded(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ── Capture d'écran ────────────────────────────────────────────────────────────────────────
export class Capture {
    private ff: ChildProcessWithoutNullStreams | null = null;
    private log = "";
    t0 = 0;

    async start(file: string): Promise<void> {
        mkdirSync(path.dirname(file), { recursive: true });
        this.log = "";
        this.ff = spawn("ffmpeg", [
            "-y", "-loglevel", "error", "-stats",
            "-f", "x11grab", "-draw_mouse", "0", "-framerate", "60", "-video_size", "1920x1080", "-i", DISPLAY,
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "0", file,
        ]);
        this.ff.stderr.on("data", (d: Buffer) => (this.log += d.toString()));
        // Le temps zéro des légendes est la première image réellement écrite.
        const started = Date.now();
        while (!/frame=\s*\d+/.test(this.log)) {
            if (Date.now() - started > 10_000) throw new Error(`Capture impossible : ${this.log.slice(-300)}`);
            await new Promise((r) => setTimeout(r, 20));
        }
        const first = Number(/frame=\s*(\d+)/.exec(this.log)?.[1] ?? 0);
        this.t0 = Date.now() - (first / 60) * 1000;
    }

    now(): number {
        return (Date.now() - this.t0) / 1000;
    }

    async stop(): Promise<CaptureStats> {
        const ff = this.ff;
        if (!ff) return { frames: 0, dup: 0, drop: 0 };
        ff.stdin.write("q");
        await new Promise((r) => ff.on("close", r));
        this.ff = null;
        const last = this.log.split("\r").filter((l) => l.includes("frame=")).at(-1) ?? "";
        const num = (key: string) => Number(new RegExp(`${key}=\\s*(\\d+)`).exec(last)?.[1] ?? 0);
        return { frames: num("frame"), dup: num("dup"), drop: num("drop") };
    }
}

// ── Navigateur ─────────────────────────────────────────────────────────────────────────────
const PHONE_UA =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

/** Aides injectées dans la page : curseur, onde, contact du doigt, halo. Rien avant l'hydratation. */
const PAGE_HELPERS = `
(() => {
  if (window.__film) return;
  const KIND = window.__filmKind || "desktop";
  const ARROW = '<svg width="28" height="28" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))"><path d="M5 3 L5 23 L10.5 18 L14 26 L17.5 24.5 L14 16.8 L21 16.8 Z" fill="#111827" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const host = () => {
    let el = document.getElementById("__film_layer");
    if (!el) {
      el = document.createElement("div");
      el.id = "__film_layer";
      el.setAttribute("aria-hidden", "true");
      el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
      document.body.appendChild(el);
    }
    return el;
  };
  const pos = () => JSON.parse(sessionStorage.getItem("__film_pos") || "null") || { x: innerWidth * 0.62, y: innerHeight * 0.55 };
  const cursor = () => {
    let c = document.getElementById("__film_cursor");
    if (!c) {
      c = document.createElement("div");
      c.id = "__film_cursor";
      c.style.cssText = "position:absolute;left:0;top:0;width:28px;height:28px;will-change:transform";
      c.innerHTML = KIND === "desktop" ? ARROW : "";
      host().appendChild(c);
      const p = pos();
      c.style.transform = "translate(" + p.x + "px," + p.y + "px)";
    }
    return c;
  };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  window.__film = {
    ensure() { cursor(); },
    move(x, y, ms) {
      const c = cursor();
      const from = pos();
      return new Promise((resolve) => {
        const t0 = performance.now();
        const step = (now) => {
          const t = Math.min(1, (now - t0) / ms);
          const k = ease(t);
          const cx = from.x + (x - from.x) * k;
          const cy = from.y + (y - from.y) * k;
          c.style.transform = "translate(" + cx + "px," + cy + "px)";
          if (t < 1) requestAnimationFrame(step);
          else { sessionStorage.setItem("__film_pos", JSON.stringify({ x, y })); resolve(true); }
        };
        requestAnimationFrame(step);
      });
    },
    ripple(x, y) {
      const r = document.createElement("div");
      const touch = KIND === "phone";
      const size = touch ? 46 : 38;
      r.style.cssText = "position:absolute;left:" + (x - size / 2) + "px;top:" + (y - size / 2) + "px;width:" + size + "px;height:" + size + "px;border-radius:50%;" +
        (touch ? "background:rgba(37,99,235,.28);border:2px solid rgba(37,99,235,.55);" : "border:3px solid #2563EB;") +
        "transform:scale(.4);opacity:1;transition:transform 400ms ease-out,opacity 400ms ease-out";
      host().appendChild(r);
      requestAnimationFrame(() => { r.style.transform = "scale(1.35)"; r.style.opacity = "0"; });
      setTimeout(() => r.remove(), 450);
    },
    highlight(x, y, w, h) {
      const d = document.createElement("div");
      d.className = "__film_halo";
      d.style.cssText = "position:absolute;left:" + (x - 6) + "px;top:" + (y - 6) + "px;width:" + (w + 12) + "px;height:" + (h + 12) + "px;border:3px solid #2563EB;border-radius:12px;" +
        "box-shadow:0 0 0 9999px rgba(15,23,42,.35);opacity:0;transition:opacity 300ms ease";
      host().appendChild(d);
      requestAnimationFrame(() => (d.style.opacity = "1"));
    },
    unhighlight() {
      document.querySelectorAll(".__film_halo").forEach((d) => { d.style.opacity = "0"; setTimeout(() => d.remove(), 320); });
    },
  };
})();
`;

/** Erreurs console attendues quand le réseau est coupé exprès (scène hors connexion). */
const OFFLINE_NOISE = /ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError|net::ERR_|Load failed/i;

type FilmWindow = Window & {
    __film: {
        ensure(): void;
        move(x: number, y: number, ms: number): Promise<void>;
        ripple(x: number, y: number): void;
        highlight(x: number, y: number, w: number, h: number): void;
        unhighlight(): void;
    };
};

export class Film {
    readonly kind: Kind;
    readonly ctx: BrowserContext;
    page: Page;
    readonly capture = new Capture();
    private cues: Cue[] = [];
    private openCue: { start: number; text: string } | null = null;
    private errors: string[] = [];
    private offline = false;
    private rand = seeded(20261214);
    /** Rythme de lecture (1 = spécification ; plus lent pour le film principal, projeté en salle). */
    pace = 1;

    private constructor(kind: Kind, ctx: BrowserContext, page: Page) {
        this.kind = kind;
        this.ctx = ctx;
        this.page = page;
    }

    static async open(kind: Kind): Promise<Film> {
        const w = WINDOW[kind];
        const dir = mkdtempSync(path.join(os.tmpdir(), "edupilot-film-"));
        mkdirSync(path.join(dir, "Default"), { recursive: true });
        // Ni proposition de traduction, ni d'enregistrement du mot de passe, à l'écran.
        writeFileSync(path.join(dir, "Default", "Preferences"), JSON.stringify({
            translate: { enabled: false },
            intl: { accept_languages: "fr-FR,fr" },
            credentials_enable_service: false,
            profile: { password_manager_enabled: false, password_manager_leak_detection: false },
        }));
        const ctx = await chromium.launchPersistentContext(dir, {
            headless: false,
            viewport: null,
            locale: "fr-FR",
            timezoneId: "Africa/Porto-Novo",
            ...(kind === "phone" ? { hasTouch: true, userAgent: PHONE_UA } : {}),
            env: { ...process.env, DISPLAY, WAYLAND_DISPLAY: "", LANG: "fr_FR.UTF-8", LANGUAGE: "fr" },
            args: [
                "--ozone-platform=x11",
                "--window-position=0,0",
                `--window-size=${w.width},${w.height}`,
                `--force-device-scale-factor=${w.scale}`,
                "--app=data:text/html,",
                "--disable-features=Translate,TranslateUI,PasswordManagerOnboarding,AutofillServerCommunication",
                "--enable-features=OverlayScrollbar",
                "--lang=fr-FR",
                "--no-first-run",
                "--no-default-browser-check",
                "--hide-crash-restore-bubble",
            ],
        });
        // Bandeau des cookies déjà accepté : rien ne masque le bas de l'écran pendant le film.
        await ctx.addInitScript(`try{localStorage.setItem("edupilot_cookie_consent","1")}catch(e){};window.__filmKind=${JSON.stringify(kind)};`);
        await ctx.addInitScript(PAGE_HELPERS);
        const page = ctx.pages()[0] ?? (await ctx.newPage());
        const film = new Film(kind, ctx, page);
        film.watch(page);
        return film;
    }

    private watch(page: Page) {
        page.on("console", (msg) => {
            if (msg.type() !== "error") return;
            const text = msg.text();
            if (this.offline && OFFLINE_NOISE.test(text)) return;
            this.errors.push(`console : ${text.slice(0, 200)}`);
        });
        page.on("pageerror", (e) => this.errors.push(`erreur JS : ${String(e).slice(0, 200)}`));
        // Confirmation native (« Valider le conseil de classe ? ») : la personne lit, puis accepte.
        page.on("dialog", (dialog) => void this.wait(1200).then(() => dialog.accept()).catch(() => {}));
        page.on("response", (res) => {
            const url = new URL(res.url());
            if (url.origin !== new URL(BASE_URL).origin) return;
            if (res.status() >= 400) this.errors.push(`HTTP ${res.status()} ${res.request().method()} ${url.pathname}`);
        });
    }

    /** Erreurs relevées depuis le dernier appel (avant la capture, elles ne comptent pas). */
    takeErrors(): string[] {
        const e = this.errors;
        this.errors = [];
        return e;
    }

    async close() {
        await this.ctx.close();
    }

    private async ensureHelpers() {
        await this.page.evaluate(() => (window as unknown as FilmWindow).__film.ensure()).catch(() => {});
    }

    // ── Avant la capture ──────────────────────────────────────────────────────────────────
    async login(account: string): Promise<void> {
        await this.page.goto(`${BASE_URL}/login`);
        await this.page.locator("#email").fill(`${account}@${DOMAIN}`);
        await this.page.locator("#password").fill(PASSWORD);
        await this.page.getByRole("button", { name: /se connecter/i }).click();
        await this.page.waitForURL(/\/dashboard/, { timeout: 30_000 });
        await this.settle();
        await this.dismissQuickStart();
    }

    /** « Démarrage rapide » refermé (mémorisé par le navigateur pour ce compte). */
    async dismissQuickStart(): Promise<void> {
        const close = this.page.locator('[aria-label="Démarrage rapide"]').getByRole("button", { name: "Fermer" });
        if (await close.waitFor({ state: "visible", timeout: 3000 }).then(() => true).catch(() => false)) {
            await close.click().catch(() => {});
            await this.wait(400);
        }
    }

    /** Ouvre une page sans la filmer (préchauffage, point de départ d'une scène). */
    async warm(url: string): Promise<void> {
        await this.page.goto(`${BASE_URL}${url}`);
        await this.settle();
    }

    // ── Capture ───────────────────────────────────────────────────────────────────────────
    async startCapture(file: string): Promise<void> {
        await this.ensureHelpers();
        this.takeErrors();
        this.cues = [];
        this.openCue = null;
        await this.capture.start(file);
        await this.wait(600);
    }

    async stopCapture(): Promise<{ cues: Cue[]; stats: CaptureStats; duration: number }> {
        await this.wait(800);
        this.closeCue();
        const duration = this.capture.now();
        const stats = await this.capture.stop();
        return { cues: this.cues, stats, duration };
    }

    // ── Légendes ──────────────────────────────────────────────────────────────────────────
    caption(text: string): void {
        if (text.length > 84) throw new Error(`Légende trop longue (${text.length} > 84) : ${text}`);
        this.closeCue();
        this.openCue = { start: this.capture.now(), text };
    }

    private closeCue() {
        if (!this.openCue) return;
        this.cues.push({ ...this.openCue, end: this.capture.now() });
        this.openCue = null;
    }

    // ── Gestes ────────────────────────────────────────────────────────────────────────────
    wait(ms: number) {
        return this.page.waitForTimeout(ms);
    }

    /** Plus rien ne charge : ni aria-busy, ni squelette, ni roue, ni « Chargement… » ; puis deux images. */
    async settle(timeout = 12_000): Promise<void> {
        await this.page.waitForLoadState("domcontentloaded").catch(() => {});
        await this.page
            .waitForFunction(
                () => {
                    const busy = [...document.querySelectorAll('[aria-busy="true"], .animate-pulse, .animate-spin')].filter((el) => {
                        const r = (el as HTMLElement).getBoundingClientRect();
                        return r.width > 0 && r.height > 0;
                    });
                    // Roues et squelettes de l'application : animations CSS (eduflowSpin, pulse…), pas seulement des classes.
                    const spinning = document.getAnimations().some((a) => {
                        const name = (a as CSSAnimation).animationName ?? "";
                        const target = (a.effect as KeyframeEffect | null)?.target as HTMLElement | null;
                        if (a.playState !== "running" || !/spin|pulse|shimmer|skeleton/i.test(name) || !target) return false;
                        if (target.closest("#__film_layer")) return false;
                        const r = target.getBoundingClientRect();
                        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
                    });
                    return busy.length === 0 && !spinning && !/Chargement(…|\.\.\.)/.test(document.querySelector("main")?.textContent ?? "");
                },
                undefined,
                { timeout },
            )
            .catch(() => {});
        await this.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))).catch(() => {});
    }

    /** Pause de lecture : max(1,5 s ; 40 ms par mot de la zone), au plus 4 s. */
    async read(target?: Locator): Promise<void> {
        const text = target ? await target.innerText().catch(() => "") : await this.page.locator("main").first().innerText().catch(() => "");
        const words = text.split(/\s+/).filter(Boolean).length;
        await this.wait(Math.min(4000, Math.max(1500, words * 40)) * this.pace);
    }

    async goto(url: string): Promise<void> {
        await this.page.goto(`${BASE_URL}${url}`);
        await this.settle();
        await this.ensureHelpers();
    }

    private async center(target: Locator) {
        await target.waitFor({ state: "visible", timeout: 15_000 });
        const box = await target.boundingBox();
        if (!box) throw new Error("Cible sans position à l'écran");
        return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
    }

    /** Défilement doux jusqu'à la cible, centrée. */
    async scrollTo(target: Locator): Promise<void> {
        await target.waitFor({ state: "visible", timeout: 15_000 });
        const inView = await target.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return r.top >= 70 && r.bottom <= innerHeight - 90;
        });
        if (inView) return;
        await target.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
        await this.wait(700);
    }

    /** Le curseur glisse vers la cible (700 ms, ease-in-out), s'arrête 250 ms. */
    async pointAt(target: Locator): Promise<{ x: number; y: number }> {
        await this.scrollTo(target);
        const { x, y } = await this.center(target);
        if (this.kind === "desktop") {
            await this.ensureHelpers();
            await this.page.evaluate(([px, py]) => (window as unknown as FilmWindow).__film.move(px, py, 700), [x, y]);
            await this.wait(250);
        } else {
            await this.wait(350);
        }
        return { x, y };
    }

    private async ripple(x: number, y: number) {
        await this.page.evaluate(([px, py]) => (window as unknown as FilmWindow).__film.ripple(px, py), [x, y]).catch(() => {});
    }

    async click(target: Locator, opts: { settle?: boolean } = {}): Promise<void> {
        const { x, y } = await this.pointAt(target);
        await Promise.all([this.ripple(x, y), this.kind === "phone" ? target.tap() : target.click()]);
        if (opts.settle !== false) await this.settle();
        await this.ensureHelpers();
        await this.wait(350);
    }

    /** Liste déroulante native : le curseur va dessus, puis le choix est fait (sans menu système). */
    async select(target: Locator, label: string): Promise<void> {
        const { x, y } = await this.pointAt(target);
        await this.ripple(x, y);
        await target.selectOption({ label });
        await this.settle();
        await this.wait(500);
    }

    /** Frappe humaine : 300 ms d'attente, puis 55 à 90 ms par caractère. */
    async type(target: Locator, text: string, opts: { clear?: boolean } = {}): Promise<void> {
        const { x, y } = await this.pointAt(target);
        await Promise.all([this.ripple(x, y), this.kind === "phone" ? target.tap() : target.click()]);
        if (opts.clear) await target.fill("");
        await this.wait(300);
        for (const ch of text) {
            await this.page.keyboard.type(ch);
            await this.wait(55 + Math.round(this.rand() * 35));
        }
    }

    /** Halo autour d'un élément commenté (fondu 300 ms), fond assombri autour. */
    async highlight(target: Locator, ms = 2200): Promise<void> {
        await this.scrollTo(target);
        const { box } = await this.center(target);
        await this.page.evaluate((b) => (window as unknown as FilmWindow).__film.highlight(b.x, b.y, b.width, b.height), box);
        await this.wait(ms * this.pace);
        await this.page.evaluate(() => (window as unknown as FilmWindow).__film.unhighlight());
        await this.wait(350);
    }

    /**
     * Zoom doux sur un détail au texte petit (spécification §2 : 1,0 → 1,35 en 1,2 s, maintien,
     * retour ; au plus un par scène). Mouvement de caméra seulement : la page est agrandie à
     * l'image, l'application et ses clics ne changent pas (le calque du curseur n'est pas agrandi).
     */
    async zoomOn(target: Locator, body: () => Promise<void>): Promise<void> {
        await this.scrollTo(target);
        const { x, y } = await this.center(target);
        const apply = (scale: number) =>
            this.page.evaluate(
                ({ cx, cy, scale }) => {
                    for (const el of [...document.body.children] as HTMLElement[]) {
                        if (el.id === "__film_layer" || el.tagName === "SCRIPT") continue;
                        const r = el.getBoundingClientRect();
                        el.style.transition = "transform 1200ms cubic-bezier(.45,0,.55,1)";
                        el.style.transformOrigin = `${cx - r.left}px ${cy - r.top}px`;
                        el.style.transform = scale === 1 ? "" : `scale(${scale})`;
                    }
                },
                { cx: x, cy: y, scale },
            );
        await apply(1.35);
        await this.wait(1300);
        try {
            await body();
        } finally {
            await apply(1);
            await this.wait(1300);
        }
    }

    /**
     * Un PDF produit par l'application (bulletin, reçu) s'ouvre ici, dans la même fenêtre, sans
     * barre d'outils et en pleine largeur, au lieu d'un nouvel onglet ou d'un téléchargement : le
     * film n'a qu'une fenêtre. Le document affiché est celui que l'application a produit.
     */
    async showPdfsInPlace(): Promise<void> {
        // Texte et non fonction : tsx ajouterait aux fonctions une aide (__name) absente de la page.
        await this.page.evaluate(`(() => {
            const show = (url) => {
                // Adresse blob: libérée juste après par l'application : on l'ouvre tout de suite.
                if (url.startsWith("blob:")) { location.href = url + "#toolbar=0&view=FitH"; return; }
                // Adresse data: (reçu) : décodée sur place, la politique de sécurité interdit fetch(data:).
                const comma = url.indexOf(",");
                const bin = atob(url.slice(comma + 1));
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                location.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })) + "#toolbar=0&view=FitH";
            };
            window.open = (url) => { if (url) show(String(url)); return null; };
            const click = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function () {
                if (this.download && this.href) return show(this.href);
                return click.call(this);
            };
        })()`);
    }

    /** Attend le PDF ouvert par showPdfsInPlace, puis le parcourt doucement de haut en bas. */
    async readPdf(steps = 4): Promise<void> {
        await this.page.waitForURL(/^blob:/, { timeout: 30_000, waitUntil: "commit" });
        await this.wait(2200);
        await this.page.mouse.move(960, 500);
        for (let i = 0; i < steps; i++) {
            await this.page.mouse.wheel(0, 140);
            await this.wait(700);
        }
        await this.wait(1500);
    }

    /** Coupe ou rétablit le réseau du navigateur (mode avion). */
    async setOffline(offline: boolean): Promise<void> {
        if (offline) this.offline = true;
        await this.ctx.setOffline(offline);
        // Les derniers échecs réseau arrivent juste après le retour : ignorés encore 4 s.
        if (!offline) setTimeout(() => (this.offline = false), 4000);
    }
}
