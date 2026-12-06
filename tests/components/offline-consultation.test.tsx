// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, act, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

type Listener = () => void;
const store = {
    value: null as number | null,
    listeners: new Set<Listener>(),
    set(v: number | null) {
        this.value = v;
        this.listeners.forEach((l) => l());
    },
};
const kept = { entries: [] as unknown[], fail: false };
const startOfflineSession = vi.fn(async () => undefined);
const endOfflineSession = vi.fn(async () => undefined);

vi.mock("@/lib/offline/runtime", () => ({
    subscribeServed: (l: Listener) => {
        store.listeners.add(l);
        return () => store.listeners.delete(l);
    },
    getServedSnapshot: () => store.value,
    readKeptEntries: async () => {
        if (kept.fail) throw new Error("IndexedDB indisponible");
        return kept.entries;
    },
    startOfflineSession: (...a: unknown[]) => (startOfflineSession as (...x: unknown[]) => Promise<void>)(...a),
    endOfflineSession: () => endOfflineSession(),
}));

let sessionState: { status: string; data: unknown } = { status: "loading", data: null };
vi.mock("next-auth/react", () => ({
    useSession: () => sessionState,
    signOut: vi.fn(),
    signIn: vi.fn(),
}));

import { OfflineDataBanner } from "@/components/pwa/offline-data-banner";
import { OfflineSessionSync } from "@/components/pwa/offline-session-sync";
import { OfflineKeptData } from "@/components/pwa/offline-kept-data";

beforeEach(() => {
    store.value = null;
    store.listeners.clear();
    kept.entries = [];
    kept.fail = false;
    startOfflineSession.mockClear();
    endOfflineSession.mockClear();
    sessionState = { status: "loading", data: null };
});
afterEach(cleanup);

describe("bandeau « hors connexion »", () => {
    it("n'affiche rien quand toutes les données sont fraîches", () => {
        render(<OfflineDataBanner />);
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("affiche la date des données gardées, puis disparaît au retour des données fraîches", () => {
        render(<OfflineDataBanner />);
        act(() => store.set(new Date(2026, 11, 6, 8, 5).getTime()));
        expect(screen.getByRole("status")).toHaveTextContent("Données du 06/12 à 08:05 — hors connexion");
        act(() => store.set(null));
        expect(screen.queryByRole("status")).toBeNull();
    });
});

describe("synchronisation de la session avec le coffre", () => {
    it("démarre le coffre pour une famille connectée, avec son école active", () => {
        sessionState = { status: "authenticated", data: { user: { id: "u1", role: "PARENT", schoolId: "sch1" } } };
        render(<OfflineSessionSync />);
        expect(startOfflineSession).toHaveBeenCalledWith({ userId: "u1", schoolId: "sch1", role: "PARENT" });
    });

    it("vide le coffre quand la session n'existe plus (en ligne)", () => {
        sessionState = { status: "unauthenticated", data: null };
        Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
        render(<OfflineSessionSync />);
        expect(endOfflineSession).toHaveBeenCalledTimes(1);
    });

    it("ne vide rien hors connexion (la session ne peut pas être relue)", () => {
        sessionState = { status: "unauthenticated", data: null };
        Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
        render(<OfflineSessionSync />);
        expect(endOfflineSession).not.toHaveBeenCalled();
        Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    });

    it("ne fait rien pendant le chargement de la session", () => {
        render(<OfflineSessionSync />);
        expect(startOfflineSession).not.toHaveBeenCalled();
        expect(endOfflineSession).not.toHaveBeenCalled();
    });
});

describe("page Hors ligne : données gardées", () => {
    it("affiche le chargement puis un état vide honnête", async () => {
        render(<OfflineKeptData />);
        expect(screen.getByRole("status")).toHaveTextContent("Recherche des données gardées");
        await waitFor(() => expect(screen.getByText(/Aucune donnée n'est gardée sur cet appareil/)).toBeInTheDocument());
    });

    it("affiche une erreur quand le stockage de l'appareil est illisible", async () => {
        kept.fail = true;
        render(<OfflineKeptData />);
        await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Impossible de lire les données gardées"));
    });

    it("affiche chaque catégorie gardée avec sa date", async () => {
        const savedAt = new Date(2026, 11, 6, 8, 5).getTime();
        kept.entries = [
            { url: "/api/homework?limit=100", category: "homework", savedAt, data: { data: [{ id: "h", title: "Exercices 4 à 8", dueDate: "2026-12-10T00:00:00.000Z", classSubject: { subject: { name: "Maths" } } }] } },
            { url: "/api/finance/my-payments", category: "finance", savedAt, data: { totalPending: 80000, totalPaid: 50000, payments: [] } },
        ];
        render(<OfflineKeptData />);
        await waitFor(() => expect(screen.getByText("Exercices 4 à 8")).toBeInTheDocument());
        expect(screen.getByRole("heading", { name: "Devoirs" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Solde et paiements" })).toBeInTheDocument();
        expect(screen.getAllByText(/Données du 06\/12 à 08:05 — hors connexion/).length).toBeGreaterThan(0);
        expect(screen.queryByRole("heading", { name: "Notes" })).toBeNull();
    });
});
