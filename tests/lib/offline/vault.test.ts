// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import { OfflineVault } from "@/lib/offline/vault";
import { MemoryOfflineBackend } from "@/lib/offline/storage";
import { OFFLINE_MAX_AGE_MS } from "@/lib/offline/policy";

const DAY = 24 * 3600 * 1000;
let clock = Date.UTC(2026, 11, 6, 8, 0, 0);
const now = () => clock;
let backend: MemoryOfflineBackend;
let vault: OfflineVault;
const parentA = { userId: "u-parent", schoolId: "school-a" };

beforeEach(() => {
    clock = Date.UTC(2026, 11, 6, 8, 0, 0);
    backend = new MemoryOfflineBackend();
    vault = new OfflineVault(backend, { now });
});

describe("conservation chiffrée", () => {
    it("restitue ce qui a été gardé, avec sa date", async () => {
        await vault.start(parentA);
        expect(await vault.remember("/api/schedules", [{ id: "s1", room: "Salle 4" }])).toBe(true);
        const back = await vault.recall("/api/schedules");
        expect(back).toEqual({ data: [{ id: "s1", room: "Salle 4" }], savedAt: clock, category: "schedule", url: "/api/schedules" });
    });

    it("n'écrit jamais rien de lisible dans le stockage", async () => {
        await vault.start(parentA);
        await vault.remember("/api/finance/my-children/stu-777", { remaining: 123456, lastName: "Kouassi" });
        const records = await backend.listRecords();
        expect(records).toHaveLength(1);
        const dump = JSON.stringify(records.map((r) => ({ ...r, iv: Array.from(new Uint8Array(r.iv)), ct: Array.from(new Uint8Array(r.ct)) })));
        const raw = new TextDecoder("latin1").decode(new Uint8Array(records[0].ct));
        for (const secret of ["Kouassi", "123456", "stu-777", "my-children"]) {
            expect(dump).not.toContain(secret);
            expect(raw).not.toContain(secret);
        }
    });

    it("la clé est non extractible", async () => {
        await vault.start(parentA);
        const key = await backend.getKey();
        expect(key).not.toBeNull();
        expect(key!.extractable).toBe(false);
        await expect(crypto.subtle.exportKey("raw", key!)).rejects.toThrow();
    });

    it("refuse une URL hors liste blanche, y compris le médical", async () => {
        await vault.start(parentA);
        expect(await vault.remember("/api/medical-records?studentId=s1", { allergies: ["x"] })).toBe(false);
        expect(await vault.remember("/api/users", [])).toBe(false);
        expect(await vault.list()).toEqual([]);
        expect(await backend.listRecords()).toHaveLength(0);
    });

    it("ne garde rien avant start() (aucune session connue)", async () => {
        expect(await vault.remember("/api/schedules", [])).toBe(false);
        expect(await backend.listRecords()).toHaveLength(0);
    });

    it("recall d'une URL inconnue ou non autorisée renvoie null", async () => {
        await vault.start(parentA);
        expect(await vault.recall("/api/schedules")).toBeNull();
        expect(await vault.recall("/api/medical-records")).toBeNull();
    });

    it("remplace la version précédente de la même URL", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", [1]);
        clock += 1000;
        await vault.remember("/api/schedules", [2]);
        expect((await vault.recall("/api/schedules"))?.data).toEqual([2]);
        expect(await backend.listRecords()).toHaveLength(1);
    });

    it("plafonne chaque catégorie en supprimant les plus anciennes", async () => {
        await vault.start(parentA);
        for (let i = 0; i < 35; i++) {
            clock += 1000;
            await vault.remember(`/api/bulletins?studentId=s${i}&periodId=p1`, { i });
        }
        expect(await vault.list()).toHaveLength(30);
        expect(await vault.recall("/api/bulletins?studentId=s0&periodId=p1")).toBeNull();
        expect((await vault.recall("/api/bulletins?studentId=s34&periodId=p1"))?.data).toEqual({ i: 34 });
    });

    it("un contenu chiffré déplacé vers une autre entrée n'est pas restitué", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", ["horaire"]);
        await vault.remember("/api/finance/my-payments", ["paiement"]);
        const records = await backend.listRecords();
        const schedule = records.find((r) => r.category === "schedule")!;
        const finance = records.find((r) => r.category === "finance")!;
        await backend.putRecord({ ...schedule, iv: finance.iv, ct: finance.ct });
        expect(await vault.recall("/api/schedules")).toBeNull();
        expect((await vault.recall("/api/finance/my-payments"))?.data).toEqual(["paiement"]);
    });
});

describe("purge", () => {
    it("purge() efface données, clé et identité", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", [1]);
        await vault.purge();
        expect(await backend.listRecords()).toHaveLength(0);
        expect(await backend.getKey()).toBeNull();
        expect(await backend.getMeta()).toBeNull();
        expect(await vault.recall("/api/schedules")).toBeNull();
        expect(await vault.remember("/api/schedules", [1])).toBe(false);
    });

    it("changement de compte sur le même appareil = purge", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", ["a"]);
        await vault.start({ userId: "u-autre", schoolId: "school-a" });
        expect(await vault.recall("/api/schedules")).toBeNull();
        expect(await backend.listRecords()).toHaveLength(0);
    });

    it("changement d'école active = purge", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", ["a"]);
        await vault.start({ userId: "u-parent", schoolId: "school-b" });
        expect(await vault.list()).toEqual([]);
    });

    it("même compte, même école : les données restent", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", ["a"]);
        clock += DAY;
        const second = new OfflineVault(backend, { now });
        await second.start(parentA);
        expect((await second.recall("/api/schedules"))?.data).toEqual(["a"]);
    });

    it("après 7 jours sans connexion : plus rien, même sans session (page hors ligne)", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", ["a"]);
        clock += OFFLINE_MAX_AGE_MS - 1;
        expect(await new OfflineVault(backend, { now }).recall("/api/schedules")).not.toBeNull();
        clock += 2;
        const lateReader = new OfflineVault(backend, { now });
        expect(await lateReader.list()).toEqual([]);
        expect(await backend.listRecords()).toHaveLength(0);
        expect(await backend.getKey()).toBeNull();
    });

    it("une nouvelle connexion repousse l'échéance des 7 jours", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", ["a"]);
        clock += 6 * DAY;
        await vault.start(parentA);
        clock += 6 * DAY;
        expect((await new OfflineVault(backend, { now }).recall("/api/schedules"))?.data).toEqual(["a"]);
    });

    it("start() après expiration repart d'un coffre vide avec une nouvelle clé", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", ["a"]);
        const oldKey = await backend.getKey();
        clock += 8 * DAY;
        await vault.start(parentA);
        expect(await vault.recall("/api/schedules")).toBeNull();
        expect(await backend.getKey()).not.toBe(oldKey);
    });

    it("start() sans identifiant d'utilisateur purge et ne garde rien", async () => {
        await vault.start(parentA);
        await vault.remember("/api/schedules", ["a"]);
        await vault.start({ userId: "", schoolId: null });
        expect(await backend.listRecords()).toHaveLength(0);
        expect(await vault.remember("/api/schedules", ["b"])).toBe(false);
    });
});

describe("robustesse", () => {
    it("un stockage en panne ne casse pas la lecture en ligne", async () => {
        const broken = new MemoryOfflineBackend();
        broken.putRecord = async () => {
            throw new Error("quota");
        };
        const v = new OfflineVault(broken, { now });
        await v.start(parentA);
        await expect(v.remember("/api/schedules", [1])).resolves.toBe(false);
    });

    it("des données non sérialisables sont refusées sans erreur", async () => {
        await vault.start(parentA);
        const circular: Record<string, unknown> = {};
        circular.self = circular;
        await expect(vault.remember("/api/schedules", circular)).resolves.toBe(false);
    });

    it("gère un volume important (500 notes)", async () => {
        await vault.start(parentA);
        const grades = Array.from({ length: 500 }, (_, i) => ({ id: `g${i}`, value: i % 21 }));
        await vault.remember("/api/grades?studentId=s1", { data: grades });
        expect(((await vault.recall("/api/grades?studentId=s1"))?.data as { data: unknown[] }).data).toHaveLength(500);
    });
});
