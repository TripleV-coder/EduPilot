/**
 * Coffre hors connexion : garde, chiffrées (AES-GCM 256, clé non extractible),
 * les réponses de la liste blanche (`policy.ts`) pour une consultation sans
 * réseau. Une seule identité à la fois (utilisateur + école active) ; tout
 * changement d'identité, la déconnexion ou 7 jours sans connexion effacent tout.
 */
import {
    classifyOfflineUrl,
    OFFLINE_MAX_AGE_MS,
    OFFLINE_MAX_ENTRIES_PER_CATEGORY,
    type OfflineCategory,
} from "./policy";
import type { OfflineBackend, OfflineMeta, StoredRecord } from "./storage";

export interface OfflineScope {
    userId: string;
    schoolId: string | null;
}

export interface RecalledEntry {
    url: string;
    category: OfflineCategory;
    savedAt: number;
    data: unknown;
}

interface Payload {
    url: string;
    data: unknown;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function sha256Hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class OfflineVault {
    private scope: OfflineScope | null = null;
    private readonly now: () => number;

    constructor(
        private readonly backend: OfflineBackend,
        options: { now?: () => number } = {},
    ) {
        this.now = options.now ?? Date.now;
    }

    /**
     * Déclare la session vue en ligne. Efface tout si l'identité change, si le
     * coffre est périmé ou si l'identifiant est vide ; sinon renouvelle les 7 jours.
     */
    async start(scope: OfflineScope): Promise<void> {
        if (!scope.userId) {
            this.scope = null;
            await this.purge();
            return;
        }
        const meta = await this.backend.getMeta();
        const sameIdentity = meta !== null && meta.userId === scope.userId && meta.schoolId === scope.schoolId;
        if (meta && (!sameIdentity || this.isExpired(meta))) await this.backend.clear();
        let key = await this.backend.getKey();
        if (!key) {
            key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
            await this.backend.setKey(key);
        }
        await this.backend.setMeta({ userId: scope.userId, schoolId: scope.schoolId, lastSeenAt: this.now() });
        this.scope = { userId: scope.userId, schoolId: scope.schoolId };
    }

    /** Garde la réponse d'une URL de la liste blanche. `false` = non gardée (jamais d'exception). */
    async remember(url: string, data: unknown): Promise<boolean> {
        const classification = classifyOfflineUrl(url);
        if (!classification || !this.scope) return false;
        try {
            // Instantané immédiat : la page peut modifier l'objet pendant les attentes qui suivent
            const json = JSON.stringify({ url: classification.key, data } satisfies Payload);
            const meta = await this.backend.getMeta();
            const key = await this.backend.getKey();
            if (!meta || !key || meta.userId !== this.scope.userId || meta.schoolId !== this.scope.schoolId) return false;

            const id = await sha256Hex(classification.key);
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const ct = await crypto.subtle.encrypt(
                { name: "AES-GCM", iv, additionalData: encoder.encode(`${meta.userId}|${id}`) },
                key,
                encoder.encode(json),
            );
            const savedAt = this.now();
            await this.backend.putRecord({ id, category: classification.category, savedAt, iv: iv.buffer as ArrayBuffer, ct });
            await this.backend.setMeta({ ...meta, lastSeenAt: savedAt });
            await this.trim(classification.category);
            return true;
        } catch {
            return false;
        }
    }

    /** Relit la réponse gardée pour cette URL (exige un coffre non périmé ; fonctionne sans session). */
    async recall(url: string): Promise<RecalledEntry | null> {
        const classification = classifyOfflineUrl(url);
        if (!classification) return null;
        try {
            const state = await this.readyState();
            if (!state) return null;
            const id = await sha256Hex(classification.key);
            const record = await this.backend.getRecord(id);
            if (!record) return null;
            return await this.open(record, state.meta, state.key);
        } catch {
            return null;
        }
    }

    /** Tout ce qui est gardé et lisible, du plus récent au plus ancien. */
    async list(): Promise<RecalledEntry[]> {
        try {
            const state = await this.readyState();
            if (!state) return [];
            const entries: RecalledEntry[] = [];
            for (const record of await this.backend.listRecords()) {
                const entry = await this.open(record, state.meta, state.key);
                if (entry) entries.push(entry);
            }
            return entries.sort((a, b) => b.savedAt - a.savedAt);
        } catch {
            return [];
        }
    }

    /** Déconnexion, expiration, changement de compte : tout disparaît, clé comprise. */
    async purge(): Promise<void> {
        this.scope = null;
        try {
            await this.backend.clear();
        } catch {
            // Stockage indisponible : il n'y a alors rien d'autre à effacer
        }
    }

    private isExpired(meta: OfflineMeta): boolean {
        return this.now() - meta.lastSeenAt > OFFLINE_MAX_AGE_MS;
    }

    /** Méta et clé si le coffre est utilisable ; purge et `null` s'il est périmé. */
    private async readyState(): Promise<{ meta: OfflineMeta; key: CryptoKey } | null> {
        const meta = await this.backend.getMeta();
        if (!meta) return null;
        if (this.isExpired(meta)) {
            await this.purge();
            return null;
        }
        if (this.scope && (meta.userId !== this.scope.userId || meta.schoolId !== this.scope.schoolId)) return null;
        const key = await this.backend.getKey();
        return key ? { meta, key } : null;
    }

    private async open(record: StoredRecord, meta: OfflineMeta, key: CryptoKey): Promise<RecalledEntry | null> {
        try {
            const clear = await crypto.subtle.decrypt(
                { name: "AES-GCM", iv: new Uint8Array(record.iv), additionalData: encoder.encode(`${meta.userId}|${record.id}`) },
                key,
                record.ct,
            );
            const payload = JSON.parse(decoder.decode(clear)) as Payload;
            // Le contenu doit correspondre à l'entrée demandée et rester dans la liste blanche
            const classification = classifyOfflineUrl(payload.url);
            if (!classification || classification.category !== record.category) return null;
            if ((await sha256Hex(classification.key)) !== record.id) return null;
            return { url: classification.key, category: record.category, savedAt: record.savedAt, data: payload.data };
        } catch {
            return null;
        }
    }

    private async trim(category: OfflineCategory): Promise<void> {
        const sameCategory = (await this.backend.listRecords()).filter((r) => r.category === category);
        if (sameCategory.length <= OFFLINE_MAX_ENTRIES_PER_CATEGORY) return;
        sameCategory.sort((a, b) => a.savedAt - b.savedAt);
        for (const old of sameCategory.slice(0, sameCategory.length - OFFLINE_MAX_ENTRIES_PER_CATEGORY)) {
            await this.backend.deleteRecord(old.id);
        }
    }
}
