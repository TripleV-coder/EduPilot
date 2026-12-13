/**
 * Politique de consultation hors connexion (décisions du 2026-12-03 et suivantes).
 *
 * Seules les réponses d'une LISTE BLANCHE d'API (GET) sont gardées sur
 * l'appareil, chiffrées (voir `vault.ts`) : emploi du temps, notes, devoirs,
 * solde et historique des paiements, bulletins. Jamais le médical ni aucune
 * donnée de santé : une liste de refus s'ajoute à la liste blanche, au cas où
 * une règle serait élargie par erreur.
 *
 * Ce module est pur (aucun accès navigateur) : il est testé seul.
 */

export type OfflineCategory = "schedule" | "grades" | "homework" | "finance" | "bulletins";

/** Une donnée gardée n'est plus lisible 7 jours après la dernière connexion (appareils partagés). */
export const OFFLINE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

/** Nombre maximal d'éléments gardés par catégorie (les plus anciens sont retirés). */
export const OFFLINE_MAX_ENTRIES_PER_CATEGORY = 30;

export const OFFLINE_CATEGORY_LABELS: Record<OfflineCategory, string> = {
    schedule: "Emploi du temps",
    grades: "Notes",
    homework: "Devoirs",
    finance: "Solde et paiements",
    bulletins: "Bulletins",
};

/** Rôles pour lesquels la consultation hors connexion est ouverte : familles et élèves. */
const OFFLINE_ROLES: ReadonlySet<string> = new Set(["PARENT", "STUDENT"]);

export function isOfflineRole(role: string | null | undefined): boolean {
    return typeof role === "string" && OFFLINE_ROLES.has(role);
}

/** Jamais gardé, même si une règle de la liste blanche venait à correspondre. */
const DENIED_SEGMENT = /(medic|health|sante|santé|vaccin|emergency|urgence|wellbeing|bien-etre|appointment|allerg|disease|infirmerie|psych|counsel)/i;

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

interface Rule {
    category: OfflineCategory;
    /** Chemin exact, ou préfixe suivi d'un identifiant (`withId`). */
    path: string;
    withId?: boolean;
    /** Paramètres de requête admis (tous les autres font refuser l'URL). */
    params: readonly string[];
}

const RULES: readonly Rule[] = [
    { category: "schedule", path: "/api/schedules", params: [] },
    { category: "grades", path: "/api/grades", params: ["studentId"] },
    { category: "homework", path: "/api/homework", params: ["limit"] },
    { category: "homework", path: "/api/homework", withId: true, params: [] },
    { category: "finance", path: "/api/finance/my-children", params: [] },
    { category: "finance", path: "/api/finance/my-children", withId: true, params: [] },
    { category: "finance", path: "/api/finance/my-payments", params: [] },
    { category: "bulletins", path: "/api/bulletins", params: ["studentId", "periodId"] },
];

export interface OfflineClassification {
    category: OfflineCategory;
    /** Clé normalisée : chemin + paramètres triés. */
    key: string;
}

/**
 * Dit si la réponse de cette URL (relative, même origine) peut être gardée,
 * et sous quelle clé. `null` = jamais gardée.
 */
export function classifyOfflineUrl(url: unknown): OfflineClassification | null {
    if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//") || url.includes("\\")) return null;

    let parsed: URL;
    try {
        parsed = new URL(url, "http://offline.invalid");
    } catch {
        return null;
    }
    if (parsed.origin !== "http://offline.invalid") return null;

    let decodedPath: string;
    try {
        decodedPath = decodeURIComponent(parsed.pathname);
    } catch {
        return null;
    }
    if (decodedPath.split("/").includes("..") || decodedPath.includes("//")) return null;
    if (DENIED_SEGMENT.test(decodedPath) || DENIED_SEGMENT.test(parsed.search)) return null;

    for (const rule of RULES) {
        if (!matchesPath(rule, parsed.pathname)) continue;
        const entries = [...parsed.searchParams.entries()];
        if (entries.some(([name, value]) => !rule.params.includes(name) || !SAFE_ID.test(value))) continue;
        if (new Set(entries.map(([name]) => name)).size !== entries.length) continue;
        entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        const query = entries.map(([name, value]) => `${name}=${value}`).join("&");
        return { category: rule.category, key: `${parsed.pathname}${query ? `?${query}` : ""}` };
    }
    return null;
}

function matchesPath(rule: Rule, pathname: string): boolean {
    if (!rule.withId) return pathname === rule.path;
    if (!pathname.startsWith(`${rule.path}/`)) return false;
    const id = pathname.slice(rule.path.length + 1);
    return SAFE_ID.test(id);
}
