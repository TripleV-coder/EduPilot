/**
 * API Helpers
 * Provides comprehensive utilities for API routes
 */

import { publicBaseUrl } from "@/lib/system/platform";
import { PLATFORM_REFUSAL, PLATFORM_SCOPE_DENIED, isPlatformPath } from "@/lib/security/platform-scope";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { Permission, hasPermission, roleSatisfies, rolesSatisfy, roleAppliesAtSchool, effectiveSessionRoles, actingRoleAtSchool } from "@/lib/rbac/permissions";
import { Prisma } from "@prisma/client";
import type { UserRole } from "@prisma/client";
import { canAccessSchool, getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { checkRateLimitKey, API_RATE_LIMIT } from "@/lib/rate-limit";
import { getMaintenanceState, maintenanceBlocksRole } from "@/lib/system/maintenance";
import { getClientIp, UNKNOWN_IP } from "@/lib/security/client-ip";
import { REQUEST_ID_HEADER, requestIdFromHeaders, runWithRequestId } from "@/lib/system/request-context";
import { logger } from "@/lib/utils/logger";
import { isZodError } from "@/lib/is-zod-error";
import { moduleForApiPath } from "@/lib/modules/catalog";
import { entityIdFromPath, sensitiveAreaForPath, shouldLogRead } from "@/lib/security/sensitive-data";
import { createAuditLog } from "@/lib/security/audit-log";
import { getEnabledModules } from "@/lib/modules/school-modules";
import { InvalidCursorError } from "@/lib/api/pagination";
import { ServiceUnavailableError, serviceUnavailableResponse } from "@/lib/resilience/errors";
import { runAsSystem, runWithDbContext } from "@/lib/db/db-context";
import { dbContextForSession } from "@/lib/db/session-db-context";
import { recordError, serverErrorReport } from "@/lib/monitoring/error-journal";
import { subscriptionBlocksWrites } from "@/lib/billing/canonical-plans";

// ============================================
// CUID VALIDATION
// ============================================

export function isValidCuid(id: string): boolean {
  return /^c[a-z0-9]{24}$/.test(id);
}

export function validateCuid(id: string | null | undefined, fieldName: string = "id"): string {
  if (!id) {
    throw new Error(`${fieldName} est requis`);
  }
  if (!isValidCuid(id)) {
    throw new Error(`${fieldName} invalide`);
  }
  return id;
}

export function validateCuids(ids: string[], fieldName: string = "ids"): string[] {
  if (!ids || ids.length === 0) {
    throw new Error(`${fieldName} sont requis`);
  }
  const invalidIds = ids.filter(id => !isValidCuid(id));
  if (invalidIds.length > 0) {
    throw new Error(`${fieldName} invalides: ${invalidIds.join(", ")}`);
  }
  return ids;
}

// ============================================
// FIND SEARCH HELPERS
// ============================================

export function getSearchParam(request: NextRequest): string | null {
  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search");
  if (!search || search.trim().length === 0) {
    return null;
  }
  return search.trim();
}

export function createSearchFilter(search: string | null, fields: string[]) {
  if (!search) {
    return {};
  }
  return {
    OR: fields.map(field => ({
      [field]: { contains: search, mode: "insensitive" as const }
    }))
  };
}

// ============================================
// ERROR RESPONSE HELPERS
// ============================================

export interface ApiErrorResponse {
  error: string;
  details?: unknown;
  code?: string;
}

export function createErrorResponse(
  error: string,
  details?: unknown,
  code?: string
): ApiErrorResponse {
  const response: ApiErrorResponse = { error };
  if (details) {
    response.details = details;
  }
  if (code) {
    response.code = code;
  }
  return response;
}

// ============================================
// TRANSLATION LOGIC (from @/lib/i18n)
// ============================================

import { t as defaultT, type TranslationFn } from "@/lib/i18n";
export { type TranslationFn };
export const t = defaultT;

type PrismaErrorShape = { code?: string; name?: string; message?: string; error?: string; key?: string; params?: unknown; meta?: { target?: string[] } };

export function translateError(error: unknown, t?: TranslationFn): { error: string; code?: string } {
    const translate = t || defaultT;
    if (typeof error === "string") return { error: translate(error) };
    const e = (error ?? {}) as PrismaErrorShape;
    if (e.code === "P2002") {
        const fields = e.meta?.target?.join(", ") || "champ";
        return { error: translate(`Un enregistrement avec ce ${fields} existe déjà.`) };
    }
    if (e.code === "P2025") return { error: translate("Enregistrement non trouvé.") };
    if (e.code === "P2003") return { error: translate("Référence invalide : un enregistrement lié n'existe pas.") };
    if (e.name === "ZodError") return { error: translate("Données invalides.") };
    if (e.key) return { error: translate(e.key, e.params as Record<string, unknown> | undefined), code: e.code };
    if (e.message) return { error: translate(e.message), code: e.code };
    if (e.error) return { error: translate(String(e.error)), code: e.code };
    return { error: translate("Erreur inattendue.") };
}

// ============================================
// PRISMA ERROR HANDLING
// ============================================

export function handlePrismaError(error: unknown): { status: number; body: { error: string; code?: string } } {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        switch (error.code) {
            case "P2002": {
                const fields = (error.meta?.target as string[])?.join(", ") || "champ";
                return { status: 409, body: { error: `Un enregistrement avec ce ${fields} existe déjà.`, code: "DUPLICATE" } };
            }
            case "P2025":
                return { status: 404, body: { error: "Enregistrement non trouvé.", code: "NOT_FOUND" } };
            case "P2003": {
                const field = (error.meta?.field_name as string) || "référence";
                return { status: 400, body: { error: `Référence invalide : ${field} n'existe pas.`, code: "INVALID_REFERENCE" } };
            }
            case "P2014":
                return { status: 400, body: { error: "Violation de contrainte relationnelle.", code: "RELATION_VIOLATION" } };
            default:
                return { status: 500, body: { error: "Erreur de base de données.", code: error.code } };
        }
    }
    if (error instanceof Prisma.PrismaClientValidationError) {
        return { status: 400, body: { error: "Données invalides pour la requête.", code: "VALIDATION_ERROR" } };
    }
    return { status: 500, body: { error: "Erreur inattendue." } };
}

/**
 * Réponse 4xx quand l'erreur vient de l'entrée du client, sinon `null`.
 * À appeler en tête du `catch` d'une route qui gère elle-même ses erreurs :
 * sans cela, un identifiant de mauvais type ou un champ hors format finissait
 * en 500 « erreur serveur » (campagne de tests du 2026-11-16), ce qui masque
 * la vraie cause à l'utilisateur et pollue le journal des pannes.
 */
export function clientInputError(error: unknown): NextResponse | null {
    if (isZodError(error)) {
        return NextResponse.json(
            {
                error: "Données invalides",
                code: "VALIDATION_ERROR",
                details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
            },
            { status: 400 },
        );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError || error instanceof Prisma.PrismaClientValidationError) {
        const { status, body } = handlePrismaError(error);
        return status < 500 ? NextResponse.json(body, { status }) : null;
    }
    // request.formData() sur un corps qui n'est pas un formulaire
    if (error instanceof TypeError && /Content-Type was not one of/i.test(error.message)) {
        return NextResponse.json(
            { error: "Un envoi de fichier (formulaire multipart) est attendu.", code: "INVALID_BODY" },
            { status: 400 },
        );
    }
    return null;
}

// Rate limiting is now handled via the unified checkRateLimitKey from @/lib/rate-limit

// ============================================
// ROUTE HANDLER (AUTH, RBAC, TENANT)
// ============================================

export function authorizeRoles(
    role: string,
    allowedRoles: string[]
): { authorized: boolean; response?: NextResponse } {
    if (roleSatisfies(role, allowedRoles)) return { authorized: true };
    return { authorized: false, response: NextResponse.json({ error: "Accès refusé" }, { status: 403 }) };
}

export function authorizePermissions(
    role: string,
    requiredPermissions: Permission[]
): { authorized: boolean; response?: NextResponse } {
    const hasAll = requiredPermissions.every((perm) => hasPermission(role as UserRole, perm));
    if (hasAll) return { authorized: true };
    return { authorized: false, response: NextResponse.json({ error: "Accès refusé" }, { status: 403 }) };
}

import type { Session } from "next-auth";

/**
 * Session is typed as `Session` (non-null) because `createApiHandler` enforces
 * authentication before invoking the handler when `requireAuth !== false`.
 * Routes that explicitly opt out via `requireAuth: false` should still be
 * defensive — see individual handlers.
 *
 * `params` follows the Next 15+ convention: it's a Promise that resolves to
 * the dynamic segment values for the route.
 */
interface HandlerContext {
    session: Session;
    params: Promise<Record<string, string>>;
}
interface HandlerOptions {
    requireAuth?: boolean;
    requiredPermissions?: Permission[];
    allowedRoles?: string[];
    rateLimit?: boolean;
    rateLimitCount?: number;
    /** Taille maximale du corps de requête (octets) ; défaut DEFAULT_MAX_BODY_BYTES. */
    maxBodyBytes?: number;
    /** Ne pas bloquer les écritures quand l'essai / l'abonnement est échu (facturation, webhooks). */
    skipSubscriptionCheck?: boolean;
}

type RouteHandler = (
    request: NextRequest,
    context: HandlerContext,
    t: TranslationFn,
) => Promise<NextResponse | Response>;

function denyIfOutsideGrantingSchools(session: Session, options: HandlerOptions): NextResponse | null {
    const byRole = session.user.schoolIdsByRole;
    if (!byRole) return null;
    const active = getActiveSchoolId(session);
    if (!active) return null;
    // SEC-02 : rôles assignés, chacun borné à ses écoles (carte schoolIdsByRole).
    const roles = effectiveSessionRoles(session.user);

    if (options.requiredPermissions && options.requiredPermissions.length > 0) {
        const ok = options.requiredPermissions.every((perm) =>
            roles.some((role) => hasPermission(role as UserRole, perm) && roleAppliesAtSchool(role, active, byRole)),
        );
        if (!ok) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }

    if (options.allowedRoles && options.allowedRoles.length > 0) {
        const granting = roles.filter((role) => rolesSatisfy([role], options.allowedRoles!));
        if (granting.length > 0 && !granting.some((role) => roleAppliesAtSchool(role, active, byRole))) {
            return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
        }
    }
    return null;
}

function withActingRole(session: Session | null, options: HandlerOptions): Session | null {
    if (!session?.user) return session;
    const acting = actingRoleAtSchool(session.user, getActiveSchoolId(session), {
        allowedRoles: options.allowedRoles,
        requiredPermissions: options.requiredPermissions,
    });
    if (!acting || acting === session.user.role) return session;
    return { ...session, user: { ...session.user, role: acting as UserRole } };
}

/** Compte, sécurité et droits de la personne : jamais coupés par un essai échu. */
const SUBSCRIPTION_EXEMPT_PREFIXES = ["/api/auth", "/api/user", "/api/me", "/api/push", "/api/notifications", "/api/compliance"];

function isSubscriptionExemptPath(pathname: string): boolean {
    return SUBSCRIPTION_EXEMPT_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * Après 30 jours d'essai sans souscription ACTIVE : lectures OK, écritures du
 * personnel refusées. Jamais bloqués : les familles (l'abonné est l'école ;
 * un parent paie l'école, pas la plateforme) et le compte (mot de passe, 2FA,
 * RGPD). Contrôle commercial, pas de sécurité : une base injoignable ne
 * transforme pas chaque écriture en panne.
 */
async function subscriptionGate(request: NextRequest, session: Session): Promise<NextResponse | null> {
    const method = (request.method ?? "").toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
    const role = session.user.role;
    // Plateforme (SUPER_ADMIN) : hors abonnement d'école, et sans accès aux écoles (platform-scope)
    if (role === "SUPER_ADMIN" || role === "PARENT" || role === "STUDENT") return null;
    if (isSubscriptionExemptPath(new URL(request.url).pathname)) return null;
    const schoolId = getActiveSchoolId(session);
    if (!schoolId) return null;
    try {
        const { default: db } = await import("@/lib/prisma");
        const school = await db.school.findUnique({
            where: { id: schoolId },
            select: { subscriptionStatus: true, trialEndsAt: true },
        });
        if (!subscriptionBlocksWrites(school?.subscriptionStatus, school?.trialEndsAt)) return null;
    } catch (error) {
        logger.warn("Contrôle d'abonnement indisponible : écriture autorisée", {
            schoolId,
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
    return NextResponse.json(
        {
            error: "La période d'essai est terminée. Souscrivez pour continuer à enregistrer des données.",
            code: "SUBSCRIPTION_BLOCKED",
        },
        { status: 402 },
    );
}

type RouteContext = { params?: Promise<Record<string, string>> };

// ============================================
// CORPS DE REQUÊTE (audit M3)
// ============================================

/**
 * Trace une consultation ou une modification de données sensibles (Lot 6).
 * Silencieuse en cas d'échec : `createAuditLog` intercepte déjà ses erreurs,
 * une trace manquée ne doit jamais faire échouer la requête de l'utilisateur.
 */
async function recordSensitiveAccess(
    request: NextRequest,
    session: Session,
    _status: number,
): Promise<void> {
    const pathname = new URL(request.url).pathname;
    const area = sensitiveAreaForPath(pathname);
    if (!area) return;

    const isRead = request.method === "GET" || request.method === "HEAD";
    if (isRead && !shouldLogRead(`${session.user.id}|${pathname}`)) return;

    await createAuditLog({
        userId: session.user.id,
        action: isRead ? "DATA_ACCESS" : "DATA_MODIFICATION",
        entity: area.entity,
        entityId: entityIdFromPath(pathname),
        schoolId: getActiveSchoolId(session) ?? null,
        newValues: { method: request.method, path: pathname, category: area.category },
        severity: isRead ? "INFO" : "WARNING",
    });
}

/**
 * En-tête interne posé par une route sur la réponse d'un dépôt anonyme : la
 * trace automatique des données sensibles ne doit pas y attacher l'auteur.
 */
export const ANONYMOUS_SUBMISSION_HEADER = "x-edupilot-anonymous-submission";

/** Limite par défaut du corps de requête : 1 Mo. Surchargeable par route (`maxBodyBytes`). */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function hostOf(url: string | undefined | null): string | null {
    if (!url) return null;
    try {
        return new URL(url).host;
    } catch {
        return null;
    }
}

/**
 * Mutation envoyée par un navigateur depuis un autre site : `Sec-Fetch-Site:
 * cross-site`, Origin « null », ou Origin dont l'hôte n'est pas celui de
 * l'application (hôte de la requête, hôte transmis par le proxy, URL publique
 * configurée). Une requête sans Origin (client non navigateur) n'est pas visée.
 */
export function isCrossSiteBrowserMutation(request: Pick<Request, "method" | "url" | "headers">): boolean {
    if (!MUTATING_METHODS.has((request.method ?? "").toUpperCase())) return false;
    if (request.headers.get("sec-fetch-site") === "cross-site") return true;
    const origin = request.headers.get("origin");
    if (!origin) return false;
    const originHost = hostOf(origin);
    if (!originHost) return true; // « null » ou valeur illisible
    const allowed = [
        hostOf(request.url),
        request.headers.get("host"),
        request.headers.get("x-forwarded-host")?.split(",")[0]?.trim(),
        hostOf(process.env.NEXTAUTH_URL),
        hostOf(process.env.NEXT_PUBLIC_APP_URL),
        hostOf(publicBaseUrl() ?? undefined),
    ].filter((host): host is string => Boolean(host));
    return !allowed.includes(originHost);
}

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

type BodyInspection = "ok" | "too-large" | "invalid-json" | "unusable-json";

function isJsonContentType(request: Request): boolean {
    return (request.headers.get("content-type") ?? "").toLowerCase().includes("application/json");
}

/**
 * Interdit toute conservation d'une réponse privée (navigateur, proxy, service
 * worker). `no-transform` est conservé : il empêche un proxy de compresser, et
 * donc de retenir, un flux d'événements (SSE).
 */
function forbidPrivateCaching(response: Response): void {
    try {
        const keepNoTransform = /\bno-transform\b/i.test(response.headers.get("Cache-Control") ?? "");
        response.headers.set("Cache-Control", keepNoTransform ? "private, no-store, no-transform" : "private, no-store");
    } catch {
        // En-têtes figés (réponse de redirection) : rien de privé à protéger
    }
}

/**
 * Vérifie le corps AVANT le handler, sans le consommer (lecture d'un clone) :
 *  - Content-Length au-delà de la limite → refus sans rien lire ;
 *  - corps en flux sans Content-Length → lu jusqu'à la limite au plus ;
 *  - JSON déclaré mais syntaxiquement invalide → refus, quelle que soit la
 *    gestion d'erreurs propre au handler.
 */
async function inspectRequestBody(request: Request, limit: number): Promise<BodyInspection> {
    if (!BODY_METHODS.has(request.method) || !request.body) return "ok";

    const declared = request.headers.get("content-length");
    if (declared !== null && Number(declared) > limit) return "too-large";

    const json = isJsonContentType(request);
    if (declared !== null && !json) return "ok";

    const reader = request.clone().body!.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limit) {
            // Flux dupliqué par clone() : l'annulation n'aboutit qu'une fois
            // les DEUX branches annulées. La branche d'origine ne sera jamais
            // lue (413) : on l'annule aussi, ce qui libère la connexion.
            await Promise.all([
                reader.cancel().catch(() => undefined),
                request.body?.cancel().catch(() => undefined),
            ]);
            return "too-large";
        }
        if (json) chunks.push(value);
    }

    if (!json) return "ok";
    const text = new TextDecoder().decode(Buffer.concat(chunks));
    if (text.trim() === "") return "ok"; // corps vide : le handler décide
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return "invalid-json";
    }
    return isUsableJsonBody(parsed) ? "ok" : "unusable-json";
}

/** Demi-paire de substitution isolée : texte Unicode mal formé, refusé par le moteur de requêtes. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Imbrication maximale d'un corps JSON (un formulaire réel en a moins de dix). */
const MAX_JSON_DEPTH = 100;

/**
 * Un corps JSON valide mais inexploitable, refusé avant le handler (campagne
 * de tests du 2026-11-16 : 29 routes répondaient 500 à ces entrées) :
 *  - `null`, un nombre, une chaîne ou un booléen seul : aucune route n'attend
 *    cela, et lire un champ dessus levait une TypeError (500) ;
 *  - le caractère nul ou un texte Unicode mal formé dans une clé ou une
 *    valeur : PostgreSQL et le moteur de requêtes les refusent (500) ;
 *  - une imbrication démesurée : débordement de pile à la validation.
 * Parcours itératif : il ne peut pas lui-même déborder.
 */
function isUsableJsonBody(root: unknown): boolean {
    if (root === null || typeof root !== "object") return false;
    const stack: Array<{ value: unknown; depth: number }> = [{ value: root, depth: 1 }];
    while (stack.length > 0) {
        const { value, depth } = stack.pop()!;
        if (typeof value === "string") {
            if (value.includes("\u0000") || LONE_SURROGATE.test(value)) return false;
            continue;
        }
        if (value === null || typeof value !== "object") continue;
        if (depth > MAX_JSON_DEPTH) return false;
        if (Array.isArray(value)) {
            for (const item of value) stack.push({ value: item, depth: depth + 1 });
        } else {
            for (const [key, item] of Object.entries(value)) {
                if (key.includes("\u0000") || LONE_SURROGATE.test(key)) return false;
                stack.push({ value: item, depth: depth + 1 });
            }
        }
    }
    return true;
}

function payloadTooLarge(limit: number): NextResponse {
    const megabytes = Math.round((limit / (1024 * 1024)) * 10) / 10;
    return NextResponse.json(
        { error: `Requête trop volumineuse (limite : ${megabytes} Mo).`, code: "PAYLOAD_TOO_LARGE" },
        { status: 413 },
    );
}

function unusableJson(): NextResponse {
    return NextResponse.json(
        { error: "Le corps de la requête est invalide : un objet JSON est attendu, sans caractère nul ni imbrication excessive.", code: "INVALID_BODY" },
        { status: 400 },
    );
}

function invalidJson(): NextResponse {
    return NextResponse.json(
        { error: "Le corps de la requête n'est pas un JSON valide.", code: "INVALID_JSON" },
        { status: 400 },
    );
}

export function createApiHandler(handler: RouteHandler, options: HandlerOptions = {}) {
    return async (request: NextRequest, routeContext?: RouteContext) => {
        // Identifiant de la requête (Lot 7) : repris de l'appelant s'il en
        // fournit un sain, sinon généré. Toute ligne de journal écrite pendant
        // la requête le porte, et la réponse le renvoie — y compris en erreur,
        // pour que la personne puisse le citer.
        const requestId = requestIdFromHeaders(request.headers);
        const response = await runWithRequestId(requestId, () => runHandler(request, routeContext));
        response.headers.set(REQUEST_ID_HEADER, requestId);
        return response;
    };

    async function runHandler(request: NextRequest, routeContext?: RouteContext) {
        const t = defaultT;
        try {
            // ── RATE LIMITING ──
            // Le middleware (`proxy.ts`) applique déjà un rate-limit Edge sur `/api/*`
            // et pose `x-edupilot-edge-rl=1`. On saute alors le second comptage (aller-retour inutile)
            // (latence x2). Les tests unitaires (Request sans middleware) gardent le
            // chemin local. Forcer via `rateLimit: true` + absence du header.
            const edgeAlreadyLimited =
                request.headers?.get?.("x-edupilot-edge-rl") === "1";
            if (options.rateLimit !== false && !edgeAlreadyLimited) {
                const ip = request.headers ? getClientIp(request.headers) : UNKNOWN_IP;
                const pathname = request.nextUrl?.pathname || (request.url ? new URL(request.url).pathname : "/api");
                const rlKey = `rl:api:${ip}:${pathname}`;
                const limitCount = options.rateLimitCount || API_RATE_LIMIT.maxAttempts;
                
                const rl = await checkRateLimitKey(rlKey, {
                    ...API_RATE_LIMIT,
                    maxAttempts: limitCount
                });
                
                if (!rl.success) {
                    return NextResponse.json(
                        { error: "Trop de requêtes. Veuillez réessayer plus tard.", code: "TOO_MANY_REQUESTS" },
                        { status: 429, headers: { "Retry-After": "60" } }
                    );
                }
            }

            const session = await auth();

            if (options.requireAuth !== false && !session?.user) {
                return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
            }

            // ── CSRF (défense en profondeur, en plus de SameSite=Lax) ──
            // Une mutation authentifiée par cookie, venue d'un navigateur sur
            // un autre site, est refusée. Les clients sans en-tête Origin et
            // les routes publiques (webhooks signés) ne sont pas concernés.
            if (options.requireAuth !== false && isCrossSiteBrowserMutation(request)) {
                return NextResponse.json({ error: "Origine de la requête refusée", code: "CROSS_SITE_REQUEST" }, { status: 403 });
            }

            // ── ISOLATION MULTI-TENANT STRICTE ──
            if (options.requireAuth !== false && session?.user) {
                const url = new URL(request.url);
                const querySchoolId = url.searchParams.get("schoolId");

                if (session.user.role === "SUPER_ADMIN") {
                    // Opérateur de la plateforme (SEC-04 tranche B) : seules les routes de la plateforme et de
                    // son compte lui sont ouvertes, même appelées sans passer par le proxy.
                    if (!isPlatformPath(url.pathname)) {
                        // Refus tracé : qui, quelle route, quelle méthode — aucune donnée d'école
                        await runAsSystem("platform-scope:deny", () => createAuditLog({
                            userId: session.user.id,
                            action: PLATFORM_SCOPE_DENIED,
                            entity: "PLATFORM",
                            schoolId: null,
                            newValues: { operation: `${request.method} ${url.pathname}`, outcome: "DENIED", reason: "PLATFORM_OPERATOR" },
                            severity: "WARNING",
                        }));
                        return NextResponse.json({ error: PLATFORM_REFUSAL, code: "PLATFORM_OPERATOR" }, { status: 403 });
                    }
                } else {
                    const activeSchoolId = getActiveSchoolId(session);

                    if (!activeSchoolId) {
                        return NextResponse.json({ error: "Compte orphelin : aucun établissement associé.", code: "NO_SCHOOL" }, { status: 403 });
                    }

                    if (querySchoolId && !canAccessSchool(session, querySchoolId)) {
                        return NextResponse.json({ error: "Violation d'isolation : accès inter-tenant interdit." }, { status: 403 });
                    }
                }
            }

            if (options.requireAuth !== false && session?.user) {
                if (session.user.isTwoFactorEnabled && !session.user.isTwoFactorAuthenticated) {
                    return NextResponse.json({ error: "Code 2FA requis", code: "MFA_REQUIRED" }, { status: 403 });
                }
            }

            // ── MODE MAINTENANCE GLOBALE ──
            // Bloque tous les rôles sauf SUPER_ADMIN quand la maintenance est
            // active (état en cache TTL : pas de requête SQL par appel).
            if (options.requireAuth !== false && maintenanceBlocksRole(session?.user?.role)) {
                const maintenance = await getMaintenanceState();
                if (maintenance.enabled) {
                    return NextResponse.json(
                        { error: maintenance.message, code: "MAINTENANCE" },
                        { status: 503, headers: { "Retry-After": "120" } }
                    );
                }
            }

            // ── MODULE DÉSACTIVÉ PAR L'ÉTABLISSEMENT (Lot 6, minimisation) ──
            // Un module éteint n'est pas seulement masqué dans la navigation :
            // son API est fermée. Une école sans infirmerie ne détient aucune
            // donnée de santé, même par appel direct.
            // SUPER_ADMIN : n'atteint ici que des routes de la plateforme (sans module d'école)
            if (options.requireAuth !== false && session?.user && session.user.role !== "SUPER_ADMIN") {
                const moduleDefinition = moduleForApiPath(new URL(request.url).pathname);
                const moduleSchoolId = moduleDefinition ? getActiveSchoolId(session) : null;
                if (moduleDefinition && moduleSchoolId) {
                    const enabled = await getEnabledModules(moduleSchoolId);
                    // `null` = école introuvable ou base indisponible : on ne bloque pas.
                    if (enabled && !enabled.includes(moduleDefinition.id)) {
                        return NextResponse.json(
                            {
                                error: `Le module « ${moduleDefinition.label} » n'est pas activé pour votre établissement.`,
                                code: "MODULE_DISABLED",
                                module: moduleDefinition.id,
                            },
                            { status: 403 },
                        );
                    }
                }
            }

            if (options.allowedRoles && options.allowedRoles.length > 0 && session?.user) {
                // SEC-02 : cumul borné. Sans schoolIdsByRole → principal seul.
                // Avec carte → rôles assignés ; denyIfOutsideGrantingSchools
                // refuse l'école où le rôle ouvrant n'est pas accordé.
                if (!rolesSatisfy(effectiveSessionRoles(session.user), options.allowedRoles)) {
                    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
                }
            }

            if (options.requiredPermissions && options.requiredPermissions.length > 0 && session?.user) {
                const roles = effectiveSessionRoles(session.user) as UserRole[];
                const hasAccess = options.requiredPermissions.every(
                    (perm: Permission) => hasPermission(roles, perm)
                );
                if (!hasAccess) {
                    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
                }
            }

            // Une fonction n'est exercée que dans les écoles que ce rôle ouvre
            // (TEACHER+ACCOUNTANT : pas de finance au rattachement d'enseignement).
            // Absent de schoolIdsByRole : sessions anciennes, principal seul.
            // SUPER_ADMIN : n'atteint ici que des routes de la plateforme (platform-scope)
            if (options.requireAuth !== false && session?.user && session.user.role !== "SUPER_ADMIN") {
                const scoped = denyIfOutsideGrantingSchools(session, options);
                if (scoped) return scoped;
            }

            // ── ESSAI / ABONNEMENT ÉCHU ── (après les contrôles d'accès : un refus reste un 403)
            if (options.requireAuth !== false && session?.user && !options.skipSubscriptionCheck) {
                const blocked = await subscriptionGate(request, session);
                if (blocked) return blocked;
            }

            // Corps vérifié après les contrôles d'accès : une requête refusée
            // n'est jamais lue.
            const bodyLimit = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
            const body = await inspectRequestBody(request, bodyLimit);
            if (body === "too-large") return payloadTooLarge(bodyLimit);
            if (body === "invalid-json") return invalidJson();
            if (body === "unusable-json") return unusableJson();

            // SEC-02 : la route voit le rôle exercé DANS l'école active, jamais
            // un rôle accordé ailleurs (DIRECTOR à A + TEACHER à B → TEACHER à B).
            const actingSession = withActingRole(session, options);

            // Contexte d'établissement transmis à PostgreSQL pour toute la
            // requête (audit M2) ; sans session, aucun : les tables sensibles
            // restent fermées, sauf contexte système déclaré par la route.
            const response = await runWithDbContext(dbContextForSession(actingSession), () =>
                handler(
                    request,
                    {
                        session: actingSession as Session,
                        params: routeContext?.params ?? Promise.resolve({}),
                    },
                    t,
                ),
            );

            // ── TRAÇABILITÉ DES DONNÉES SENSIBLES (Lot 6) ──
            // Notes, santé, paiements et rôles : toute modification réussie et
            // toute consultation laissent une trace. Posée ici, au passage
            // central, aucune route ne peut l'oublier. Les consultations sont
            // dédupliquées sur 5 min : sans cela la revalidation automatique
            // des écrans rendrait le journal illisible.
            // Seule exception : un dépôt anonyme (cellule d'écoute) — le tracer
            // avec son auteur annulerait l'anonymat promis. La route le signale
            // par un en-tête interne, retiré avant de répondre.
            const anonymousSubmission = response.headers.get(ANONYMOUS_SUBMISSION_HEADER) === "1";
            response.headers.delete(ANONYMOUS_SUBMISSION_HEADER);
            if (session?.user && response.status < 400 && !anonymousSubmission) {
                await recordSensitiveAccess(request, session, response.status);
            }

            // Réponse propre à une session : jamais conservée par le navigateur
            // ni par un intermédiaire (audit MS-03). Un `max-age` laissait le
            // cache HTTP resservir la réponse d'un autre compte ou de l'école
            // précédente sans interroger le serveur. Le cache serveur
            // (`withCache`, clé utilisateur + école) n'est pas concerné.
            if (session?.user) forbidPrivateCaching(response);

            return response;
        } catch (error: unknown) {
            // Erreurs de validation non interceptées par le handler : faute du
            // client (400 détaillé), pas du serveur (audit M3).
            if (isZodError(error)) {
                return NextResponse.json(
                    {
                        error: "Données invalides",
                        code: "VALIDATION_ERROR",
                        details: error.issues.map((issue) => ({
                            path: issue.path.join("."),
                            message: issue.message,
                        })),
                    },
                    { status: 400 },
                );
            }
            if (error instanceof SyntaxError && /JSON/i.test(error.message)) {
                return invalidJson();
            }
            if (error instanceof InvalidCursorError) {
                return NextResponse.json({ error: error.message, code: "INVALID_CURSOR" }, { status: 400 });
            }
            // Surcharge (file saturée, fournisseur coupé) : pas une panne, le client réessaie.
            if (error instanceof ServiceUnavailableError) {
                return serviceUnavailableResponse(error);
            }

            // Journal expurgé (Lot 6) et identifié (Lot 7). L'URL brute
            // contenait la chaîne de requête, où transitent des données
            // personnelles (email, matricule) : seul le chemin est écrit.
            const path = request.nextUrl?.pathname ?? (request.url ? new URL(request.url).pathname : "/api");
            logger.error("Erreur non interceptée d'une route API", error, { module: "api", path });
            // Journal des erreurs + alerte aux super-administrateurs (sans attendre :
            // la réponse 500 part tout de suite ; le journal ne lève jamais).
            void recordError(serverErrorReport(error, path));

            // Handle Prisma-specific errors with appropriate HTTP status codes
            if (
                error instanceof Prisma.PrismaClientKnownRequestError ||
                error instanceof Prisma.PrismaClientValidationError
            ) {
                const { status, body } = handlePrismaError(error);
                return NextResponse.json(body, { status });
            }

            return NextResponse.json(
                { error: "Une erreur interne est survenue. Veuillez réessayer.", code: "INTERNAL_ERROR" },
                { status: 500 }
            );
        }
    }
}
