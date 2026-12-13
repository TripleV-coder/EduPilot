/** Notifications par thème et par canal (phase 05, TD-029). */
import { describe, expect, it } from "vitest";
import { isMuted, sanitizeMutedTopics, topicForFamilyKind, topicForNotificationType } from "@/lib/notifications/preferences";

describe("préférences de notification", () => {
    it("chaque type de notification a son thème ; sécurité et système ne se coupent jamais", () => {
        expect(topicForNotificationType("GRADE")).toBe("NOTES");
        expect(topicForNotificationType("BULLETIN")).toBe("NOTES");
        expect(topicForNotificationType("ATTENDANCE")).toBe("ABSENCES");
        expect(topicForNotificationType("PAYMENT")).toBe("PAIEMENTS");
        expect(topicForNotificationType("MESSAGE")).toBe("MESSAGES");
        expect(topicForNotificationType("INFO")).toBe("ECOLE");
        expect(topicForNotificationType("SYSTEM")).toBeNull();
        expect(topicForNotificationType("ERROR")).toBeNull();
        expect(topicForNotificationType(undefined)).toBeNull();
    });

    it("messages aux familles : thème selon le genre de message", () => {
        expect(topicForFamilyKind("GRADES")).toBe("NOTES");
        expect(topicForFamilyKind("ATTENDANCE")).toBe("ABSENCES");
        expect(topicForFamilyKind("REMINDER")).toBe("PAIEMENTS");
        expect(topicForFamilyKind("CUSTOM")).toBe("ECOLE");
    });

    it("seules des clés connues sont gardées, sans doublon", () => {
        expect(sanitizeMutedTopics(["PUSH:NOTES", "PUSH:NOTES", "FAMILY:PAIEMENTS", "EMAIL:NOTES", "PUSH:SECURITE", "n'importe quoi"])).toEqual(["FAMILY:PAIEMENTS", "PUSH:NOTES"]);
    });

    it("coupé seulement pour la personne, le canal et le thème choisis", () => {
        const muted = new Map([["u1", new Set(["PUSH:NOTES"])]]);
        expect(isMuted(muted, "u1", "PUSH", "NOTES")).toBe(true);
        expect(isMuted(muted, "u1", "FAMILY", "NOTES")).toBe(false);
        expect(isMuted(muted, "u1", "PUSH", "PAIEMENTS")).toBe(false);
        expect(isMuted(muted, "u2", "PUSH", "NOTES")).toBe(false);
        expect(isMuted(muted, "u1", "PUSH", null)).toBe(false);
        expect(isMuted(muted, null, "PUSH", "NOTES")).toBe(false);
    });
});
