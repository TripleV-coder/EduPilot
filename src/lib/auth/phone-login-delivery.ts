/**
 * Envoi d'un code de connexion (tâche `login-code.send`).
 *
 * La tâche ne porte que l'identifiant de la ligne `login_codes` : le code est
 * déchiffré ICI, au moment de l'envoi, puis remis au fournisseur. Il ne figure
 * donc ni dans la file de tâches, ni dans son historique, ni dans le journal des
 * communications (qui n'en garde pas le texte).
 *
 * WhatsApp d'abord, SMS en secours (même règle que les messages aux familles).
 * Le secours est décidé ici, avec le texte en main : aucun SMS « rejoué » depuis
 * un journal.
 */
import prisma from "@/lib/prisma";
import { PermanentJobError } from "@/lib/jobs/queue";
import { isSmsProviderConfigured, queueSMS } from "@/lib/notifications/sms-service";
import { sendWhatsAppText, whatsAppConfig } from "@/lib/notifications/whatsapp-service";
import { logger } from "@/lib/utils/logger";
import { loginCodeMessage, unsealCode } from "@/lib/auth/phone-login";

const REDACTED = "[code de connexion non conservé]";

export async function deliverLoginCode(loginCodeId: string): Promise<void> {
  const row = await prisma.loginCode.findUnique({ where: { id: loginCodeId } });
  // Consommé, expiré, épuisé ou effacé : rien à envoyer, et ce n'est pas une erreur
  if (!row || !row.userId || row.consumedAt || row.expiresAt <= new Date() || !row.codeSealed) return;

  const code = unsealCode(row.codeSealed);
  const text = loginCodeMessage(code, row.purpose === "VERIFY");
  const schoolId = row.schoolId;
  const whatsappReady = Boolean(schoolId) && whatsAppConfig("CUSTOM").configured;
  const smsReady = isSmsProviderConfigured();

  if (!whatsappReady && !smsReady) {
    // Développement local sans passerelle : aucun envoi réel, le code reste lisible en console
    if (process.env.NODE_ENV === "development") {
      logger.info(`[connexion par téléphone] (développement, aucun envoi) code pour ${row.phoneDigits} : ${code}`, { module: "phone-login" });
      return;
    }
    throw new PermanentJobError("Aucun canal d'envoi configuré (console root › Intégrations).");
  }

  let lastError = "Envoi impossible";
  if (whatsappReady && schoolId) {
    const log = await prisma.communicationLog.create({
      data: {
        schoolId,
        userId: row.userId,
        recipient: row.phoneDigits,
        channel: "WHATSAPP",
        type: "AUTHENTICATION",
        status: "QUEUED",
        metadata: { kind: "CUSTOM", sensitive: true, text: REDACTED },
      },
      select: { id: true },
    });
    const result = await sendWhatsAppText(row.phoneDigits, text, "CUSTOM");
    if (result.success) {
      await prisma.communicationLog.update({ where: { id: log.id }, data: { status: "SENT", externalId: result.messageId ?? null } });
      return;
    }
    lastError = result.error ?? lastError;
    await prisma.communicationLog.update({ where: { id: log.id }, data: { status: "FAILED", error: lastError.slice(0, 500) } });
  }

  if (smsReady) {
    const result = await queueSMS({ phoneNumber: row.phoneDigits, message: text, type: "CUSTOM", schoolId: schoolId ?? "super_admin" });
    if (result.success) {
      if (schoolId) {
        await prisma.communicationLog.create({
          data: {
            schoolId,
            userId: row.userId,
            recipient: row.phoneDigits,
            channel: "SMS",
            type: "AUTHENTICATION",
            status: "SENT",
            metadata: { kind: "CUSTOM", sensitive: true, text: REDACTED },
          },
        });
      }
      return;
    }
    lastError = result.error ?? lastError;
    if (result.permanent) throw new PermanentJobError(lastError);
  }
  throw new Error(lastError);
}
