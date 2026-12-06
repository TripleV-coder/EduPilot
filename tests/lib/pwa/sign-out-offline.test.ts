// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

const order: string[] = [];
vi.mock("@/lib/offline/runtime", () => ({
    endOfflineSession: vi.fn(async () => {
        order.push("coffre purgé");
    }),
}));
vi.mock("@/lib/pwa/push-client", () => ({
    unsubscribeThisDevice: vi.fn(async () => {
        order.push("push arrêté");
    }),
}));
const outbox = { ops: [] as Array<{ id: string; label: string }> };
vi.mock("@/lib/offline/outbox", () => ({
    browserOutbox: () => ({ all: async () => outbox.ops, clear: async () => { outbox.ops = []; } }),
    flushOutbox: vi.fn(async () => undefined),
    pendingFor: async () => outbox.ops,
}));
vi.mock("@/lib/offline/senders", () => ({ sendOutboxOp: vi.fn() }));
vi.mock("next-auth/react", () => ({
    getSession: vi.fn(async () => ({ user: { id: "u1" } })),
    signOut: vi.fn(async () => {
        order.push("session fermée");
    }),
}));

import { signOutAndPurge } from "@/lib/pwa/sign-out";
import { endOfflineSession } from "@/lib/offline/runtime";

beforeEach(() => {
    order.length = 0;
    outbox.ops = [];
    vi.mocked(endOfflineSession).mockClear();
});

describe("déconnexion", () => {
    it("efface les données gardées pour la consultation hors connexion avant de fermer la session", async () => {
        await signOutAndPurge({ callbackUrl: "/login" });
        expect(endOfflineSession).toHaveBeenCalledTimes(1);
        expect(order.indexOf("coffre purgé")).toBeLessThan(order.indexOf("session fermée"));
        expect(order).toContain("push arrêté");
    });

    it("efface le coffre même si l'arrêt du push échoue", async () => {
        const { unsubscribeThisDevice } = await import("@/lib/pwa/push-client");
        vi.mocked(unsubscribeThisDevice).mockRejectedValueOnce(new Error("pas de service worker"));
        await signOutAndPurge({ redirect: false });
        expect(endOfflineSession).toHaveBeenCalledTimes(1);
        expect(order).toContain("session fermée");
    });

    it("la déconnexion aboutit même si la purge du coffre échoue", async () => {
        vi.mocked(endOfflineSession).mockRejectedValueOnce(new Error("IndexedDB bloquée"));
        await signOutAndPurge({ redirect: false });
        expect(order).toContain("session fermée");
    });

    it("saisies hors ligne non envoyées et refus de la personne : rien n'est effacé, on reste connecté", async () => {
        outbox.ops = [{ id: "a", label: "Appel 6e A" }];
        vi.spyOn(window, "confirm").mockReturnValue(false);
        await signOutAndPurge({ redirect: false }, "u1");
        expect(endOfflineSession).not.toHaveBeenCalled();
        expect(order).not.toContain("session fermée");
        expect(outbox.ops).toHaveLength(1);
    });

    it("saisies restantes et accord de la personne : file et coffre effacés, puis session fermée", async () => {
        outbox.ops = [{ id: "a", label: "Appel 6e A" }];
        vi.spyOn(window, "confirm").mockReturnValue(true);
        await signOutAndPurge({ redirect: false }, "u1");
        expect(outbox.ops).toHaveLength(0);
        expect(endOfflineSession).toHaveBeenCalledTimes(1);
        expect(order).toContain("session fermée");
    });
});
