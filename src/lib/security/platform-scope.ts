/**
 * Périmètre de l'opérateur de la plateforme (SUPER_ADMIN), SEC-04 tranche B.
 *
 * Invariant n° 1 (docs/DECISIONS.md, 2026-10-17) : aucune donnée d'une école n'est accessible hors de
 * l'école, « SUPER_ADMIN compris ». Le SUPER_ADMIN gère la plateforme (écoles et réseaux, plans et
 * abonnements, intégrations, maintenance, statistiques agrégées) et son propre compte ; il n'ouvre ni
 * élèves, ni notes, ni finances, ni messages d'une école. Le mode assistance tracé (accès temporaire à une
 * école) est la tranche C : tant qu'il n'existe pas, il n'y a aucune exception.
 *
 * Liste blanche par chemin, appliquée par `proxy.ts` à TOUTES les routes (y compris celles hors
 * `createApiHandler`) : ce qui n'y figure pas est refusé au SUPER_ADMIN.
 */

/** API de la plateforme et du compte de la personne connectée. */
const PLATFORM_API_PREFIXES = [
    "/api/root/", // console de la plateforme
    "/api/admin/system/", // informations système
    "/api/admin/config/", // réformes nationales (référentiel commun)
    "/api/admin/pending-actions", // compteurs de la plateforme
    "/api/auth/", // connexion, 2FA, mot de passe
    "/api/user/", // son profil, ses données (RGPD), son téléphone
    "/api/push/", // ses notifications sur l'appareil
    "/api/ux/", // statistiques d'usage agrégées et anonymes
    "/api/system/", // sauvegarde, rétention, santé, automatisations de la plateforme
    "/api/reference/", // référentiels communs (villes, nationalités, professions, options globales) ; une école ciblée est refusée
    "/api/performance/", // mesures de performance agrégées de la plateforme
    "/api/monitoring",
    "/api/metrics",
    "/api/docs",
    "/api/health",
];

/** API exactes (sans sous-chemins) : ses propres notifications et ses propres consentements. */
const PLATFORM_API_EXACT = new Set([
    "/api/notifications",
    "/api/notifications/feed",
    "/api/notifications/stream",
    "/api/compliance/consents",
    "/api/compliance/data-requests", // ses propres demandes (RGPD) : la route borne l'opérateur à ses demandes
]);

/** API à identifiant : ses propres notifications (la route vérifie que la notification est la sienne). */
const PLATFORM_API_PATTERNS = [/^\/api\/notifications\/(?!sms$|feed$|stream$)[^/]+$/];

/** Pages de la plateforme et du compte. */
const PLATFORM_PAGE_PREFIXES = [
    "/dashboard/root-control",
    "/dashboard/system", // sauvegardes, informations système
    "/dashboard/onboarding", // prise en main de la console
    "/dashboard/notifications",
    "/dashboard/settings/profile",
    "/dashboard/settings/security",
    "/dashboard/settings/appearance",
    "/dashboard/settings/locale",
    "/dashboard/settings/my-data",
    "/dashboard/settings/notifications",
];
const PLATFORM_PAGE_EXACT = new Set(["/dashboard/admin"]);

/** Accueil de l'opérateur de la plateforme. */
export const PLATFORM_HOME = "/dashboard/root-control";

/** Action du journal d'audit pour chaque refus fait au SUPER_ADMIN hors de sa console. */
export const PLATFORM_SCOPE_DENIED = "PLATFORM_SCOPE_DENIED";

export const PLATFORM_REFUSAL =
    "Opérateur de la plateforme : les données d'une école (élèves, notes, finances, messages) ne vous sont pas accessibles.";

const startsWithSegment = (pathname: string, prefix: string) =>
    prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Le chemin relève-t-il de la plateforme (ou du compte de la personne) ? Seuls /api et /dashboard sont filtrés. */
export function isPlatformPath(pathname: string): boolean {
    if (pathname.startsWith("/api/")) {
        return (
            PLATFORM_API_EXACT.has(pathname) ||
            PLATFORM_API_PATTERNS.some((re) => re.test(pathname)) ||
            PLATFORM_API_PREFIXES.some((p) => startsWithSegment(pathname, p))
        );
    }
    if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
        return PLATFORM_PAGE_EXACT.has(pathname) || PLATFORM_PAGE_PREFIXES.some((p) => startsWithSegment(pathname, p));
    }
    return true;
}
