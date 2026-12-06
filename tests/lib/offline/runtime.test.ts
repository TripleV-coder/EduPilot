// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { MemoryOfflineBackend } from "@/lib/offline/storage";
import {
    configureOfflineRuntime,
    startOfflineSession,
    endOfflineSession,
    getServedSnapshot,
    subscribeServed,
    readKeptEntries,
    rememberResponse,
    recallResponse,
} from "@/lib/offline/runtime";
import { fetcher } from "@/lib/fetcher";

let clock = Date.UTC(2026, 11, 6, 8, 0, 0);
let backend: MemoryOfflineBackend;
const parent = { userId: "u1", schoolId: "sch1", role: "PARENT" };

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
    clock = Date.UTC(2026, 11, 6, 8, 0, 0);
    backend = new MemoryOfflineBackend();
    configureOfflineRuntime({ backend, now: () => clock });
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe("session hors connexion", () => {
    it("ne garde rien pour un rôle non ouvert (enseignant, direction…) et vide le coffre", async () => {
        await startOfflineSession(parent);
        rememberResponse("/api/schedules", [1]);
        await vi.waitFor(async () => expect(await readKeptEntries()).toHaveLength(1));
        await startOfflineSession({ userId: "u2", schoolId: "sch1", role: "TEACHER" });
        expect(await readKeptEntries()).toEqual([]);
        rememberResponse("/api/schedules", [2]);
        await new Promise((r) => setTimeout(r, 20));
        expect(await backend.listRecords()).toHaveLength(0);
    });

    it("endOfflineSession (déconnexion) efface tout et plus rien ne se garde ensuite", async () => {
        await startOfflineSession(parent);
        rememberResponse("/api/schedules", [1]);
        await vi.waitFor(async () => expect(await backend.listRecords()).toHaveLength(1));
        await endOfflineSession();
        expect(await backend.listRecords()).toHaveLength(0);
        expect(await backend.getKey()).toBeNull();
        rememberResponse("/api/schedules", [3]);
        await new Promise((r) => setTimeout(r, 20));
        expect(await backend.listRecords()).toHaveLength(0);
    });
});

describe("fetcher et consultation hors connexion", () => {
    it("garde une réponse en ligne puis la sert quand le réseau tombe, en le signalant", async () => {
        await startOfflineSession(parent);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse([{ id: "c1", room: "B2" }])));
        expect(await fetcher("/api/schedules")).toEqual([{ id: "c1", room: "B2" }]);
        await vi.waitFor(async () => expect(await backend.listRecords()).toHaveLength(1));

        clock += 3600_000;
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        expect(getServedSnapshot()).toBeNull();
        expect(await fetcher("/api/schedules")).toEqual([{ id: "c1", room: "B2" }]);
        expect(getServedSnapshot()).toBe(Date.UTC(2026, 11, 6, 8, 0, 0));
    });

    it("prévient les abonnés et retire le bandeau dès qu'une réponse fraîche arrive", async () => {
        await startOfflineSession(parent);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse({ ok: 1 })));
        await fetcher("/api/finance/my-payments");
        await vi.waitFor(async () => expect(await backend.listRecords()).toHaveLength(1));
        vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("réseau")));
        const listener = vi.fn();
        const unsubscribe = subscribeServed(listener);
        await fetcher("/api/finance/my-payments");
        expect(listener).toHaveBeenCalled();
        expect(getServedSnapshot()).not.toBeNull();
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse({ ok: 2 })));
        expect(await fetcher("/api/finance/my-payments")).toEqual({ ok: 2 });
        expect(getServedSnapshot()).toBeNull();
        unsubscribe();
    });

    it("sans donnée gardée, l'erreur réseau reste une erreur honnête", async () => {
        await startOfflineSession(parent);
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        await expect(fetcher("/api/schedules")).rejects.toThrow("Failed to fetch");
        expect(getServedSnapshot()).toBeNull();
    });

    it("une erreur HTTP (403, 500) n'est jamais remplacée par des données gardées", async () => {
        await startOfflineSession(parent);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse([1])));
        await fetcher("/api/schedules");
        await vi.waitFor(async () => expect(await backend.listRecords()).toHaveLength(1));
        vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => jsonResponse({ error: "Accès refusé" }, 403)));
        await expect(fetcher("/api/schedules")).rejects.toThrow("Accès refusé");
        expect(getServedSnapshot()).toBeNull();
    });

    it("n'enregistre ni les URL hors liste blanche ni, jamais, le médical", async () => {
        await startOfflineSession(parent);
        vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => jsonResponse({ allergies: ["arachide"] })));
        await fetcher("/api/medical-records?studentId=s1");
        await fetcher("/api/user/profile");
        await new Promise((r) => setTimeout(r, 20));
        expect(await backend.listRecords()).toHaveLength(0);
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        await expect(fetcher("/api/medical-records?studentId=s1")).rejects.toThrow();
    });

    it("ne sert rien après la déconnexion", async () => {
        await startOfflineSession(parent);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse([1])));
        await fetcher("/api/schedules");
        await vi.waitFor(async () => expect(await backend.listRecords()).toHaveLength(1));
        await endOfflineSession();
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        await expect(fetcher("/api/schedules")).rejects.toThrow();
        expect(await recallResponse("/api/schedules")).toBeNull();
    });

    it("un autre utilisateur sur le même appareil ne voit rien du précédent", async () => {
        await startOfflineSession(parent);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse([{ secret: "enfant de u1" }])));
        await fetcher("/api/schedules");
        await vi.waitFor(async () => expect(await backend.listRecords()).toHaveLength(1));
        await startOfflineSession({ userId: "u2", schoolId: "sch1", role: "PARENT" });
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        await expect(fetcher("/api/schedules")).rejects.toThrow();
    });
});
