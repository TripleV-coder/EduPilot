// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { SWRConfig } from "swr";

/**
 * Onglet Santé de la fiche élève : lecture pour tous les rôles autorisés ;
 * le personnel de santé et le parent peuvent ouvrir le dossier et ajouter un
 * contact d'urgence (décision du 2026-12-06). L'élève ne modifie rien.
 */
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { StudentHealthTab } from "@/components/students/student-health-tab";

const record = {
    id: "rec-1", bloodType: "O+", conditions: [], medications: [], notes: null,
    allergies: [], vaccinations: [], emergencyContacts: [],
};

let getResponse: () => Response;
let posts: Array<{ url: string; body: unknown }>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
    posts = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
            posts.push({ url, body: JSON.parse(String(init.body)) });
            return json({ id: "new" }, 201);
        }
        return getResponse();
    }));
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const view = (canComplete: boolean) =>
    render(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
            <StudentHealthTab studentId="stu-1" canComplete={canComplete} />
        </SWRConfig>,
    );

describe("StudentHealthTab", () => {
    it("sans dossier : le parent peut l'ouvrir", async () => {
        getResponse = () => json({ error: "Dossier médical non trouvé" }, 404);
        view(true);
        fireEvent.click(await screen.findByRole("button", { name: "Ouvrir le dossier médical" }));
        await waitFor(() => expect(posts).toEqual([{ url: "/api/medical-records", body: { studentId: "stu-1" } }]));
    });

    it("sans droit de saisie : aucun bouton, renvoi vers le module Santé", async () => {
        getResponse = () => json({ error: "Dossier médical non trouvé" }, 404);
        view(false);
        expect(await screen.findByText("Il se crée depuis le module Santé.")).toBeInTheDocument();
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });

    it("ajoute un contact d'urgence au dossier existant", async () => {
        getResponse = () => json(record);
        view(true);
        fireEvent.click(await screen.findByRole("button", { name: "Ajouter un contact" }));
        expect(screen.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
        fireEvent.change(screen.getByLabelText("Nom"), { target: { value: "Awa Kora" } });
        fireEvent.change(screen.getByLabelText("Lien avec l'élève"), { target: { value: "Mère" } });
        fireEvent.change(screen.getByLabelText("Téléphone"), { target: { value: "+22990000000" } });
        fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
        await waitFor(() =>
            expect(posts).toEqual([{
                url: "/api/medical-records/rec-1/emergency-contacts",
                body: { name: "Awa Kora", relationship: "Mère", phone: "+22990000000", isPrimary: false },
            }]),
        );
    });

    it("lecture seule (élève) : aucun ajout possible", async () => {
        getResponse = () => json(record);
        view(false);
        expect(await screen.findByText("O+")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Ajouter un contact" })).not.toBeInTheDocument();
    });
});
