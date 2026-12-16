/**
 * Montage des films de démonstration (phase 08, docs/reprise/SPEC_VIDEOS.md §2 « Montage »).
 *
 *   npx tsx e2e/film/montage.ts F2 [F0 …]
 *
 * Lit e2e/film/output/<film>/manifest.json (run.ts) et produit, dans le même dossier :
 *  - <film>.1080p60.mp4 (H.264 High, CRF 18, yuv420p, +faststart) et <film>.720p30.mp4 (CRF 23) ;
 *  - <film>.srt (sous-titres séparés) et <film>.ass (sous-titres incrustés).
 * Cartons d'ouverture, de chapitre et de fin (fond #1D4ED8, texte blanc), fondus enchaînés de
 * 0,4 s, téléphone incrusté dans un cadre dessiné (aucune marque de fabricant) sur fond #EFF6FF,
 * piste audio silencieuse. Aucun effet ne montre un résultat que l'application ne produit pas.
 */
import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PHONE_CROP } from "./engine";
import type { Manifest } from "./run";

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "e2e/film/output");
const FONT = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf";
const FONT_BOLD = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf";
const FADE = 0.4;
const W = 1920;
const H = 1080;
const BLUE = "0x1D4ED8";
/** Téléphone au tiers gauche de l'image ; la légende occupe le centre de l'espace de droite. */
const PHONE_AT = { x: Math.round(W * 0.3 - PHONE_CROP.width / 2), y: Math.round((H - PHONE_CROP.height) / 2) };

function ffmpeg(args: string[]) {
    const res = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (res.status !== 0) throw new Error(`ffmpeg : ${res.stderr?.slice(-2000)}`);
}

function duration(file: string): number {
    const res = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
    return Number(res.stdout.trim());
}

/** Ré-encodage intermédiaire commun : 1920 × 1080, 60 images/s, yuv420p, presque sans perte. */
const INTERMEDIATE = ["-r", "60", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", "-an"];

// ── Cartons ──────────────────────────────────────────────────────────────────────────────────
function card(file: string, seconds: number, title: string, subtitle: string, footer = "École de démonstration EduPilot — données fictives") {
    const t1 = `${file}.t1.txt`;
    const t2 = `${file}.t2.txt`;
    const t3 = `${file}.t3.txt`;
    writeFileSync(t1, title);
    writeFileSync(t2, subtitle);
    writeFileSync(t3, footer);
    const text = (font: string, f: string, size: number, y: string, alpha = 1) =>
        `drawtext=fontfile=${font}:textfile=${f}:fontcolor=white@${alpha}:fontsize=${size}:x=(w-text_w)/2:y=${y}`;
    ffmpeg([
        "-f", "lavfi", "-i", `color=c=${BLUE}:s=${W}x${H}:r=60:d=${seconds}`,
        "-vf", [text(FONT_BOLD, t1, 104, "h/2-130"), text(FONT, t2, 46, "h/2+10"), text(FONT, t3, 26, "h-90", 0.75)].join(","),
        ...INTERMEDIATE, file,
    ]);
}

// ── Cadre du téléphone ───────────────────────────────────────────────────────────────────────
function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
    return `M${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h - r}A${r},${r} 0 0 1 ${x + w - r},${y + h}H${x + r}A${r},${r} 0 0 1 ${x},${y + h - r}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}Z`;
}

async function phoneFrame(file: string) {
    if (existsSync(file)) return;
    const { x, y } = PHONE_AT;
    const { width: sw, height: sh } = PHONE_CROP;
    const bezel = 14;
    const outer = roundedRect(x - bezel, y - bezel, sw + 2 * bezel, sh + 2 * bezel, 52);
    const screen = roundedRect(x, y, sw, sh, 38);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="18" stdDeviation="22" flood-color="#1e3a8a" flood-opacity=".25"/></filter></defs>
  <path fill-rule="evenodd" fill="#EFF6FF" d="M0,0H${W}V${H}H0Z ${outer}"/>
  <path fill-rule="evenodd" fill="#0F172A" filter="url(#s)" d="${outer} ${screen}"/>
  <rect x="${x + sw / 2 - 38}" y="${y - bezel + 4}" width="76" height="6" rx="3" fill="#334155"/>
</svg>`;
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    await page.screenshot({ path: file, omitBackground: true });
    await browser.close();
}

// ── Sous-titres ──────────────────────────────────────────────────────────────────────────────
/** Coupe en 2 lignes de 42 caractères au plus (spécification §1.4). */
function wrap(text: string): string[] {
    // Espace insécable devant « : ; ? ! » : jamais de ponctuation seule en début de ligne.
    text = text.replace(/ ([:;?!»])/g, "\u00a0$1");
    const lines: string[] = [""];
    for (const w of text.split(" ")) {
        const cur = lines[lines.length - 1];
        if ((cur + " " + w).trim().length <= 42) lines[lines.length - 1] = (cur + " " + w).trim();
        else lines.push(w);
    }
    if (lines.length > 2) throw new Error(`Légende sur ${lines.length} lignes (2 au plus) : ${text}`);
    return lines;
}

const ts = (s: number, sep: "," | ".") => {
    const ms = Math.max(0, Math.round(s * 1000));
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    const sec = Math.floor((ms % 60_000) / 1000);
    const rest = ms % 1000;
    return sep === ","
        ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(rest).padStart(3, "0")}`
        : `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(Math.floor(rest / 10)).padStart(2, "0")}`;
};

interface TimedCue { start: number; end: number; text: string; phone: boolean }

function writeSubtitles(base: string, cues: TimedCue[]) {
    const srt = cues.map((c, i) => `${i + 1}\n${ts(c.start, ",")} --> ${ts(c.end, ",")}\n${wrap(c.text).join("\n")}\n`).join("\n");
    writeFileSync(`${base}.srt`, srt);
    // Légende en bas (écran d'ordinateur) ou à droite du téléphone (écran de téléphone).
    const rightOfPhone = Math.round(PHONE_AT.x + PHONE_CROP.width + (W - PHONE_AT.x - PHONE_CROP.width) / 2);
    const ass = [
        "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${W}`, `PlayResY: ${H}`, "WrapStyle: 2", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        "Style: Bas,Noto Sans,36,&H00FFFFFF,&H00FFFFFF,&H5A111827,&H5A111827,0,0,0,0,100,100,0,0,3,14,0,2,60,60,56,1",
        "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        ...cues.map((c) => {
            const pos = c.phone ? `{\\an5\\pos(${rightOfPhone},${H / 2})\\fad(250,0)}` : "{\\fad(250,0)}";
            return `Dialogue: 0,${ts(c.start, ".")},${ts(c.end, ".")},Bas,,0,0,0,,${pos}${wrap(c.text).join("\\N")}`;
        }),
    ].join("\n");
    writeFileSync(`${base}.ass`, `${ass}\n`);
}

// ── Montage d'un film ────────────────────────────────────────────────────────────────────────
async function montage(id: string) {
    const dir = path.join(OUT, id);
    const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8")) as Manifest;
    const work = path.join(dir, "montage");
    mkdirSync(work, { recursive: true });
    const frame = path.join(OUT, "phone-frame.png");
    await phoneFrame(frame);

    // Segments dans l'ordre, avec les légendes de chaque scène (temps de la capture).
    const segments: Array<{ file: string; cues: TimedCue[] }> = [];
    const opening = path.join(work, "00-ouverture.mp4");
    card(opening, id === "F0" ? 3 : 2, "EduPilot", manifest.title);
    segments.push({ file: opening, cues: [] });

    for (const [i, scene] of manifest.scenes.entries()) {
        if (scene.chapter) {
            const ch = path.join(work, `${String(i + 1).padStart(2, "0")}-chapitre.mp4`);
            card(ch, 2, scene.chapter, manifest.title);
            segments.push({ file: ch, cues: [] });
        }
        const out = path.join(work, `${String(i + 1).padStart(2, "0")}-${scene.name}.mp4`);
        if (scene.kind === "desktop") {
            ffmpeg(["-i", scene.rush, "-vf", `scale=${W}:${H}:flags=lanczos,format=yuv420p`, ...INTERMEDIATE, out]);
        } else {
            const { x, y, width, height } = PHONE_CROP;
            ffmpeg([
                "-i", scene.rush, "-i", frame,
                "-filter_complex",
                `color=c=0xEFF6FF:s=${W}x${H}:r=60[bg];[0:v]crop=${width}:${height}:${x}:${y}[ph];[bg][ph]overlay=${PHONE_AT.x}:${PHONE_AT.y}:shortest=1[a];[a][1:v]overlay=0:0,format=yuv420p[v]`,
                "-map", "[v]", ...INTERMEDIATE, out,
            ]);
        }
        segments.push({ file: out, cues: scene.cues.map((c) => ({ ...c, phone: scene.kind === "phone" })) });
    }
    const ending = path.join(work, "99-fin.mp4");
    card(ending, 4, "Vos avis sont attendus", "Ce projet est soumis à votre appréciation.");
    segments.push({ file: ending, cues: [] });

    // Fondus enchaînés : chaque segment commence FADE secondes avant la fin du précédent.
    const durations = segments.map((s) => duration(s.file));
    const offsets: number[] = [0];
    for (let k = 1; k < segments.length; k++) offsets.push(offsets[k - 1] + durations[k - 1] - FADE);
    const total = offsets[offsets.length - 1] + durations[durations.length - 1];

    const cues: TimedCue[] = segments
        .flatMap((s, k) =>
            s.cues.map((c) => ({ ...c, start: offsets[k] + c.start + 0.15, end: Math.min(offsets[k] + c.end, k + 1 < segments.length ? offsets[k + 1] : total) })),
        )
        .filter((c) => c.end - c.start > 0.5);
    const base = path.join(dir, id);
    writeSubtitles(base, cues);

    const inputs = segments.flatMap((s) => ["-i", s.file]);
    const chain: string[] = [];
    let last = "[0:v]";
    for (let k = 1; k < segments.length; k++) {
        const label = k === segments.length - 1 ? "[vx]" : `[x${k}]`;
        chain.push(`${last}[${k}:v]xfade=transition=fade:duration=${FADE}:offset=${offsets[k].toFixed(3)}${label}`);
        last = label;
    }
    const assPath = `${base}.ass`.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
    chain.push(`[vx]ass='${assPath}':fontsdir=/usr/share/fonts/truetype/noto,format=yuv420p[v]`);
    ffmpeg([
        ...inputs,
        "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
        "-filter_complex", chain.join(";"),
        "-map", "[v]", "-map", `${segments.length}:a`,
        "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "60",
        "-c:a", "aac", "-b:a", "96k", "-shortest", "-movflags", "+faststart",
        `${base}.1080p60.mp4`,
    ]);
    ffmpeg([
        "-i", `${base}.1080p60.mp4`,
        "-vf", "scale=1280:720:flags=lanczos,fps=30",
        "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", "23", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
        `${base}.720p30.mp4`,
    ]);
    console.log(`${id} monté : ${total.toFixed(1)} s, ${cues.length} légendes → ${path.relative(ROOT, base)}.1080p60.mp4 / .720p30.mp4`);
}

async function main() {
    const ids = process.argv.slice(2);
    if (ids.length === 0) throw new Error("Préciser les films à monter (ex. F2)");
    for (const id of ids) await montage(id);
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
