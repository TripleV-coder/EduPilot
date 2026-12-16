/**
 * Notifications par thème et par canal (phase 05, TD-029).
 *
 * Chaque personne peut couper un thème sur un canal :
 *  - PUSH : notification sur ses appareils (navigateur, application installée) ;
 *  - FAMILY : WhatsApp, et SMS en secours, envoyés aux familles.
 * Le centre de notifications de l'application garde TOUJOURS tout : couper un canal n'efface rien.
 * Les messages de sécurité et de compte (codes de connexion, alertes système) ne se coupent jamais.
 *
 * Stockage : `CommunicationPreference.mutedTopics`, valeurs « CANAL:THEME ».
 */
import type { NotificationType } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { SMSType } from "@/lib/notifications/sms-service";

export const NOTIFICATION_CHANNELS = ["PUSH", "FAMILY"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_TOPICS = [
    { id: "NOTES", label: "Notes et bulletins" },
    { id: "ABSENCES", label: "Absences et retards" },
    { id: "PAIEMENTS", label: "Paiements et rappels" },
    { id: "MESSAGES", label: "Messages" },
    { id: "ECOLE", label: "Informations de l'école" },
] as const;
export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number]["id"];

const TOPIC_IDS = new Set<string>(NOTIFICATION_TOPICS.map((t) => t.id));

/** Thème d'une notification de l'application ; null = jamais coupée (sécurité, système, erreur). */
export function topicForNotificationType(type: NotificationType | string | null | undefined): NotificationTopic | null {
    switch (type) {
        case "GRADE":
        case "BULLETIN":
            return "NOTES";
        case "ATTENDANCE":
            return "ABSENCES";
        case "PAYMENT":
            return "PAIEMENTS";
        case "MESSAGE":
            return "MESSAGES";
        case "INFO":
        case "SUCCESS":
        case "WARNING":
        case "ENROLLMENT":
            return "ECOLE";
        default:
            return null;
    }
}

/** Thème d'un message WhatsApp / SMS aux familles. */
export function topicForFamilyKind(kind: SMSType): NotificationTopic {
    switch (kind) {
        case "GRADES":
            return "NOTES";
        case "ATTENDANCE":
            return "ABSENCES";
        case "PAYMENT":
        case "REMINDER":
            return "PAIEMENTS";
        default:
            return "ECOLE";
    }
}

export const mutedKey = (channel: NotificationChannel, topic: NotificationTopic) => `${channel}:${topic}`;

/** Ne garde que des clés connues (« PUSH:NOTES »…) : une valeur inventée n'est jamais enregistrée. */
export function sanitizeMutedTopics(values: readonly string[]): string[] {
    const out = new Set<string>();
    for (const value of values) {
        const [channel, topic] = value.split(":");
        if ((NOTIFICATION_CHANNELS as readonly string[]).includes(channel) && TOPIC_IDS.has(topic)) out.add(`${channel}:${topic}`);
    }
    return [...out].sort();
}

/** Clés coupées de chaque personne (absente = rien de coupé). */
export async function mutedTopicsByUser(userIds: readonly string[]): Promise<Map<string, Set<string>>> {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (ids.length === 0) return new Map();
    const rows = await prisma.communicationPreference.findMany({
        where: { userId: { in: ids }, NOT: { mutedTopics: { isEmpty: true } } },
        select: { userId: true, mutedTopics: true },
    });
    return new Map(rows.map((r) => [r.userId, new Set(r.mutedTopics)]));
}

export function isMuted(muted: Map<string, Set<string>>, userId: string | null | undefined, channel: NotificationChannel, topic: NotificationTopic | null): boolean {
    if (!userId || !topic) return false;
    return muted.get(userId)?.has(mutedKey(channel, topic)) ?? false;
}
