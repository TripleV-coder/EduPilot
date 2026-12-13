import type { SMSType } from "@/lib/notifications/sms-service";
import type { PushItem } from "@/lib/push/message";

/** Charge utile de chaque type de tâche. Ajouter un type ici puis son traitement dans `handlers.ts`. */
export interface JobPayloads {
    "email.send": { to: string; subject: string; html: string; text?: string };
    "sms.send": { phoneNumber: string; message: string; smsType: SMSType; schoolId: string };
    /**
     * Message WhatsApp : `logId` = ligne CommunicationLog mise à jour à l'envoi ;
     * `kind` choisit le modèle Meta (défaut : modèle par défaut).
     */
    "whatsapp.send": { to: string; text: string; schoolId: string; logId: string; kind?: SMSType };
    "voice.send": { to: string; lang: string; text: string; audioUrl: string | null; campaignId: string; schoolId: string };
    /** Notifications push web vers les appareils abonnés (lib/push). */
    "push.send": { items: PushItem[] };
    /**
     * Émission d'une facture normalisée e-MECeF (DGI) pour un paiement validé.
     * Posée par la base à la validation du paiement ; ne bloque jamais l'encaissement.
     */
    /**
     * Envoi d'un code de connexion par téléphone. Ne porte QUE la référence de la ligne
     * `login_codes` : le code (scellé en base) est lu au moment de l'envoi, jamais copié
     * dans la file ni dans son historique.
     */
    "login-code.send": { loginCodeId: string };
    "emecef.issue": { invoiceId: string; schoolId: string };
}

export type JobType = keyof JobPayloads;

export type NewJob = {
    [T in JobType]: {
        type: T;
        payload: JobPayloads[T];
        /** Établissement concerné : la tâche s'exécute dans son seul contexte RLS. */
        schoolId?: string | null;
        runAt?: Date;
        maxAttempts?: number;
    };
}[JobType];

export type JobHandlers = {
    [T in JobType]: (payload: JobPayloads[T]) => Promise<void>;
};
