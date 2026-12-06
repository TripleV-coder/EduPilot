/**
 * Rapprochement d'une matière imprimée sur un bulletin (« PCT », « Hist-Géo »,
 * « Maths ») avec les matières de l'école. Rien n'est deviné : une égalité, un
 * rapprochement trop faible ou ambigu rend « aucune correspondance » avec la
 * raison, jamais un choix arbitraire.
 */
import { normalizeText, similarity } from "./text";

/** Abréviations courantes des bulletins béninois, développées avant comparaison. */
const ABBREVIATIONS: Record<string, string> = {
    pct: "physique chimie technologie",
    pc: "physique chimie",
    svt: "sciences vie terre",
    hg: "histoire geographie",
    hist: "histoire",
    geo: "geographie",
    eps: "education physique sportive",
    ecm: "education civique morale",
    ec: "education civique",
    philo: "philosophie",
    math: "mathematiques",
    maths: "mathematiques",
    fr: "francais",
    ang: "anglais",
    angl: "anglais",
    all: "allemand",
    esp: "espagnol",
    info: "informatique",
    eco: "economie",
    sc: "sciences",
    sci: "sciences",
    phys: "physique",
    chim: "chimie",
    tech: "technologie",
    litt: "litterature",
    comp: "composition",
    expr: "expression",
    ecr: "ecrite",
    lv1: "langue vivante 1",
    lv2: "langue vivante 2",
    lv: "langue vivante",
    edu: "education",
    educ: "education",
    soc: "sociales",
    ses: "sciences economiques sociales",
    mus: "musique",
    dess: "dessin",
};

const STOPWORDS = new Set(["de", "des", "du", "la", "le", "les", "et", "d", "l", "en", "a", "au", "aux", "un", "une"]);

function stem(token: string): string {
    return token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token;
}

/** Ensemble de mots canoniques d'une matière (développé, sans mots vides, au singulier). */
export function canonicalSubjectTokens(name: string): string[] {
    const out: string[] = [];
    for (const raw of normalizeText(name).split(" ")) {
        if (raw.length === 0 || STOPWORDS.has(raw)) continue;
        const expanded = ABBREVIATIONS[raw] ? ABBREVIATIONS[raw].split(" ") : [raw];
        for (const part of expanded) {
            if (!STOPWORDS.has(part)) out.push(stem(part));
        }
    }
    return [...new Set(out)];
}

export interface SubjectCandidate {
    id: string;
    name: string;
    code?: string | null;
}

export type SubjectMatch =
    | { ok: true; subjectId: string; score: number }
    | { ok: false; reason: "NONE" | "AMBIGUOUS" | "EMPTY"; candidates: string[] };

function tokenScore(a: string[], b: string[]): number {
    if (a.length === 0 || b.length === 0) return 0;
    const used = new Set<number>();
    let total = 0;
    for (const ta of a) {
        let bestIndex = -1;
        let best = 0;
        b.forEach((tb, i) => {
            if (used.has(i)) return;
            const s = similarity(ta, tb);
            if (s > best) {
                best = s;
                bestIndex = i;
            }
        });
        if (bestIndex >= 0) {
            used.add(bestIndex);
            total += best >= 0.7 ? 1 : 0;
        }
    }
    return total / Math.max(a.length, b.length);
}

const MIN_SCORE = 0.85;
const MARGIN = 0.1;

/** Trouve la matière de l'école correspondant au libellé imprimé. */
export function matchSubject(printed: string, subjects: SubjectCandidate[]): SubjectMatch {
    const tokens = canonicalSubjectTokens(printed);
    if (tokens.length === 0) return { ok: false, reason: "EMPTY", candidates: [] };
    const scored = subjects
        .map((s) => {
            const byName = tokenScore(tokens, canonicalSubjectTokens(s.name));
            const byCode = s.code ? tokenScore(tokens, canonicalSubjectTokens(s.code)) : 0;
            return { s, score: Math.max(byName, byCode) };
        })
        .sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best || best.score < MIN_SCORE) return { ok: false, reason: "NONE", candidates: [] };
    const rivals = scored.filter((x) => x !== best && best.score - x.score < MARGIN && x.score >= MIN_SCORE);
    if (rivals.length > 0) return { ok: false, reason: "AMBIGUOUS", candidates: [best, ...rivals].map((x) => x.s.name) };
    return { ok: true, subjectId: best.s.id, score: best.score };
}
