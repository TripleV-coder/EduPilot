/**
 * Stockage du coffre hors connexion : une interface minimale, une
 * implémentation IndexedDB (navigateur) et une implémentation mémoire (tests).
 * Les données y arrivent déjà chiffrées ; la clé AES est un `CryptoKey` non
 * extractible (le navigateur la stocke sans jamais en exposer les octets).
 */
import type { OfflineCategory } from "./policy";

export interface OfflineMeta {
    userId: string;
    schoolId: string | null;
    /** Dernier instant où une session valide a été vue en ligne (ms). */
    lastSeenAt: number;
}

export interface StoredRecord {
    /** Empreinte de la clé normalisée : l'URL n'apparaît pas en clair. */
    id: string;
    category: OfflineCategory;
    savedAt: number;
    iv: ArrayBuffer;
    ct: ArrayBuffer;
}

export interface OfflineBackend {
    getMeta(): Promise<OfflineMeta | null>;
    setMeta(meta: OfflineMeta): Promise<void>;
    getKey(): Promise<CryptoKey | null>;
    setKey(key: CryptoKey): Promise<void>;
    getRecord(id: string): Promise<StoredRecord | null>;
    putRecord(record: StoredRecord): Promise<void>;
    deleteRecord(id: string): Promise<void>;
    listRecords(): Promise<StoredRecord[]>;
    /** Efface tout : enregistrements, clé et identité. */
    clear(): Promise<void>;
}

export class MemoryOfflineBackend implements OfflineBackend {
    private meta: OfflineMeta | null = null;
    private key: CryptoKey | null = null;
    private records = new Map<string, StoredRecord>();

    async getMeta() {
        return this.meta ? { ...this.meta } : null;
    }
    async setMeta(meta: OfflineMeta) {
        this.meta = { ...meta };
    }
    async getKey() {
        return this.key;
    }
    async setKey(key: CryptoKey) {
        this.key = key;
    }
    async getRecord(id: string) {
        return this.records.get(id) ?? null;
    }
    async putRecord(record: StoredRecord) {
        this.records.set(record.id, record);
    }
    async deleteRecord(id: string) {
        this.records.delete(id);
    }
    async listRecords() {
        return [...this.records.values()];
    }
    async clear() {
        this.meta = null;
        this.key = null;
        this.records.clear();
    }
}

// Base distincte de la file d'envoi (outbox.ts, « edupilot-offline » v1) : deux schémas dans une même base se gêneraient à la création des tables.
const DB_NAME = "edupilot-offline-vault";
const DB_VERSION = 1;
const STORE_RECORDS = "records";
const STORE_SINGLETONS = "singletons"; // clés « meta » et « key »

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("IndexedDB : requête échouée"));
    });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB : transaction échouée"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB : transaction annulée"));
    });
}

export class IndexedDbOfflineBackend implements OfflineBackend {
    private dbPromise: Promise<IDBDatabase> | null = null;

    constructor(private readonly factory: IDBFactory = indexedDB) {}

    private db(): Promise<IDBDatabase> {
        if (!this.dbPromise) {
            this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
                const open = this.factory.open(DB_NAME, DB_VERSION);
                open.onupgradeneeded = () => {
                    const db = open.result;
                    if (!db.objectStoreNames.contains(STORE_RECORDS)) db.createObjectStore(STORE_RECORDS, { keyPath: "id" });
                    if (!db.objectStoreNames.contains(STORE_SINGLETONS)) db.createObjectStore(STORE_SINGLETONS);
                };
                open.onsuccess = () => resolve(open.result);
                open.onerror = () => reject(open.error ?? new Error("IndexedDB indisponible"));
                open.onblocked = () => reject(new Error("IndexedDB bloquée"));
            }).catch((error) => {
                this.dbPromise = null;
                throw error;
            });
        }
        return this.dbPromise;
    }

    private async store<T>(name: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
        const db = await this.db();
        const tx = db.transaction(name, mode);
        const result = requestToPromise(run(tx.objectStore(name)));
        const [value] = await Promise.all([result, transactionDone(tx)]);
        return value;
    }

    async getMeta() {
        return ((await this.store<OfflineMeta | undefined>(STORE_SINGLETONS, "readonly", (s) => s.get("meta"))) ?? null) as OfflineMeta | null;
    }
    async setMeta(meta: OfflineMeta) {
        await this.store(STORE_SINGLETONS, "readwrite", (s) => s.put(meta, "meta"));
    }
    async getKey() {
        return ((await this.store<CryptoKey | undefined>(STORE_SINGLETONS, "readonly", (s) => s.get("key"))) ?? null) as CryptoKey | null;
    }
    async setKey(key: CryptoKey) {
        await this.store(STORE_SINGLETONS, "readwrite", (s) => s.put(key, "key"));
    }
    async getRecord(id: string) {
        return ((await this.store<StoredRecord | undefined>(STORE_RECORDS, "readonly", (s) => s.get(id))) ?? null) as StoredRecord | null;
    }
    async putRecord(record: StoredRecord) {
        await this.store(STORE_RECORDS, "readwrite", (s) => s.put(record));
    }
    async deleteRecord(id: string) {
        await this.store(STORE_RECORDS, "readwrite", (s) => s.delete(id));
    }
    async listRecords() {
        return (await this.store<StoredRecord[]>(STORE_RECORDS, "readonly", (s) => s.getAll())) ?? [];
    }
    async clear() {
        const db = await this.db();
        const tx = db.transaction([STORE_RECORDS, STORE_SINGLETONS], "readwrite");
        tx.objectStore(STORE_RECORDS).clear();
        tx.objectStore(STORE_SINGLETONS).clear();
        await transactionDone(tx);
    }
}

/** Coffre du navigateur, ou `null` là où IndexedDB ou WebCrypto manquent (navigation privée ancienne, etc.). */
export function createBrowserBackend(): OfflineBackend | null {
    if (typeof indexedDB === "undefined" || typeof crypto === "undefined" || !crypto.subtle) return null;
    return new IndexedDbOfflineBackend();
}
