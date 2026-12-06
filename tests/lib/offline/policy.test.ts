import { describe, it, expect } from "vitest";
import {
    classifyOfflineUrl,
    isOfflineRole,
    OFFLINE_MAX_AGE_MS,
    OFFLINE_CATEGORY_LABELS,
} from "@/lib/offline/policy";

describe("liste blanche de la consultation hors connexion", () => {
    it.each([
        ["/api/schedules", "schedule"],
        ["/api/grades?studentId=abc123", "grades"],
        ["/api/homework?limit=100", "homework"],
        ["/api/homework/hw_1", "homework"],
        ["/api/finance/my-children", "finance"],
        ["/api/finance/my-children/stu-9", "finance"],
        ["/api/finance/my-payments", "finance"],
        ["/api/bulletins?studentId=s1&periodId=p1", "bulletins"],
    ])("accepte %s", (url, category) => {
        expect(classifyOfflineUrl(url)?.category).toBe(category);
    });

    it("normalise la clé : mêmes paramètres dans un autre ordre = même clé", () => {
        const a = classifyOfflineUrl("/api/bulletins?studentId=s1&periodId=p1");
        const b = classifyOfflineUrl("/api/bulletins?periodId=p1&studentId=s1");
        expect(a?.key).toBe(b?.key);
        expect(a?.key).toBe("/api/bulletins?periodId=p1&studentId=s1");
    });

    it.each([
        "/api/medical-records",
        "/api/medical-records?studentId=s1",
        "/api/health/vaccinations",
        "/api/students/s1/health",
        "/api/emergency-contacts",
        "/api/wellbeing/pulse",
        "/api/appointments",
        "/api/finance/my-children/s1/health",
        "/api/schedules/../medical-records",
        "/api/schedules/%2e%2e/medical-records",
        "/api/users",
        "/api/payments/initiate",
        "/api/payments/p1/invoice",
        "/api/auth/session",
        "/api/user/profile",
        "/dashboard/finance",
        "https://autre.example/api/schedules",
        "//autre.example/api/schedules",
        "",
    ])("refuse %s", (url) => {
        expect(classifyOfflineUrl(url)).toBeNull();
    });

    it("refuse un paramètre inconnu ou un identifiant suspect", () => {
        expect(classifyOfflineUrl("/api/grades?studentId=a&debug=1")).toBeNull();
        expect(classifyOfflineUrl("/api/grades?studentId=a%20b")).toBeNull();
        expect(classifyOfflineUrl("/api/homework/a%2Fb")).toBeNull();
        expect(classifyOfflineUrl("/api/bulletins?studentId=" + "x".repeat(200))).toBeNull();
    });

    it("refuse les valeurs non texte", () => {
        expect(classifyOfflineUrl(undefined as unknown as string)).toBeNull();
        expect(classifyOfflineUrl(null as unknown as string)).toBeNull();
        expect(classifyOfflineUrl(42 as unknown as string)).toBeNull();
    });

    it("n'ouvre la consultation qu'aux familles et aux élèves", () => {
        expect(isOfflineRole("PARENT")).toBe(true);
        expect(isOfflineRole("STUDENT")).toBe(true);
        for (const role of ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "STAFF", "ACCOUNTANT", "NETWORK_ADMIN", "", undefined, null]) {
            expect(isOfflineRole(role as string)).toBe(false);
        }
    });

    it("garde 7 jours et nomme chaque catégorie en français", () => {
        expect(OFFLINE_MAX_AGE_MS).toBe(7 * 24 * 3600 * 1000);
        expect(Object.keys(OFFLINE_CATEGORY_LABELS).sort()).toEqual(["bulletins", "finance", "grades", "homework", "schedule"]);
    });
});
