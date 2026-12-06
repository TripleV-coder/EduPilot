/**
 * Mise en forme (pure) des données gardées pour la page « Hors ligne » et le
 * bandeau. Tolérant : une réponse de forme inattendue donne moins de lignes,
 * jamais une erreur.
 */
import { OFFLINE_CATEGORY_LABELS, type OfflineCategory } from "./policy";
import type { RecalledEntry } from "./vault";

export interface SummaryRow {
    title: string;
    detail?: string;
    value?: string;
}
export interface SummaryBlock {
    heading?: string;
    savedAt: number;
    rows: SummaryRow[];
}
export interface SummarySection {
    category: OfflineCategory;
    label: string;
    blocks: SummaryBlock[];
}

const pad = (n: number) => String(n).padStart(2, "0");

/** « 06/12 à 08:05 » (heure locale de l'appareil). */
export function formatKeptAt(ms: number): string {
    const d = new Date(ms);
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} à ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatBannerText(ms: number): string {
    return `Données du ${formatKeptAt(ms)} — hors connexion`;
}

const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const nameOf = (v: unknown): string | null => (isObj(v) ? str(v.name) : null);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
/** Liste renvoyée soit telle quelle, soit sous `data`. */
const listOrData = (v: unknown): Obj[] => (Array.isArray(v) ? list(v) : isObj(v) ? list(v.data) : []);

const fmtNumber = (n: number) => n.toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
const fmtFcfa = (n: number) => `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ")} FCFA`;
const fmtDate = (v: unknown) => {
    const s = str(v);
    if (!s) return null;
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};
const PAYMENT_STATUS: Record<string, string> = {
    CONFIRMED: "Confirmé",
    PENDING: "En attente de confirmation",
    UNDER_REVIEW: "En vérification",
    FAILED: "Non abouti",
};
const ordinal = (n: number) => (n === 1 ? "1er" : `${n}e`);

function scheduleRows(data: unknown): SummaryRow[] {
    return listOrData(data)
        .map((s) => ({ s, day: num(s.dayOfWeek) ?? 99, start: str(s.startTime) ?? "" }))
        .sort((a, b) => a.day - b.day || a.start.localeCompare(b.start))
        .map(({ s, day, start }) => {
            const end = str(s.endTime);
            const subject = isObj(s.classSubject) ? nameOf(s.classSubject.subject) : null;
            const cls = nameOf(s.class);
            const room = str(s.room);
            const when = `${DAYS[day] ?? "Jour"} ${start}${end ? `–${end}` : ""}`;
            return {
                title: subject ? `${when} · ${subject}` : when,
                detail: [cls, room ? `salle ${room}` : null].filter(Boolean).join(" · ") || undefined,
            };
        });
}

function gradeRows(data: unknown): SummaryRow[] {
    return listOrData(data)
        .map((g) => ({ g, time: new Date(str(g.date) ?? 0).getTime() || 0 }))
        .sort((a, b) => b.time - a.time)
        .slice(0, 60)
        .map(({ g }) => {
            const value = num(g.value);
            const max = num(g.maxValue);
            const absent = g.isAbsent === true;
            return {
                title: nameOf(g.subject) ?? "Matière",
                detail: [
                    nameOf(g.evaluationType),
                    fmtDate(g.date),
                    absent ? (g.isExcused === true ? "Absent (justifié)" : "Absent") : null,
                ]
                    .filter(Boolean)
                    .join(" · ") || undefined,
                value: value !== null && !absent ? `${fmtNumber(value)}${max !== null ? ` / ${fmtNumber(max)}` : ""}` : undefined,
            };
        });
}

function homeworkRows(data: unknown): SummaryRow[] {
    return listOrData(data).map((h) => {
        const subject = isObj(h.classSubject) ? nameOf(h.classSubject.subject) : null;
        const due = fmtDate(h.dueDate);
        return {
            title: str(h.title) ?? "Devoir",
            detail: [subject, due ? `pour le ${due}` : null].filter(Boolean).join(" · ") || undefined,
        };
    });
}

function financeBlocks(entry: RecalledEntry): SummaryBlock[] {
    const d = entry.data;
    if (!isObj(d)) return [];
    const blocks: SummaryBlock[] = [];
    const children = list(d.children);
    if (children.length > 0) {
        blocks.push({
            heading: "Solde par enfant",
            savedAt: entry.savedAt,
            rows: children.map((c) => ({
                title: [str(c.firstName), str(c.lastName)].filter(Boolean).join(" ") || "Enfant",
                detail: [str(c.schoolName), "Reste à payer"].filter(Boolean).join(" · "),
                value: num(c.remaining) !== null ? fmtFcfa(num(c.remaining) as number) : undefined,
            })),
        });
    }
    const payments = list(d.payments);
    const totals = isObj(d) && (num(d.totalPaid) !== null || num(d.totalPending) !== null);
    if (payments.length > 0 || totals) {
        const rows: SummaryRow[] = [];
        if (num(d.totalPending) !== null) rows.push({ title: "Reste à payer (total)", value: fmtFcfa(num(d.totalPending) as number) });
        if (num(d.totalPaid) !== null) rows.push({ title: "Déjà payé (total)", value: fmtFcfa(num(d.totalPaid) as number) });
        for (const p of payments) {
            rows.push({
                title: str(p.feeName) ?? "Paiement",
                detail: [fmtDate(p.date ?? p.paidAt), str(p.method), p.isRefund === true ? "Remboursement" : null, PAYMENT_STATUS[str(p.status) ?? ""] ?? null].filter(Boolean).join(" · ") || undefined,
                value: num(p.amount) !== null ? fmtFcfa(num(p.amount) as number) : undefined,
            });
        }
        blocks.push({ heading: "Historique des paiements", savedAt: entry.savedAt, rows });
    }
    // Détail d'un enfant (/my-children/{id}) : solde et paiements de cet enfant
    if (isObj(d.child) && isObj(d.totals)) {
        const t = d.totals;
        const childName = [str(d.child.firstName), str(d.child.lastName)].filter(Boolean).join(" ") || "Enfant";
        const idx = blocks.findIndex((b) => b.heading === "Historique des paiements");
        if (idx >= 0) blocks[idx].heading = `Paiements de ${childName}`;
        blocks.unshift({
            heading: `Solde de ${childName}`,
            savedAt: entry.savedAt,
            rows: ([
                num(t.billed) !== null ? { title: "Facturé", value: fmtFcfa(num(t.billed) as number) } : null,
                num(t.settled) !== null ? { title: "Réglé", value: fmtFcfa(num(t.settled) as number) } : null,
                num(t.remaining) !== null ? { title: "Reste à payer", value: fmtFcfa(num(t.remaining) as number) } : null,
            ] as Array<SummaryRow | null>).filter((r): r is SummaryRow => r !== null),
        });
    }
    return blocks.filter((b) => b.rows.length > 0);
}

function bulletinRows(data: unknown): SummaryRow[] {
    if (!isObj(data)) return [];
    const student = isObj(data.student) ? [str(data.student.firstName), str(data.student.lastName)].filter(Boolean).join(" ") : "";
    const period = str(data.period);
    const average = num(data.generalAverage);
    const rank = num(data.rank);
    const size = num(data.classSize);
    return [
        {
            title: [student || "Bulletin", period].filter(Boolean).join(" · "),
            detail:
                [
                    isObj(data.class) ? str(data.class.name) : null,
                    str(data.academicYear),
                    rank !== null ? `${ordinal(rank)}${size !== null ? ` sur ${size}` : ""}` : null,
                    str(data.appreciation),
                ]
                    .filter(Boolean)
                    .join(" · ") || undefined,
            value: average !== null ? `${fmtNumber(average)} / 20` : undefined,
        },
    ];
}

const ORDER: OfflineCategory[] = ["schedule", "grades", "homework", "finance", "bulletins"];

export function summarizeKept(entries: RecalledEntry[]): SummarySection[] {
    const sections: SummarySection[] = [];
    for (const category of ORDER) {
        const blocks: SummaryBlock[] = [];
        for (const entry of entries.filter((e) => e.category === category)) {
            let more: SummaryBlock[] = [];
            try {
                if (category === "finance") more = financeBlocks(entry);
                else {
                    const rows =
                        category === "schedule" ? scheduleRows(entry.data)
                        : category === "grades" ? gradeRows(entry.data)
                        : category === "homework" ? homeworkRows(entry.data)
                        : bulletinRows(entry.data);
                    if (rows.length > 0) more = [{ savedAt: entry.savedAt, rows }];
                }
            } catch {
                more = [];
            }
            blocks.push(...more);
        }
        if (blocks.length > 0) sections.push({ category, label: OFFLINE_CATEGORY_LABELS[category], blocks });
    }
    return sections;
}
