/**
 * Dossier d'un paquet installé (polices de pdf.js, données de Tesseract), sur le disque.
 *
 * Sous Node (tests, scripts), `require.resolve` rend un chemin. Dans le build de production
 * (Turbopack), il rend un NUMÉRO de module : `dirname(numéro)` levait une TypeError et aucun
 * bulletin sur le modèle de l'école ne pouvait être produit (relevé au tournage, phase 08).
 * Repli : le dossier node_modules du répertoire de l'application, que le déploiement embarque
 * (next.config `outputFileTracingIncludes`).
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export function packageDir(name: string): string {
    try {
        const resolved: unknown = createRequire(import.meta.url).resolve(`${name}/package.json`);
        if (typeof resolved === "string") return dirname(resolved);
    } catch {
        // Paquet introuvable par la résolution : repli sur node_modules ci-dessous.
    }
    return join(process.cwd(), "node_modules", name);
}
