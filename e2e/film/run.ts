/**
 * Tournage d'un film de démonstration (phase 08).
 *
 *   DEMO_DATABASE_URL=<base jetable de la démo> DEMO_BASE_URL=http://localhost:3104 \
 *     npx tsx e2e/film/run.ts F2 [F0 …]
 *
 * Pour chaque film : écran virtuel Xvfb :99, démonstration reconstruite (scripts/demo), puis
 * chaque scène est préchauffée hors caméra et filmée. Une scène en erreur fait refaire tout le
 * film sur une base neuve ; au deuxième échec, arrêt et rapport (aucun film avec une erreur).
 * Une scène qui attend une action humaine (BlockedScene) est consignée, jamais simulée.
 * Sortie : e2e/film/output/<film>/scene-NN-<nom>.mkv et manifest.json (lu par montage.ts).
 */
import { PrismaClient } from "@prisma/client";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DISPLAY, Film, type SceneResult } from "./engine";
import { BlockedScene, type FilmDef, type FilmState } from "./scenes/common";
import { FILMS } from "./scenes/films";

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "e2e/film/output");
const DEMO_DB = process.env.DEMO_DATABASE_URL;
if (!DEMO_DB) throw new Error("DEMO_DATABASE_URL est requis (base jetable de la démonstration).");

// Le serveur signe les QR avec NEXTAUTH_SECRET (.env) : on ne lit QUE cette valeur, jamais la base de .env.
const envFile = readFileSync(path.join(ROOT, ".env"), "utf8");
const secret = /^NEXTAUTH_SECRET=["']?([^"'\n]+)["']?$/m.exec(envFile)?.[1];
if (!secret) throw new Error("NEXTAUTH_SECRET introuvable dans .env");
process.env.NEXTAUTH_SECRET = secret;
process.env.DATABASE_URL = DEMO_DB;

const db = new PrismaClient({ datasources: { db: { url: DEMO_DB } } });

export interface Manifest {
    id: string;
    title: string;
    filmedAt: string;
    scenes: Array<SceneResult & { chapter?: string }>;
    blocked: string[];
}

function ensureDisplay() {
    const socket = `/tmp/.X11-unix/X${DISPLAY.replace(":", "")}`;
    if (existsSync(socket)) return;
    const xvfb = spawn("Xvfb", [DISPLAY, "-screen", "0", "1920x1080x24", "-nolisten", "tcp"], { detached: true, stdio: "ignore" });
    xvfb.unref();
    const until = Date.now() + 5000;
    while (!existsSync(socket) && Date.now() < until) spawnSync("sleep", ["0.1"]);
    if (!existsSync(socket)) throw new Error("Xvfb n'a pas démarré");
}

function reseed() {
    const res = spawnSync(process.execPath, ["scripts/demo/seed-demo.mjs"], { cwd: ROOT, env: { ...process.env, DATABASE_URL: DEMO_DB }, encoding: "utf8" });
    if (res.status !== 0) throw new Error(`Démonstration non reconstruite :\n${res.stdout?.slice(-1500)}\n${res.stderr?.slice(-1500)}`);
    console.log(`  démonstration reconstruite (${/durée\s+:\s+(\d+s)/.exec(res.stdout)?.[1] ?? "?"})`);
}

function makeState(): FilmState {
    return {
        resolve: {
            async bulletinVerifyPath(className, studentLabel) {
                const klass = await db.class.findFirstOrThrow({ where: { name: className }, select: { id: true, schoolId: true } });
                const period = await db.period.findFirstOrThrow({ where: { academicYear: { schoolId: klass.schoolId, isCurrent: true }, sequence: 1 }, select: { id: true } });
                const words = studentLabel.split(/\s+/).filter(Boolean);
                const enrolled = await db.enrollment.findMany({ where: { classId: klass.id }, select: { student: { select: { id: true, user: { select: { firstName: true, lastName: true } } } } } });
                const student = enrolled.map((e) => e.student).find((s) => words.every((w) => [s.user.firstName, s.user.lastName].includes(w)));
                if (!student) throw new Error(`Élève « ${studentLabel} » introuvable en ${className}`);
                const signature = await db.documentSignature.findFirst({
                    where: { docType: "REPORT_CARD", docId: `${student.id}:${period.id}`, supersededAt: null },
                    select: { id: true },
                });
                if (!signature) throw new Error(`Bulletin de ${studentLabel} non signé`);
                const { verificationPath } = await import("../../src/lib/bulletins/seal");
                return verificationPath(signature.id, { NEXTAUTH_SECRET: secret, NODE_ENV: "production" });
            },
            async latestReceiptVerifyPath() {
                const payment = await db.payment.findFirst({ where: { method: "CASH", receiptNumber: { not: null } }, orderBy: { createdAt: "desc" }, select: { id: true } });
                if (!payment) throw new Error("Aucun reçu à vérifier");
                const { receiptToken } = await import("../../src/lib/finance/receipt-verification");
                const token = receiptToken(payment.id);
                if (!token) throw new Error("Jeton de reçu indisponible");
                return `/verifier-recu/${encodeURIComponent(token)}`;
            },
            async primaryStudentPath() {
                const student = await db.studentProfile.findFirstOrThrow({ where: { school: { code: "DEMO-PRI" } }, select: { id: true } });
                return `/dashboard/students/${student.id}`;
            },
        },
    };
}

async function shoot(def: FilmDef): Promise<Manifest> {
    const dir = path.join(OUT, def.id);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const state = makeState();
    const manifest: Manifest = { id: def.id, title: def.title, filmedAt: new Date().toISOString(), scenes: [], blocked: [] };
    for (const [i, scene] of def.scenes.entries()) {
        const rush = path.join(dir, `scene-${String(i + 1).padStart(2, "0")}-${scene.name}.mkv`);
        const film = await Film.open(scene.kind);
        film.pace = def.pace ?? 1;
        try {
            if (scene.account) await film.login(scene.account);
            for (const url of scene.warm ?? []) await film.warm(url);
            await film.warm(typeof scene.start === "string" ? scene.start : await scene.start(state));
            await film.startCapture(rush);
            try {
                await scene.play(film, state);
            } catch (error) {
                await film.stopCapture().catch(() => {});
                if (error instanceof BlockedScene) {
                    manifest.blocked.push(`${scene.name} : ${error.message}`);
                    rmSync(rush, { force: true });
                    console.log(`  ⏸ ${scene.name} — ${error.message}`);
                    continue;
                }
                throw error;
            }
            const { cues, stats, duration } = await film.stopCapture();
            const errors = film.takeErrors().filter((e) => !(scene.allow && scene.allow.test(e)));
            if (errors.length) throw new Error(`Erreurs pendant « ${scene.name} » :\n  ${errors.join("\n  ")}`);
            manifest.scenes.push({ name: scene.name, kind: scene.kind, rush, duration, cues, stats, errors, chapter: scene.chapter });
            console.log(`  ✓ ${scene.name} (${duration.toFixed(1)} s, ${stats.frames} images, ${stats.dup} doublées, ${stats.drop} perdues)`);
        } finally {
            await film.close().catch(() => {});
        }
    }
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
    return manifest;
}

async function main() {
    const ids = process.argv.slice(2);
    const films = ids.length ? FILMS.filter((f) => ids.includes(f.id)) : FILMS;
    if (films.length === 0) throw new Error(`Films inconnus : ${ids.join(", ")}`);
    ensureDisplay();
    for (const def of films) {
        console.log(`${def.id} — ${def.title}`);
        for (let attempt = 1; ; attempt++) {
            reseed();
            try {
                const m = await shoot(def);
                console.log(`  ${def.id} tourné : ${m.scenes.length} scène(s)${m.blocked.length ? `, ${m.blocked.length} en attente d'une action humaine` : ""}`);
                break;
            } catch (error) {
                console.error(`  ✗ tentative ${attempt} : ${error instanceof Error ? error.message : error}`);
                if (attempt >= 2) throw new Error(`${def.id} : deux échecs, film abandonné (aucun film avec une erreur).`);
            }
        }
    }
}

main()
    .then(() => db.$disconnect())
    .catch(async (error) => {
        console.error(error instanceof Error ? error.message : error);
        await db.$disconnect();
        process.exit(1);
    });
