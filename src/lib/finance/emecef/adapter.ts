/**
 * Adaptateur e-MECeF : seul fichier qui connaît la forme des échanges avec
 * l'API de facturation normalisée de la DGI du Bénin (ADR-0015).
 *
 * ⚠️ À CONFIRMER À LA RECETTE. La documentation officielle (manuel e-MECeF de
 * la DGI, plateforme développeur) n'a pas pu être lue lors de l'écriture : les
 * chemins, noms de champs et valeurs ci-dessous viennent de sources
 * secondaires. Chaque élément non confirmé porte la marque « À CONFIRMER ».
 * Rien d'autre dans EduPilot ne dépend de ces noms : un écart constaté avec le
 * vrai service se corrige ici seulement. Ce module n'est jamais appelé tant
 * qu'une école n'a pas saisi son jeton (voir service.ts).
 *
 * Flux : création de la facture (POST) → confirmation (PUT) ; la DGI renvoie
 * alors le code MECeF/DGI, le NIM, les compteurs, la date et le QR.
 *
 * Le jeton n'est jamais journalisé ni renvoyé dans un message d'erreur.
 */

/** À CONFIRMER : adresse de base indiquée par des sources secondaires. */
export const EMECEF_DEFAULT_BASE_URL = "https://developer.impots.bj/sygmef-emcf/api";

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_MESSAGE = 300;

export interface EmecefCredentials {
    ifu: string;
    token: string;
    baseUrl?: string;
}

export type EmecefInvoiceType = "FV" | "FA";

export interface EmecefInvoiceRequest {
    /** FV : facture de vente. FA : facture d'avoir (remboursement). */
    type: EmecefInvoiceType;
    /** Désignation de la ligne (nom des frais). */
    itemName: string;
    /** Montant en FCFA entiers ; négatif accepté pour un avoir (valeur absolue envoyée). */
    amount: number;
    /** Groupe de taxation choisi par l'école (A à F). À CONFIRMER : signification des groupes. */
    taxGroup: string;
    /** Mode de paiement d'EduPilot (PaymentMethod). */
    paymentMode: string;
    /** Nom de l'opérateur (caisse) affiché sur la facture. */
    operatorName: string;
    /** Facture d'avoir : code MECeF/DGI de la facture d'origine. */
    reference?: string;
}

export interface EmecefInvoiceBody {
    ifu: string;
    type: EmecefInvoiceType;
    items: Array<{ name: string; price: number; quantity: number; taxGroup: string }>;
    operator: { name: string };
    payment: Array<{ name: string; amount: number }>;
    reference?: string;
}

export interface EmecefConfirmation {
    codeMecef: string;
    nim: string | null;
    counters: string | null;
    dgiDateTime: string | null;
    qrCode: string | null;
}

export type EmecefFailureKind =
    /** Jeton refusé ou expiré (401/403) : inutile de réessayer avant qu'une personne le remplace. */
    | "unauthorized"
    /** Demande refusée par la DGI (4xx) : les données sont à corriger. */
    | "rejected"
    /** DGI injoignable, trop lente ou en erreur (réseau, 5xx, 429) : nouvel essai. */
    | "transient"
    /** Réponse reçue mais illisible ou incomplète : jamais déclarée confirmée. */
    | "invalid-response";

export type EmecefResult<T> = { ok: true; data: T } | { ok: false; kind: EmecefFailureKind; status?: number; message: string };

type FetchLike = typeof fetch;

/** À CONFIRMER : libellés des modes de paiement attendus par la DGI. */
const PAYMENT_NAMES: Record<string, string> = {
    CASH: "ESPECES",
    MOBILE_MONEY_MTN: "MOBILEMONEY",
    MOBILE_MONEY_MOOV: "MOBILEMONEY",
    BANK_TRANSFER: "VIREMENT",
    CHECK: "CHEQUES",
    OTHER: "AUTRE",
};

export function mapPaymentMethod(method: string): string {
    return PAYMENT_NAMES[method] ?? "AUTRE";
}

/** Adresse de base : celle par défaut, ou EMECEF_API_BASE_URL si elle est en https sur impots.bj. */
export function resolveEmecefBaseUrl(env: Record<string, string | undefined> = process.env): string {
    const custom = env.EMECEF_API_BASE_URL?.trim();
    if (!custom) return EMECEF_DEFAULT_BASE_URL;
    try {
        const url = new URL(custom);
        const host = url.hostname.toLowerCase();
        if (url.protocol === "https:" && (host === "impots.bj" || host.endsWith(".impots.bj"))) {
            return custom.replace(/\/+$/, "");
        }
    } catch {
        // adresse illisible : repli sur la valeur par défaut
    }
    return EMECEF_DEFAULT_BASE_URL;
}

/** Date d'expiration d'un jeton JWT (champ standard `exp`), ou null s'il n'est pas lisible. */
export function decodeTokenExpiry(token: string): Date | null {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    try {
        const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: unknown };
        return typeof payload.exp === "number" && Number.isFinite(payload.exp) ? new Date(payload.exp * 1000) : null;
    } catch {
        return null;
    }
}

/** Corps de la demande de création. À CONFIRMER : noms de champs (ifu, type, items, operator, payment, reference). */
export function buildInvoiceBody(ifu: string, request: EmecefInvoiceRequest): EmecefInvoiceBody {
    const amount = Math.abs(request.amount);
    if (!Number.isInteger(amount) || amount <= 0) {
        throw new Error("Facture normalisée : montant invalide (entier non nul attendu).");
    }
    if (request.type === "FA" && !request.reference) {
        throw new Error("Facture d'avoir : la référence de la facture d'origine est obligatoire.");
    }
    const body: EmecefInvoiceBody = {
        ifu,
        type: request.type,
        items: [{ name: request.itemName, price: amount, quantity: 1, taxGroup: request.taxGroup }],
        operator: { name: request.operatorName },
        payment: [{ name: mapPaymentMethod(request.paymentMode), amount }],
    };
    if (request.type === "FA") body.reference = request.reference;
    return body;
}

function scrub(message: string, token: string): string {
    return message.split(token).join("[jeton]").slice(0, MAX_MESSAGE);
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
    try {
        const parsed: unknown = await response.json();
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    } catch {
        return null;
    }
}

function failureFor(status: number, body: Record<string, unknown> | null, token: string): { kind: EmecefFailureKind; message: string } {
    // À CONFIRMER : champs de message d'erreur (errorDesc / message).
    const detail = typeof body?.errorDesc === "string" ? body.errorDesc : typeof body?.message === "string" ? body.message : "";
    const message = scrub(`DGI : réponse ${status}${detail ? ` — ${detail}` : ""}`, token);
    if (status === 401 || status === 403) return { kind: "unauthorized", message };
    if (status === 408 || status === 429 || status >= 500) return { kind: "transient", message };
    return { kind: "rejected", message };
}

async function call(
    creds: EmecefCredentials,
    method: "GET" | "POST" | "PUT",
    path: string,
    payload: unknown,
    fetchImpl: FetchLike,
): Promise<EmecefResult<Record<string, unknown>>> {
    const base = (creds.baseUrl ?? resolveEmecefBaseUrl()).replace(/\/+$/, "");
    let response: Response;
    try {
        response = await fetchImpl(`${base}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${creds.token}`,
                Accept: "application/json",
                ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
            },
            body: payload === undefined ? undefined : JSON.stringify(payload),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch (error) {
        const reason = error instanceof Error ? error.message : "erreur réseau";
        return { ok: false, kind: "transient", message: scrub(`DGI injoignable : ${reason}`, creds.token) };
    }
    const body = await readJson(response);
    if (!response.ok) {
        const failure = failureFor(response.status, body, creds.token);
        return { ok: false, status: response.status, ...failure };
    }
    if (!body) return { ok: false, kind: "invalid-response", status: response.status, message: "DGI : réponse illisible." };
    return { ok: true, data: body };
}

const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** Étape 1 : crée la facture chez la DGI (identifiant renvoyé : `uid`, À CONFIRMER). */
export async function createInvoice(
    creds: EmecefCredentials,
    request: EmecefInvoiceRequest,
    fetchImpl: FetchLike = fetch,
): Promise<EmecefResult<{ uid: string }>> {
    const result = await call(creds, "POST", "/invoice", buildInvoiceBody(creds.ifu, request), fetchImpl);
    if (!result.ok) return result;
    const uid = str(result.data.uid);
    return uid ? { ok: true, data: { uid } } : { ok: false, kind: "invalid-response", message: "DGI : identifiant de facture absent de la réponse." };
}

/**
 * Étape 2 : confirme la facture. Éléments de sécurité attendus (À CONFIRMER) :
 * codeMECeFDGI, nim, counters, dateTime, qrCode.
 */
export async function confirmInvoice(
    creds: EmecefCredentials,
    uid: string,
    fetchImpl: FetchLike = fetch,
): Promise<EmecefResult<EmecefConfirmation>> {
    const result = await call(creds, "PUT", `/invoice/${encodeURIComponent(uid)}/confirm`, undefined, fetchImpl);
    if (!result.ok) return result;
    const codeMecef = str(result.data.codeMECeFDGI) ?? str(result.data.code);
    if (!codeMecef) return { ok: false, kind: "invalid-response", message: "DGI : code MECeF absent de la confirmation." };
    return {
        ok: true,
        data: {
            codeMecef,
            nim: str(result.data.nim),
            counters: str(result.data.counters),
            dgiDateTime: str(result.data.dateTime),
            qrCode: str(result.data.qrCode),
        },
    };
}

/** Test du jeton (état du service, lecture seule). À CONFIRMER : chemin `/info/status`. */
export async function checkEmecefToken(creds: EmecefCredentials, fetchImpl: FetchLike = fetch): Promise<"valid" | "invalid" | "unreachable"> {
    const result = await call(creds, "GET", "/info/status", undefined, fetchImpl);
    if (result.ok) return "valid";
    return result.kind === "unauthorized" ? "invalid" : "unreachable";
}
