/**
 * Outils de texte pour la lecture des modèles de bulletin : normalisation
 * (casse, accents, ponctuation), distance d'édition, nombres à la française.
 * Fonctions pures, sans aucune dépendance.
 */

/** Minuscules, sans accents, ponctuation et points de conduite remplacés par une espace. */
export function normalizeText(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/œ/g, "oe")
        .replace(/æ/g, "ae")
        .replace(/[°º]/g, " ")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

/** Distance de Levenshtein (insertion, suppression, substitution). */
export function levenshtein(a: string, b: string): number {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
            row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        prev = row;
    }
    return prev[b.length];
}

function digitsOf(value: string): string {
    return value.replace(/[^0-9]/g, "");
}

/**
 * Ressemblance de deux textes DÉJÀ normalisés, de 0 à 1. Les chiffres doivent
 * être strictement identiques (« devoir 1 » n'est jamais « devoir 2 »), et les
 * textes courts doivent être identiques : on ne tolère une faute que sur les
 * textes assez longs pour qu'elle reste sans ambiguïté.
 */
export function similarity(a: string, b: string): number {
    if (a === b) return 1;
    if (digitsOf(a) !== digitsOf(b)) return 0;
    const longest = Math.max(a.length, b.length);
    const tolerance = longest >= 11 ? 2 : longest >= 6 ? 1 : 0;
    const distance = levenshtein(a, b);
    if (distance > tolerance) return 0;
    return 1 - distance / (longest + 2);
}

/** « 14,5 » → 14.5 ; accepte la virgule, le point, les espaces fines ; sinon null. */
export function parseFrenchNumber(raw: string): number | null {
    const text = raw.replace(/[\s  ]/g, "").replace(",", ".");
    if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
}

/** Nombre imprimé à la française : deux décimales, virgule (14,50). */
export function formatFrenchNumber(value: number): string {
    return value.toFixed(2).replace(".", ",");
}

/** Coefficient : entier sans décimale, sinon une ou deux décimales utiles (2,5). */
export function formatCoefficient(value: number): string {
    if (Number.isInteger(value)) return String(value);
    return String(Number(value.toFixed(2))).replace(".", ",");
}

/** Rang à la française : 1er, 2e, 3e… */
export function formatRank(rank: number): string {
    return rank === 1 ? "1er" : `${rank}e`;
}
