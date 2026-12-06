/**
 * Pont entre le coffre hors connexion et l'application (navigateur) :
 *  - `startOfflineSession` / `endOfflineSession` : identité courante, purge ;
 *  - `rememberResponse` / `recallResponse` : appelés par `fetcher` ;
 *  - un petit magasin observable (`subscribeServed`) qui dit si des données
 *    gardées sont actuellement affichées à la place de données fraîches, pour
 *    le bandeau « Données du JJ/MM à HH:MM — hors connexion ».
 */
import { classifyOfflineUrl, isOfflineRole } from "./policy";
import { createBrowserBackend, type OfflineBackend } from "./storage";
import { OfflineVault, type RecalledEntry } from "./vault";

let injected: { backend: OfflineBackend; now?: () => number } | null = null;
let vault: OfflineVault | null = null;
let vaultResolved = false;
/** Vrai seulement tant qu'une session de famille/élève vue en ligne est en cours. */
let active = false;
/** Opération de démarrage en cours : les lectures/écritures attendent qu'elle se termine. */
let pending: Promise<unknown> = Promise.resolve();

/** Données gardées actuellement affichées : clé normalisée → date d'enregistrement. */
const served = new Map<string, number>();
const listeners = new Set<() => void>();
let snapshot: number | null = null;

function emit() {
    const next = served.size === 0 ? null : Math.min(...served.values());
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of [...listeners]) listener();
}

function getVault(): OfflineVault | null {
    if (!vaultResolved) {
        vaultResolved = true;
        if (injected) {
            vault = new OfflineVault(injected.backend, { now: injected.now });
        } else {
            const backend = createBrowserBackend();
            vault = backend ? new OfflineVault(backend) : null;
        }
    }
    return vault;
}

/** Réservé aux tests : remplace le stockage du navigateur. */
export function configureOfflineRuntime(options: { backend: OfflineBackend; now?: () => number }): void {
    injected = options;
    vault = null;
    vaultResolved = false;
    active = false;
    pending = Promise.resolve();
    served.clear();
    snapshot = null;
}

function chain<T>(task: () => Promise<T>): Promise<T> {
    const run = pending.then(task, task);
    pending = run.catch(() => undefined);
    return run;
}

/**
 * Déclare la session vue en ligne. Pour un rôle non ouvert à la consultation
 * hors connexion, le coffre est vidé (appareil partagé : aucun reste d'un
 * compte précédent) et rien ne sera gardé.
 */
export function startOfflineSession(session: { userId: string | null | undefined; schoolId: string | null | undefined; role: string | null | undefined }): Promise<void> {
    return chain(async () => {
        const v = getVault();
        served.clear();
        emit();
        if (!v) {
            active = false;
            return;
        }
        if (!session.userId || !isOfflineRole(session.role)) {
            active = false;
            await v.purge();
            return;
        }
        try {
            await v.start({ userId: session.userId, schoolId: session.schoolId ?? null });
            active = true;
        } catch {
            active = false;
            await v.purge();
        }
    });
}

/** Déconnexion, session expirée : efface tout de cet appareil. */
export function endOfflineSession(): Promise<void> {
    active = false;
    return chain(async () => {
        served.clear();
        emit();
        await getVault()?.purge();
    });
}

/** Garde la réponse fraîche d'une URL de la liste blanche (sans attendre, sans jamais échouer). */
export function rememberResponse(url: string, data: unknown): void {
    const classification = classifyOfflineUrl(url);
    if (!classification) return;
    if (served.delete(classification.key)) emit();
    if (!active) return;
    // Instantané synchrone avant toute attente (la page peut modifier l'objet ensuite)
    let snapshotOfData: unknown;
    try {
        snapshotOfData = JSON.parse(JSON.stringify(data));
    } catch {
        return;
    }
    void chain(async () => {
        if (!active) return;
        await getVault()?.remember(url, snapshotOfData);
    });
}

/** Réponse gardée pour une URL, à servir quand le réseau manque ; la signale au bandeau. */
export async function recallResponse(url: string): Promise<RecalledEntry | null> {
    const classification = classifyOfflineUrl(url);
    if (!classification || !active) return null;
    const entry = await chain(async () => (active ? ((await getVault()?.recall(url)) ?? null) : null));
    if (!entry || !active) return null;
    served.set(classification.key, entry.savedAt);
    emit();
    return entry;
}

/** Tout ce qui est gardé et encore lisible (page « Hors ligne », sans session requise). */
export async function readKeptEntries(): Promise<RecalledEntry[]> {
    return chain(async () => (await getVault()?.list()) ?? []);
}

export function subscribeServed(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Date (ms) de la plus ancienne donnée gardée affichée, ou `null` si tout est frais. */
export function getServedSnapshot(): number | null {
    return snapshot;
}
