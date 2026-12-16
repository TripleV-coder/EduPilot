/**
 * SEC-04 tranche B : périmètre de l'opérateur de la plateforme (SUPER_ADMIN).
 * Liste blanche : sa console et son propre compte ; tout le reste (données d'école) est refusé.
 */
import { describe, expect, it } from "vitest";
import { isPlatformPath } from "@/lib/security/platform-scope";

describe("isPlatformPath", () => {
    it("ouvre la console de la plateforme et le compte de la personne", () => {
        for (const path of [
            "/api/root/schools",
            "/api/root/schools/abc/subscription",
            "/api/auth/mfa/setup",
            "/api/user/profile",
            "/api/notifications",
            "/api/compliance/consents",
            "/api/compliance/data-requests", // ses demandes : la route borne l'opérateur aux siennes
            "/api/notifications/abc", // sa notification : la route vérifie qu'elle est la sienne
            "/api/reference/cities",
            "/api/system/backup",
            "/dashboard/root-control",
            "/dashboard/root-control/schools",
            "/dashboard/settings/profile",
            "/dashboard/admin",
        ]) {
            expect(isPlatformPath(path), path).toBe(true);
        }
    });

    it("ferme toutes les données d'école, même voisines d'un chemin ouvert", () => {
        for (const path of [
            "/api/students",
            "/api/students/abc",
            "/api/finance/payments",
            "/api/grades",
            "/api/messages",
            "/api/medical-records",
            "/api/schools/context",
            "/api/admin/curriculum-config",
            "/api/compliance/data-requests/abc",
            "/api/compliance/dashboard",
            "/api/notifications/sms",
            "/api/notifications/abc/def",
            "/api/performances",
            "/dashboard",
            "/dashboard/students",
            "/dashboard/settings",
            "/dashboard/settings/subjects",
            "/dashboard/admin/logs",
            "/dashboard/root-controlx",
        ]) {
            expect(isPlatformPath(path), path).toBe(false);
        }
    });

    it("ne filtre que /api et /dashboard (pages publiques, connexion)", () => {
        expect(isPlatformPath("/login")).toBe(true);
        expect(isPlatformPath("/verifier/recu/abc")).toBe(true);
    });
});
