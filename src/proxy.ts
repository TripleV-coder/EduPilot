import { NextRequest, NextResponse } from "next/server";
import { PLATFORM_HOME, PLATFORM_REFUSAL, isPlatformPath } from "@/lib/security/platform-scope";
import type { Session } from "next-auth";
import { edgeAuth as auth } from "@/lib/auth/edge";
import { checkRateLimit, authLimiter, strictLimiter } from "@/lib/rate-limit";
import { rateLimitSettings } from "@/lib/resilience/config";
import { retryAfterSeconds } from "@/lib/resilience/errors";
import { recordApiRequest, recordRejection } from "@/lib/resilience/metrics";
import { consumeTokens, perMinute } from "@/lib/resilience/token-bucket";
import { getMaintenanceState, maintenanceBlocksRole } from "@/lib/system/maintenance";
import { getClientIp } from "@/lib/security/client-ip";

const IS_PROD = process.env.NODE_ENV === "production";
// `upgrade-insecure-requests` ne doit être émis que si l'origine publique est
// réellement servie en HTTPS. Sur la recette HTTP locale, il faisait suivre les
// redirections RSC de Next vers https://localhost, en ERR_SSL_PROTOCOL_ERROR.
const PUBLIC_ORIGIN = process.env.NEXTAUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
const UPGRADE_INSECURE_REQUESTS = /^https:\/\//i.test(PUBLIC_ORIGIN);

/**
 * Content-Security-Policy avec nonce par requête (version stricte, sans
 * 'unsafe-inline'). Next.js App Router livre son payload RSC + l'amorçage
 * d'hydratation via des <script> inline : ils sont autorisés via le nonce que
 * Next applique automatiquement à ses scripts dès qu'il le lit dans l'en-tête
 * CSP de la requête. 'strict-dynamic' propage la confiance aux chunks chargés
 * par un script déjà noncé. REQUIERT un rendu dynamique (cf. force-dynamic du
 * layout racine) — un nonce par requête ne peut pas s'appliquer à du HTML
 * prérendu statiquement.
 */
function buildCsp(nonce: string, allowInlineScripts = false): string {
  return [
    "default-src 'self'",
    // /offline est prérendue (`force-static`) pour que le service worker la
    // serve sans réseau : son HTML ne peut pas porter le nonce par requête, et
    // l'amorçage inline de Next serait bloqué. Cette page est publique et ne
    // contient aucune donnée de session ; `unsafe-inline` y est limité.
    allowInlineScripts
      ? "script-src 'self' 'unsafe-inline'"
      : IS_PROD
        ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`
        : "script-src 'self' 'unsafe-eval' 'unsafe-inline' blob:",
    "worker-src 'self' blob:",
    // L1 (audit) — mesuré le 2026-09-17, pas supposé. La directive unique
    // `style-src` est séparée en deux, pour dire précisément ce qui est
    // autorisé et pourquoi :
    //  - `style-src-elem` : les <style> injectés à l'exécution. Le passage à
    //    `'nonce-…'` a été essayé et VÉRIFIÉ dans un navigateur : la
    //    bibliothèque de notifications (sonner 2.0.7) injecte 14 859
    //    caractères de CSS sans nonce — elle n'en accepte aucun — et tous les
    //    toasts de l'application perdaient leur style. Le design étant gelé
    //    (règle 9), `'unsafe-inline'` est conservé ici. Risque consigné dans
    //    docs/EXPLOITATION.md : une injection HTML réussie pourrait poser une
    //    feuille de style (exfiltration par sélecteur d'attribut, habillage
    //    trompeur) — mais pas exécuter de script, `script-src` restant noncé.
    //  - `style-src-attr` : l'attribut style= des composants React, dont
    //    l'application est saturée. Aucun vecteur d'injection : ces valeurs
    //    viennent du code, jamais d'une saisie.
    "style-src-elem 'self' 'unsafe-inline'",
    "style-src-attr 'unsafe-inline'",
    // Images servies par EduPilot seulement (téléversements, data:, blob:)
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    IS_PROD
      ? "connect-src 'self' https://api.fedapay.com https://sandbox-api.fedapay.com"
      : "connect-src 'self' http://localhost:* https://api.fedapay.com https://sandbox-api.fedapay.com",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(UPGRADE_INSECURE_REQUESTS ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/**
 * Réponse de page (document HTML) avec CSP noncée. Le nonce est transmis via
 * l'en-tête de requête (lu par Next pour ses scripts) et l'en-tête de réponse
 * (appliqué par le navigateur).
 */
function pageResponse(request: NextRequest): NextResponse {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const csp = buildCsp(nonce, request.nextUrl.pathname === "/offline");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

const PUBLIC_ROUTES = new Set([
  "/",
  // Auth & onboarding
  "/login",
  "/register",
  "/first-login",
  "/setup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  // Informations publiques
  "/privacy",
  "/terms",
  "/explorer",
  "/disabled",
  // Page hors-ligne servie par le service worker (fallback navigation)
  "/offline",
  // Fichiers publics générés par l'app : robots et moteurs, aperçus de liens,
  // installation PWA. Sans session, ils étaient redirigés vers /login.
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.json",
  "/opengraph-image",
  "/twitter-image",
]);

/**
 * Page de saisie du second facteur. Elle doit rester accessible à une session
 * authentifiée par mot de passe mais dont le 2FA n'est pas encore validé —
 * c'est le seul endroit où l'utilisateur peut sortir de cet état.
 */
const MFA_VERIFY_ROUTE = "/mfa-verify";

/** Écran de choix du mot de passe définitif (compte créé par un tiers, M1). */
const PASSWORD_CHANGE_ROUTE = "/first-login";

const GUEST_ONLY_ROUTES = new Set([
  "/login",
  "/register",
  "/setup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/first-login",
]);

const PUBLIC_PREFIXES = [
  "/api/auth",
  "/api/setup",
  "/api/explorer",
  "/api/docs",
  // Webhooks FedaPay par compte d'école (/api/payments/fedapay/webhook/<compte>)
  "/api/payments/fedapay/webhook/",
  // Vitrine publique (annuaire + fiche établissement) — lecture seule, sans auth.
  "/api/public",
  "/ecoles",
  "/ecole/",
  // Vérification publique d'un reçu (QR) : aucun compte, aucune donnée personnelle.
  "/verifier-recu",
  // Vérification publique d'un bulletin signé (code QR) : aucune donnée personnelle
  "/verification/",
  "/.well-known",
  "/_next",
  "/favicon",
];

const STRICT_RATE_LIMIT_PREFIXES = [
  "/api/payments",
  "/api/grades",
  "/api/users",
  "/api/schools",
  "/api/upload",
  "/api/uploads",
  "/api/compliance",
  "/api/root",
];

// La connexion NextAuth (`/api/auth/callback/credentials`) n'est pas ici : ce
// limiteur compte aussi les succès (5 / 15 min), ce qui bloquerait une école
// entière derrière une même IP publique. Ses ÉCHECS sont limités par IP dans
// `app/api/auth/[...nextauth]/route.ts` (audit H4).
const AUTH_RATE_LIMIT_PREFIXES = [
  "/api/auth/login",
  "/api/auth/forgot-password",
];

/**
 * Routes d'API ouvertes au middleware par chemin EXACT (audit H1/H2) : le
 * healthcheck (Docker, supervision) et les crons, qui vérifient eux-mêmes
 * CRON_SECRET. Pas de préfixe : /api/health/* contient des données de santé.
 */
const PUBLIC_API_ROUTES = new Set([
  "/api/health",
  // Prometheus n'a pas de session : la route exige METRICS_TOKEN elle-même.
  "/api/metrics",
  // Erreurs affichées dans le navigateur, y compris avant la connexion
  // (limite par IP dans la route ; remplace Sentry côté client).
  "/api/monitoring/client-error",
  // Mesures de performance du navigateur, y compris sur /login (limite par IP dans la route)
  "/api/analytics/web-vitals",
  "/api/system/automation",
  "/api/system/retention",
  // Statuts WhatsApp de Meta : signature X-Hub-Signature-256 vérifiée par la route
  "/api/whatsapp/webhook",
]);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_ROUTES.has(pathname) || PUBLIC_API_ROUTES.has(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/** Marqueur interne : le proxy a déjà appliqué les limites (createApiHandler ne les recompte pas). */
const EDGE_RL_HEADER = "x-edupilot-edge-rl";

function apiPassthrough(request: NextRequest, remaining?: number): NextResponse {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(EDGE_RL_HEADER, "1");
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  if (remaining !== undefined) {
    res.headers.set("X-RateLimit-Remaining", String(remaining));
  }
  return res;
}

/** 429 avec le délai exact avant que le quota laisse repasser une requête. */
function tooManyRequests(retryAfterMs: number): NextResponse {
  return NextResponse.json(
    { error: "Trop de requêtes. Veuillez patienter quelques secondes.", code: "RATE_LIMITED" },
    {
      status: 429,
      headers: { "Retry-After": retryAfterSeconds(retryAfterMs), "X-RateLimit-Remaining": "0" },
    },
  );
}

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublic = isPublicPath(pathname);
  const isGuestOnly = GUEST_ONLY_ROUTES.has(pathname);
  const isApi = pathname.startsWith("/api/");
  let apiRateLimitRemaining: number | undefined;
  let apiSession: Session | null | undefined;

  if (isApi) {
    recordApiRequest();
    const ip = getClientIp(request.headers);
    if (!isPublic) apiSession = await auth();
    const userId = apiSession?.user?.id;

    // 1) Débit général, seaux à jetons partagés (PostgreSQL). Compte connecté :
    //    son propre seau (RATE_LIMIT_USER_PER_MIN) seulement — une IP
    //    d'établissement ou le NAT d'un opérateur mobile porte des centaines de
    //    personnes, qu'un seau par IP refuserait ensemble (analyse de capacité
    //    2026-10-01). Appel anonyme : seau par IP (RATE_LIMIT_IP_PER_MIN).
    const { userPerMinute, ipPerMinute } = rateLimitSettings();
    const buckets = userId ? [perMinute(`tb:user:${userId}`, userPerMinute)] : [perMinute(`tb:ip:${ip}`, ipPerMinute)];
    const flow = await consumeTokens(buckets);
    if (!flow.allowed) {
      recordRejection(userId ? "rate_limit_user" : "rate_limit_ip");
      return tooManyRequests(flow.retryAfterMs);
    }
    apiRateLimitRemaining = flow.remaining;

    // 2) Familles sensibles, en plus : connexion et mot de passe oublié
    //    (5 / 15 min) ; ÉCRITURES sur paiements, notes, comptes (20 / min).
    //    Les lectures de ces familles n'ont que le seau général : un enseignant
    //    qui passe d'une classe à l'autre recevait des 429.
    const isWrite = request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS";
    const familyLimiter = AUTH_RATE_LIMIT_PREFIXES.some((p) => pathname.startsWith(p))
      ? authLimiter
      : isWrite && STRICT_RATE_LIMIT_PREFIXES.some((p) => pathname.startsWith(p))
        ? strictLimiter
        : null;
    if (familyLimiter) {
      const { success, remaining, reset } = await checkRateLimit(familyLimiter, userId ? `user:${userId}` : ip);
      if (!success) {
        recordRejection(userId ? "rate_limit_user" : "rate_limit_ip");
        return tooManyRequests(reset.getTime() - Date.now());
      }
      apiRateLimitRemaining = Math.min(apiRateLimitRemaining, remaining);
    }

    if (isPublic) {
      return apiPassthrough(request, apiRateLimitRemaining);
    }
  }

  if (isPublic && !isGuestOnly) {
    return pageResponse(request);
  }

  if (isGuestOnly) {
    const session = await auth();
    // Une session tenue de changer son mot de passe provisoire (M1) doit
    // pouvoir ouvrir /first-login : c'est sa seule sortie de cet état.
    const isPasswordChangeExit =
      pathname === PASSWORD_CHANGE_ROUTE && session?.user?.mustChangePassword === true;
    if (session?.user?.id && !isPasswordChangeExit) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    return pageResponse(request);
  }

  const session = apiSession !== undefined ? apiSession : await auth();

  if (!session?.user) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Non authentifié" },
        { status: 401 }
      );
    }

    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (!session.user.id) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Session invalide" },
        { status: 401 }
      );
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // ── SECOND FACTEUR NON VALIDÉ ──
  // `authorize()` délivre volontairement une session « pré-2FA » (mot de passe
  // vérifié, code TOTP pas encore fourni) : c'est l'étape 1 du flux en deux
  // temps, l'étape 2 passant par `update({ twoFactorCode })` côté JWT.
  // Sans ce garde, cette session intermédiaire est pleinement privilégiée.
  // Le middleware est le seul point d'étranglement qui couvre à la fois les
  // pages et les 283 routes d'API, y compris celles qui n'utilisent pas
  // `createApiHandler`.
  const isMfaPending =
    session.user.isTwoFactorEnabled === true &&
    session.user.isTwoFactorAuthenticated !== true;

  if (isMfaPending && pathname !== MFA_VERIFY_ROUTE) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Vérification à deux facteurs requise", code: "MFA_REQUIRED" },
        { status: 403 }
      );
    }
    const mfaUrl = new URL(MFA_VERIFY_ROUTE, request.url);
    mfaUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(mfaUrl);
  }

  // ── MOT DE PASSE PROVISOIRE À CHANGER (M1) ──
  // Compte créé par un tiers (admin, import) : tant que le titulaire n'a pas
  // choisi son mot de passe, la session est confinée à /first-login (les
  // routes /api/auth/*, publiques, restent joignables pour changer le mot de
  // passe, lire la session et se déconnecter).
  if (session.user.mustChangePassword === true) {
    if (isApi) {
      return NextResponse.json(
        { error: "Vous devez choisir un nouveau mot de passe", code: "PASSWORD_CHANGE_REQUIRED" },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL(PASSWORD_CHANGE_ROUTE, request.url));
  }

  // ── MODE MAINTENANCE ──
  // Filet pour les rares routes hors `createApiHandler` + pages. Le proxy
  // tourne sur Node (Next 16) : il lit la base, avec le cache de 15 s du
  // module ; base en erreur ⇒ on laisse passer (mesure d'exploitation).
  if (maintenanceBlocksRole(session.user.role)) {
    const maintenance = await getMaintenanceState();
    if (maintenance.enabled) {
      if (isApi) {
        return NextResponse.json(
          { error: maintenance.message, code: "MAINTENANCE" },
          { status: 503, headers: { "Retry-After": "120" } }
        );
      }
      if (pathname !== "/maintenance") {
        return NextResponse.redirect(new URL("/maintenance", request.url));
      }
    }
  }

  const isSuperAdmin = session.user.role === "SUPER_ADMIN";

  // ── OPÉRATEUR DE LA PLATEFORME (SEC-04 tranche B) ──
  // Le SUPER_ADMIN n'ouvre aucune donnée d'une école : seules la console de la
  // plateforme et son propre compte lui sont ouverts (liste blanche, toutes routes).
  if (isSuperAdmin && !isPlatformPath(pathname)) {
    if (isApi) {
      return NextResponse.json({ error: PLATFORM_REFUSAL, code: "PLATFORM_OPERATOR" }, { status: 403 });
    }
    return NextResponse.redirect(new URL(PLATFORM_HOME, request.url));
  }

  if (
    (pathname.startsWith("/dashboard/root-control") ||
      pathname.startsWith("/api/root/")) &&
    !isSuperAdmin
  ) {
    if (isApi) {
      return NextResponse.json(
        { error: "Accès réservé aux super-administrateurs" },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // Les réponses API n'ont pas besoin de CSP/nonce HTML — éviter ce coût sur
  // chaque requête authentifiée (source majeure de latence perçue).
  if (isApi) {
    return apiPassthrough(request, apiRateLimitRemaining);
  }

  return pageResponse(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$).*)",
  ],
};

