/**
 * Contrôle qualité automatique des films (phase 08, docs/reprise/SPEC_VIDEOS.md §6).
 *
 *   npx tsx e2e/film/qc.ts F2 [F0 …]
 *
 * Pour chaque film monté : format (1920 × 1080, 60 images/s, H.264, yuv420p), images figées
 * plus de 6 s (freezedetect), images noires (blackdetect), images doublées ou perdues à la
 * capture (< 2 %), erreurs du moteur, scènes en attente d'une action humaine, durée, poids du
 * 720p. Écrit e2e/film/output/<film>/qc.json, des planches d'une image toutes les 3 s à
 * REGARDER (revue-NN.png), et le rapport docs/reprise/etat/videos-08.md (tous les films contrôlés).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Manifest } from "./run";
import { FILMS } from "./scenes/films";

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "e2e/film/output");
const REPORT = path.join(ROOT, "docs/reprise/etat/videos-08.md");

interface Check { name: string; ok: boolean; detail: string }
interface QcResult { id: string; title: string; ok: boolean; duration: number; files: string[]; checks: Check[]; blocked: string[]; review: string[] }

function run(cmd: string, args: string[]) {
    return spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

function probe(file: string) {
    const res = run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate,codec_name,profile,pix_fmt:format=duration", "-of", "json", file]);
    const j = JSON.parse(res.stdout) as { streams: Array<Record<string, string | number>>; format: { duration: string } };
    const s = j.streams[0];
    const [n, d] = String(s.r_frame_rate).split("/").map(Number);
    return { width: Number(s.width), height: Number(s.height), fps: n / (d || 1), codec: String(s.codec_name), profile: String(s.profile), pix: String(s.pix_fmt), duration: Number(j.format.duration) };
}

function detect(file: string, filter: string, key: RegExp): string[] {
    const res = run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-vf", filter, "-an", "-f", "null", "-"]);
    return res.stderr.split("\n").filter((l) => key.test(l));
}

function qc(id: string): QcResult {
    const dir = path.join(OUT, id);
    const def = FILMS.find((f) => f.id === id);
    if (!def) throw new Error(`Film inconnu : ${id}`);
    const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8")) as Manifest;
    const hd = path.join(dir, `${id}.1080p60.mp4`);
    const sd = path.join(dir, `${id}.720p30.mp4`);
    if (!existsSync(hd) || !existsSync(sd)) throw new Error(`${id} : film non monté`);
    const checks: Check[] = [];
    const p = probe(hd);
    checks.push({
        name: "Format",
        ok: p.width === 1920 && p.height === 1080 && p.fps >= 59.94 && p.fps <= 60 && p.codec === "h264" && p.pix === "yuv420p",
        detail: `${p.width} × ${p.height}, ${p.fps.toFixed(2)} im/s, ${p.codec} ${p.profile}, ${p.pix}`,
    });
    const freezes = detect(hd, "freezedetect=n=0.003:d=6", /freeze_duration/);
    checks.push({ name: "Images figées > 6 s", ok: freezes.length === 0, detail: freezes.length ? freezes.map((l) => l.replace(/.*freeze_duration:\s*/, "")).join(", ") + " s" : "aucune" });
    const blacks = detect(hd, "blackdetect=d=0.5:pix_th=0.10", /black_start/);
    checks.push({ name: "Images noires", ok: blacks.length === 0, detail: blacks.length ? blacks.join(" ; ").slice(0, 200) : "aucune" });
    const frames = manifest.scenes.reduce((s, sc) => s + sc.stats.frames, 0);
    const bad = manifest.scenes.reduce((s, sc) => s + sc.stats.dup + sc.stats.drop, 0);
    const ratio = frames ? (bad / frames) * 100 : 100;
    checks.push({ name: "Saccades à la capture", ok: ratio < 2, detail: `${bad} image(s) doublée(s) ou perdue(s) sur ${frames} (${ratio.toFixed(2)} %)` });
    const errors = manifest.scenes.flatMap((sc) => sc.errors);
    checks.push({ name: "Erreurs (console, HTTP ≥ 400, hydratation)", ok: errors.length === 0, detail: errors.length ? errors.join(" ; ") : "0" });
    checks.push({ name: "Scènes complètes", ok: manifest.blocked.length === 0, detail: manifest.blocked.length ? `en attente : ${manifest.blocked.join(" ; ")}` : "toutes tournées" });
    checks.push({ name: "Durée", ok: p.duration >= def.minSeconds && p.duration <= def.maxSeconds, detail: `${p.duration.toFixed(1)} s (attendu ${def.minSeconds} à ${def.maxSeconds} s)` });
    const sdSize = statSync(sd).size / 1024 / 1024;
    const short = def.maxSeconds <= 150;
    checks.push({ name: "Poids du 720p", ok: !short || sdSize < 16, detail: `${sdSize.toFixed(1)} Mo${short ? " (clip court : < 16 Mo)" : ""}` });

    // Planches de relecture : une image toutes les 3 s, 20 par planche.
    for (const f of readdirSync(dir).filter((f) => /^revue-\d+\.png$/.test(f))) run("rm", ["-f", path.join(dir, f)]);
    run("ffmpeg", ["-v", "error", "-y", "-i", hd, "-vf", "fps=1/3,scale=480:-1,tile=4x5", path.join(dir, "revue-%02d.png")]);
    const review = readdirSync(dir).filter((f) => /^revue-\d+\.png$/.test(f)).map((f) => path.relative(ROOT, path.join(dir, f)));

    const result: QcResult = {
        id, title: def.title, ok: checks.every((c) => c.ok), duration: p.duration,
        files: [hd, sd, path.join(dir, `${id}.srt`)].map((f) => path.relative(ROOT, f)),
        checks, blocked: manifest.blocked, review,
    };
    writeFileSync(path.join(dir, "qc.json"), JSON.stringify(result, null, 2));
    return result;
}

function report() {
    const results = FILMS.map((f) => path.join(OUT, f.id, "qc.json")).filter(existsSync).map((f) => JSON.parse(readFileSync(f, "utf8")) as QcResult);
    const lines = [
        "# Vidéos de démonstration — contrôle qualité (phase 08)",
        "",
        `> Généré par \`npx tsx e2e/film/qc.ts\` le ${new Date().toISOString().slice(0, 10)}. Spécification : \`docs/reprise/SPEC_VIDEOS.md\` §6.`,
        "> Les films sont hors de git (`e2e/film/output/` est ignoré) ; on les régénère avec `e2e/film/run.ts` puis `montage.ts`.",
        "",
        "| Film | Titre | Durée | Résultat |",
        "|---|---|---:|---|",
        ...results.map((r) => `| ${r.id} | ${r.title} | ${r.duration.toFixed(0)} s | ${r.ok ? "✅ conforme" : "❌ à reprendre"} |`),
        "",
    ];
    for (const r of results) {
        lines.push(`## ${r.id} — ${r.title}`, "", "| Contrôle | Résultat | Détail |", "|---|---|---|");
        for (const c of r.checks) lines.push(`| ${c.name} | ${c.ok ? "✅" : "❌"} | ${c.detail.replace(/\|/g, "/")} |`);
        lines.push("", `Fichiers : ${r.files.map((f) => `\`${f}\``).join(", ")}`, "", `Planches relues : ${r.review.map((f) => `\`${f}\``).join(", ")}`, "");
    }
    writeFileSync(REPORT, `${lines.join("\n")}\n`);
}

const ids = process.argv.slice(2);
if (ids.length === 0) throw new Error("Préciser les films à contrôler (ex. F2)");
let failed = 0;
for (const id of ids) {
    const r = qc(id);
    if (!r.ok) failed++;
    console.log(`${r.id} ${r.ok ? "conforme" : "À REPRENDRE"} (${r.duration.toFixed(1)} s)`);
    for (const c of r.checks) console.log(`  ${c.ok ? "✓" : "✗"} ${c.name} : ${c.detail}`);
}
report();
process.exit(failed ? 1 : 0);
