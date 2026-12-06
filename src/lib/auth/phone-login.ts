/**
 * Connexion par numéro de téléphone (décisions 2026-12-03, « Application »).
 *
 * Réservée aux PARENTS et aux ÉLÈVES : un compte du personnel garde mot de
 * passe + 2FA et ne se connecte jamais par code seul, même s'il a un
 * téléphone. Code de 6 chiffres, valable 10 minutes, 5 essais, usage unique.
 *
 * Sécurité :
 *  - seule l'empreinte HMAC-SHA256 du code est conservée (clé dérivée du
 *    secret maître, étiquette « phone-login »), comparée à temps constant ;
 *  - les essais sont comptés par UNE instruction atomique AVANT la
 *    comparaison : des essais parallèles ne dépassent pas 5 ;
 *  - « Envoyer le code » répond pareil que le numéro existe ou non. Les cas
 *    sans envoi (numéro inconnu, personnel, numéro partagé, plafond quotidien
 *    atteint) créent une ligne LEURRE (sans userId) qui se comporte comme une
 *    vraie : mêmes essais, même expiration, même « trop d'essais » ;
 *  - limitation de débit par numéro ET par adresse (compteurs PostgreSQL) ;
 *  - plafond quotidien d'envois par école (réglable : phoneLoginDailyCodes).
 */
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";

import prisma from "@/lib/prisma";
import { assignedRoles } from "@/lib/rbac/permissions";
import { resolveSecret } from "@/lib/security/derived-secrets";
import { checkRateLimitKey, createRateLimitKey, type RateLimitConfig } from "@/lib/rate-limit";
import { familyChannels, queueFamilyMessages } from "@/lib/notifications/family-channel";
import { toInternationalDigits } from "@/lib/notifications/phone";
import { getSchoolParameters } from "@/lib/schools/school-parameters-store";
import { isBlockedBySchoolSuspension } from "@/lib/auth/school-suspension";
import { logger } from "@/lib/utils/logger";

export const CODE_LENGTH = 6;
export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;

/** Seuls ces rôles peuvent se connecter par code (aucun rôle du personnel, même cumulé). */
const PHONE_LOGIN_ROLES: ReadonlySet<string> = new Set(["PARENT", "STUDENT"]);

/** Demandes de code par numéro : 3 par quart d'heure (renvoi compris). */
export const PHONE_CODE_PER_PHONE_LIMIT: RateLimitConfig = { maxAttempts: 3, windowMs: 15 * 60 * 1000 };
/** Demandes par adresse : large, une école ou un opérateur partage une seule adresse. */
export const PHONE_CODE_PER_IP_LIMIT: RateLimitConfig = { maxAttempts: 30, windowMs: 15 * 60 * 1000 };

export type CodeRequestOutcome =
  | { status: "accepted" }
  | { status: "invalid_phone" }
  | { status: "rate_limited"; reset: Date };

export type CodeCheckOutcome =
  | { status: "ok"; userId: string }
  | { status: "invalid"; userId: string | null }
  | { status: "expired" }
  | { status: "too_many"; userId: string | null };

/** Vrai si TOUS les rôles du compte sont des rôles famille (parent, élève). */
export function isPhoneLoginEligible(user: { role?: string | null; roles?: string[] | null }): boolean {
  const roles = assignedRoles(user);
  return roles.length > 0 && roles.every((role) => PHONE_LOGIN_ROLES.has(role));
}

export function generateLoginCode(): string {
  return randomInt(0, 10 ** CODE_LENGTH).toString().padStart(CODE_LENGTH, "0");
}

function hmacKey(): string {
  const key = resolveSecret("phone-login");
  if (!key) {
    throw new Error("Clé des codes de connexion indisponible : définir NEXTAUTH_SECRET (32 caractères au moins) ou PHONE_LOGIN_KEY");
  }
  return key;
}

/** Empreinte du code, liée au numéro : un même code sur deux numéros donne deux empreintes. */
export function hashLoginCode(code: string, phoneDigits: string): string {
  return createHmac("sha256", hmacKey()).update(`${phoneDigits}:${code}`).digest("hex");
}

/** Comparaison à temps constant de deux empreintes hexadécimales. */
export function hashesMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

/**
 * Écritures sous lesquelles un même numéro peut être enregistré en base (le
 * champ est libre : « 97 00 00 00 », « +229 01 97… », « 00229… »). Le
 * rapprochement se fait sur les seuls chiffres.
 */
export function phoneVariants(intlDigits: string): string[] {
  const variants = new Set<string>([intlDigits, `00${intlDigits}`]);
  if (intlDigits.startsWith("22901") && intlDigits.length === 13) {
    const local = intlDigits.slice(5);
    variants.add(`01${local}`); // 0197000000
    variants.add(local); // 97000000
    variants.add(`229${local}`); // ancien format à 8 chiffres
    variants.add(`00229${local}`);
  }
  return [...variants];
}

/** Message envoyé : le code, sa durée, et la consigne de ne pas le partager. */
export function loginCodeMessage(code: string): string {
  return `EduPilot : votre code de connexion est ${code}. Il est valable 10 minutes. Ne le communiquez à personne.`;
}

async function findEligibleAccounts(intlDigits: string) {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT "id" FROM "users"
      WHERE regexp_replace("phone", '[^0-9]', '', 'g') IN (${Prisma.join(phoneVariants(intlDigits))})`,
  );
  if (rows.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((row) => row.id) } },
    select: {
      id: true,
      role: true,
      roles: true,
      isActive: true,
      schoolId: true,
      phone: true,
      school: { select: { isActive: true } },
    },
  });
  return users.filter((user) => user.isActive && isPhoneLoginEligible(user) && !isBlockedBySchoolSuspension(user));
}

async function writeCode(input: {
  phoneDigits: string;
  userId: string | null;
  schoolId: string | null;
  code: string;
  now: Date;
}) {
  const { phoneDigits, userId, schoolId, code, now } = input;
  await prisma.$transaction([
    // Un seul code vivant par numéro : le précédent ne vaut plus rien
    prisma.loginCode.updateMany({ where: { phoneDigits, consumedAt: null }, data: { consumedAt: now } }),
    prisma.loginCode.create({
      data: {
        phoneDigits,
        userId,
        schoolId,
        codeHash: hashLoginCode(code, phoneDigits),
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      },
    }),
  ]);
}

/**
 * Demande d'un code. Le résultat ne dépend JAMAIS de l'existence du compte :
 * `accepted` dans tous les cas, sauf numéro mal formé ou limite de débit (qui
 * se comptent avant toute recherche).
 */
export async function requestLoginCode(input: { phone: string; ip: string }): Promise<CodeRequestOutcome> {
  const phoneDigits = toInternationalDigits(input.phone);
  if (!phoneDigits) return { status: "invalid_phone" };

  const perIp = await checkRateLimitKey(createRateLimitKey("phone-code:ip", input.ip), PHONE_CODE_PER_IP_LIMIT);
  if (!perIp.success) return { status: "rate_limited", reset: perIp.reset };
  const perPhone = await checkRateLimitKey(createRateLimitKey("phone-code:phone", phoneDigits), PHONE_CODE_PER_PHONE_LIMIT);
  if (!perPhone.success) return { status: "rate_limited", reset: perPhone.reset };

  const now = new Date();
  const code = generateLoginCode();
  // Rangement du journal : les codes expirés depuis plus d'un jour ne servent plus
  await prisma.loginCode
    .deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) } } })
    .catch(() => undefined);

  const accounts = await findEligibleAccounts(phoneDigits);
  // Zéro compte : inconnu ou personnel. Plusieurs : numéro partagé, on ne devine pas.
  const account = accounts.length === 1 ? accounts[0] : null;
  if (accounts.length > 1) {
    logger.warn("[connexion par téléphone] numéro partagé par plusieurs comptes famille : aucun code envoyé", {
      module: "phone-login",
      accounts: accounts.length,
    });
  }

  if (!account) {
    await writeCode({ phoneDigits, userId: null, schoolId: null, code, now });
    return { status: "accepted" };
  }

  // Plafond quotidien (24 h glissantes) par école : chaque code est un message payant
  const params = await getSchoolParameters(account.schoolId);
  const cap = params.services.phoneLoginDailyCodes;
  const sentToday = await prisma.loginCode.count({
    where: {
      schoolId: account.schoolId,
      userId: { not: null },
      createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
    },
  });
  if (sentToday >= cap) {
    await writeCode({ phoneDigits, userId: null, schoolId: null, code, now });
    await prisma.auditLog.create({
      data: {
        userId: account.id,
        schoolId: account.schoolId,
        action: "PHONE_CODE_DAILY_CAP_REACHED",
        entity: "user",
        entityId: account.id,
        ipAddress: input.ip,
        newValues: { cap },
      },
    });
    logger.warn("[connexion par téléphone] plafond quotidien atteint", { module: "phone-login", schoolId: account.schoolId, cap });
    return { status: "accepted" };
  }

  await writeCode({ phoneDigits, userId: account.id, schoolId: account.schoolId, code, now });
  await prisma.auditLog.create({
    data: {
      userId: account.id,
      schoolId: account.schoolId,
      action: "PHONE_CODE_REQUESTED",
      entity: "user",
      entityId: account.id,
      ipAddress: input.ip,
    },
  });

  try {
    await queueFamilyMessages(
      [
        {
          phone: phoneDigits,
          message: loginCodeMessage(code),
          kind: "CUSTOM",
          schoolId: account.schoolId ?? "super_admin",
          userId: account.id,
          smsFallback: true,
          sensitive: true,
        },
      ],
      "AUTHENTICATION",
    );
    // Développement local sans passerelle : aucun envoi réel, le code reste lisible en console
    if (process.env.NODE_ENV === "development" && !familyChannels().any) {
      logger.info(`[connexion par téléphone] (développement, aucun envoi) code pour ${phoneDigits} : ${code}`, { module: "phone-login" });
    }
  } catch (error) {
    // La réponse reste identique : l'échec d'envoi se lit dans les journaux, pas à l'écran
    logger.error("[connexion par téléphone] envoi du code impossible", error, { module: "phone-login" });
  }
  return { status: "accepted" };
}

interface ClaimedCode {
  id: string;
  userId: string | null;
  codeHash: string;
  attempts: number;
}

/**
 * Vérifie un code et le consomme s'il est bon. Chaque appel compte un essai
 * (instruction atomique, plafonnée à 5) ; un code juste n'est utilisable
 * qu'une fois.
 */
export async function checkLoginCode(phone: string, code: string): Promise<CodeCheckOutcome> {
  const phoneDigits = toInternationalDigits(phone);
  if (!phoneDigits || !new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) return { status: "expired" };

  const now = new Date();
  // Colonnes « timestamp » sans fuseau, écrites en UTC par Prisma : comparer en UTC, quel que
  // soit le fuseau de la session PostgreSQL.
  const nowUtc = Prisma.sql`(${now.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
  const claimed =await prisma.$queryRaw<ClaimedCode[]>(Prisma.sql`
    UPDATE "login_codes" SET "attempts" = "attempts" + 1
    WHERE "id" = (
      SELECT "id" FROM "login_codes"
      WHERE "phoneDigits" = ${phoneDigits} AND "consumedAt" IS NULL AND "expiresAt" > ${nowUtc} AND "attempts" < ${MAX_CODE_ATTEMPTS}
      ORDER BY "createdAt" DESC LIMIT 1
    )
    AND "consumedAt" IS NULL AND "expiresAt" > ${nowUtc} AND "attempts" < ${MAX_CODE_ATTEMPTS}
    RETURNING "id", "userId", "codeHash", "attempts"`);

  if (claimed.length === 0) {
    const exhausted = await prisma.loginCode.findFirst({
      where: { phoneDigits, consumedAt: null, expiresAt: { gt: now }, attempts: { gte: MAX_CODE_ATTEMPTS } },
      orderBy: { createdAt: "desc" },
      select: { userId: true },
    });
    return exhausted ? { status: "too_many", userId: exhausted.userId } : { status: "expired" };
  }

  const row = claimed[0];
  if (!hashesMatch(hashLoginCode(code, phoneDigits), row.codeHash) || !row.userId) {
    return row.attempts >= MAX_CODE_ATTEMPTS
      ? { status: "too_many", userId: row.userId }
      : { status: "invalid", userId: row.userId };
  }

  // Usage unique : un seul des appels simultanés avec le bon code l'emporte
  const used = await prisma.loginCode.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: now } });
  return used.count === 1 ? { status: "ok", userId: row.userId } : { status: "invalid", userId: row.userId };
}
