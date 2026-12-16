import { describe, it, expect, vi, afterEach } from "vitest";
import { join } from "node:path";

/**
 * Build de production (Turbopack) : `require.resolve` rend un numéro de module, pas un chemin.
 * `dirname(numéro)` levait une TypeError et aucun bulletin sur le modèle de l'école ne sortait
 * (« Erreur lors de la production du bulletin », relevé au tournage de la phase 08).
 */
const resolveResult = vi.hoisted(() => ({ value: 555876 as unknown }));
vi.mock("node:module", () => ({
    createRequire: () => ({
        resolve: () => {
            if (resolveResult.value instanceof Error) throw resolveResult.value;
            return resolveResult.value;
        },
    }),
}));

import { packageDir } from "@/lib/bulletins/model/package-dir";

afterEach(() => {
    resolveResult.value = 555876;
});

describe("packageDir", () => {
    it("numéro de module (build de production) : repli sur node_modules de l'application", () => {
        expect(packageDir("pdfjs-dist")).toBe(join(process.cwd(), "node_modules", "pdfjs-dist"));
    });

    it("chemin rendu par la résolution (Node) : son dossier", () => {
        resolveResult.value = "/srv/app/node_modules/pdfjs-dist/package.json";
        expect(packageDir("pdfjs-dist")).toBe("/srv/app/node_modules/pdfjs-dist");
    });

    it("paquet introuvable : repli sur node_modules, sans lever d'erreur", () => {
        resolveResult.value = new Error("Cannot find module");
        expect(packageDir("@tesseract.js-data/fra")).toBe(join(process.cwd(), "node_modules", "@tesseract.js-data/fra"));
    });
});
