/**
 * Connexion par numéro de téléphone (décisions 2026-12-03, « Application »).
 *
 * Réservée aux PARENTS et aux ÉLÈVES, sur un numéro VÉRIFIÉ (code reçu depuis
 * le profil connecté). Un compte du personnel garde mot de passe + 2FA et ne se
 * connecte jamais par code seul. Code de 6 chiffres, 10 minutes, 5 essais,
 * usage unique.
 *
 * Sécurité :
 *  - le code n'existe en base que sous deux formes : empreinte HMAC-SHA256
 *    (comparaison) et texte scellé AES-256-GCM (renvoi à l'identique, envoi par la
 *    file de tâches qui ne porte que l'identifiant de la ligne) ; jamais en clair ;
 *  - pendant sa validité, une nouvelle demande RENVOIE le même code : un tiers
 *    qui connaît un numéro ne peut pas invalider le code de son propriétaire ;
 *  - les essais sont comptés par UNE instruction atomique AVANT la comparaison ;
 *    en plus, 10 échecs par heure et 20 par jour PAR NUMÉRO (toutes IP, tous codes)
 *    bloquent la connexion par téléphone de ce numéro, avec le même message pour un
 *    numéro inconnu. Le compte lui-même n'est PAS verrouillé par cela : le mot de
 *    passe reste utilisable, un tiers ne peut pas verrouiller un compte avec un numéro ;
 *  - « Envoyer le code » répond pareil que le numéro existe ou non : sans compte
 *    éligible, une ligne LEURRE (sans userId) se comporte comme une vraie ;
 *  - plafonds de demandes par numéro, par adresse, par couple (adresse, numéro) ;
 *    8 envois par numéro et par 24 h ; plafond quotidien par école, compté de façon
 *    atomique (compteur partagé), avec alerte à la direction à 80 % ;
 *  - les compteurs de ce chemin n'ont PAS de repli mémoire : base des compteurs
 *    indisponible → la demande est refusée (chaque code coûte un message) ;
 *  - le travail propre aux vrais comptes (plafond d'école, audit, mise en file)
 *    part après la réponse : le temps de réponse ne distingue pas un leurre.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";

import prisma from "@/lib/prisma";
import { assignedRoles } from "@/lib/rbac/permissions";
import { resolveSecret } from "@/lib/security/derived-secrets";
import {
  RateLimitStoreUnavailableError,
  checkRateLimitKey,
  checkRateLimitKeyStrict,
  createRateLimitKey,
  releaseRateLimit,
  type RateLimitConfig,
} from "@/lib/rate-limit";
import { enqueueJobs } from "@/lib/jobs/queue";
import { toInternationalDigits } from "@/lib/notifications/phone";
import { createNotifications } from "@/lib/services/notification.service";
import { getSchoolParameters } from "@/lib/schools/school-parameters-store";
import { isBlockedBySchoolSuspension } from "@/lib/auth/school-suspension";
import { runAfterResponseOrNow } from "@/lib/system/run-in-background";
import { runAsSystem } from "@/lib/db/db-context";
import { logger } from "@/lib/utils/logger";

export const CODE_LENGTH = 6;
export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;

/** Seuls ces rôles peuvent se connecter par code (aucun rôle du personnel, même cumulé). */
const PHONE_LOGIN_ROLES: ReadonlySet<string> = new Set(["PARENT", "STUDENT"]);

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** Demandes par numéro (renvois compris). Large : un tiers peut en consommer, sans pouvoir invalider le code. */
export const PHONE_CODE_PER_PHONE_LIMIT: RateLimitConfig = { maxAttempts: 6, windowMs: 15 * 60 * 1000 };
/** Demandes par couple (adresse, numéro) : un même appareil ne boucle pas sur un numéro. */
export const PHONE_CODE_PER_PAIR_LIMIT: RateLimitConfig = { maxAttempts: 3, windowMs: 15 * 60 * 1000 };
/** Demandes par adresse : large, une école ou un opérateur partage une seule adresse. */
export const PHONE_CODE_PER_IP_LIMIT: RateLimitConfig = { maxAttempts: 30, windowMs: 15 * 60 * 1000 };
/** Envois par numéro sur 24 h, distinct du plafond par école (coût d'un message sur un seul numéro). */
export const PHONE_CODE_DAILY_PER_PHONE: RateLimitConfig = { maxAttempts: 8, windowMs: DAY_MS };
/** Échecs de vérification par numéro, toutes adresses et tous codes confondus. */
export const PHONE_FAILURES_PER_HOUR: RateLimitConfig = { maxAttempts: 10, windowMs: HOUR_MS };
export const PHONE_FAILURES_PER_DAY: RateLimitConfig = { maxAttempts: 20, windowMs: DAY_MS };
/** Demandes de vérification de numéro par compte. */
export const PHONE_VERIFY_PER_USER_LIMIT: RateLimitConfig = { maxAttempts: 5, windowMs: HOUR_MS };
/** Part du plafond quotidien d'école à partir de laquelle la direction est prévenue. */
export const DAILY_CAP_ALERT_SHARE = 0.8;

type Purpose = "LOGIN" | "VERIFY";

export type CodeRequestOutcome =
  | { status: "accepted" }
  | { status: "invalid_phone" }
  | { status: "rate_limited"; reset: Date }
  | { status: "unavailable" };

export type VerificationRequestOutcome =
  | CodeRequestOutcome
  | { status: "not_eligible" }
  | { status: "already_verified" }
  | { status: "taken" };

export type CodeCheckOutcome =
  | { status: "ok"; userId: string }
  | { status: "invalid"; userId: string | null }
  | { status: "expired" }
  | { status: "too_many"; userId: string | null }
  | { status: "blocked" };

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

function sealKey(): Buffer {
  return createHash("sha256").update(`seal:${hmacKey()}`).digest();
}

/** Chiffre le code (AES-256-GCM) : « iv:étiquette:texte » en hexadécimal. */
export function sealCode(code: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), iv);
  const encrypted = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("hex")).join(":");
}

export function unsealCode(sealed: string): string {
  const [iv, tag, encrypted] = sealed.split(":").map((part) => Buffer.from(part, "hex"));
  const decipher = createDecipheriv("aes-256-gcm", sealKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

/** Message envoyé : le code, sa durée, et la consigne de ne pas le partager. */
export function loginCodeMessage(code: string, verification = false): string {
  const object = verification ? "de vérification de votre numéro" : "de connexion";
  return `EduPilot : votre code ${object} est ${code}. Il est valable 10 minutes. Ne le communiquez à personne.`;
}

type Account = { id: string; schoolId: string | null };

/** Compte famille actif, école non suspendue, qui possède ce numéro VÉRIFIÉ. */
async function findLoginAccount(phoneDigits: string): Promise<Account | null> {
  const user = await prisma.user.findFirst({
    where: { phoneVerifiedDigits: phoneDigits, isActive: true },
    select: { id: true, role: true, roles: true, schoolId: true, school: { select: { isActive: true } } },
  });
  if (!user || !isPhoneLoginEligible(user) || isBlockedBySchoolSuspension(user)) return null;
  return { id: user.id, schoolId: user.schoolId };
}

async function notifyCapAlert(schoolId: string, used: number, cap: number) {
  const direction = await prisma.user.findMany({
    where: { schoolId, isActive: true, role: { in: ["DIRECTOR", "SCHOOL_ADMIN"] } },
    select: { id: true },
  });
  await createNotifications(
    direction.map((user) => ({
      userId: user.id,
      type: "WARNING" as const,
      title: "Codes de connexion par téléphone : 80 % du plafond du jour",
      message: `${used} codes sur ${cap} ont été envoyés ces dernières 24 heures. Au plafond, plus aucun code ne part jusqu'au lendemain : le plafond se règle dans les paramètres de l'établissement.`,
      link: "/dashboard/settings/parameters",
    })),
  );
}

/**
 * Travail réservé aux vrais comptes, exécuté APRÈS la réponse : plafond d'école
 * (compteur atomique), audit, alerte de la direction, mise en file de l'envoi.
 */
async function deliverUnscoped(input: { account: Account; loginCodeId: string; purpose: Purpose; ip: string }) {
  const { account, loginCodeId, purpose, ip } = input;
  try {
    const cap = (await getSchoolParameters(account.schoolId)).services.phoneLoginDailyCodes;
    const key = createRateLimitKey("phone-code:school", account.schoolId ?? "none");
    const school = await checkRateLimitKeyStrict(key, { maxAttempts: cap, windowMs: DAY_MS });
    if (!school.success) {
      await prisma.auditLog.create({
        data: {
          userId: account.id,
          schoolId: account.schoolId,
          action: "PHONE_CODE_DAILY_CAP_REACHED",
          entity: "user",
          entityId: account.id,
          ipAddress: ip,
          newValues: { cap, purpose },
        },
      });
      logger.warn("[connexion par téléphone] plafond quotidien d'école atteint", { module: "phone-login", schoolId: account.schoolId, cap });
      return;
    }
    const used = cap - school.remaining;
    if (account.schoolId && used === Math.ceil(cap * DAILY_CAP_ALERT_SHARE)) {
      await notifyCapAlert(account.schoolId, used, cap);
    }
    await prisma.auditLog.create({
      data: {
        userId: account.id,
        schoolId: account.schoolId,
        action: purpose === "LOGIN" ? "PHONE_CODE_REQUESTED" : "PHONE_VERIFICATION_REQUESTED",
        entity: "user",
        entityId: account.id,
        ipAddress: ip,
      },
    });
    await enqueueJobs([{ type: "login-code.send", schoolId: account.schoolId, payload: { loginCodeId } }]);
  } catch (error) {
    // La réponse est déjà partie et reste identique : l'échec se lit dans les journaux
    logger.error("[connexion par téléphone] envoi du code impossible", error, { module: "phone-login" });
  }
}

/**
 * Émet (ou renvoie) un code pour un numéro. `account` null : leurre. Les plafonds
 * par numéro sont comptés ici, de façon atomique et sans repli mémoire.
 */
async function issueCode(input: { purpose: Purpose; phoneDigits: string; account: Account | null; ip: string }) {
  const { purpose, phoneDigits, account, ip } = input;
  const daily = await checkRateLimitKeyStrict(createRateLimitKey("phone-code:daily", phoneDigits), PHONE_CODE_DAILY_PER_PHONE);
  if (!daily.success) return;

  const now = new Date();
  // Rangement : les lignes expirées depuis plus d'une heure ne servent plus à rien
  await prisma.loginCode.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - HOUR_MS) } } }).catch(() => undefined);

  const live = await prisma.loginCode.findFirst({
    where: { phoneDigits, purpose, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: MAX_CODE_ATTEMPTS } },
    orderBy: { createdAt: "desc" },
    select: { id: true, userId: true },
  });

  let loginCodeId: string | null = null;
  if (live) {
    // Code encore valable : le MÊME est renvoyé, rien n'est recréé (un tiers ne peut pas l'invalider)
    if (account && live.userId === account.id) {
      await prisma.loginCode.update({ where: { id: live.id }, data: { sends: { increment: 1 } } });
      loginCodeId = live.id;
    }
  } else {
    const code = generateLoginCode();
    const [, created] = await prisma.$transaction([
      prisma.loginCode.updateMany({ where: { phoneDigits, purpose, consumedAt: null }, data: { consumedAt: now, codeSealed: null } }),
      prisma.loginCode.create({
        data: {
          phoneDigits,
          purpose,
          userId: account?.id ?? null,
          schoolId: account?.schoolId ?? null,
          codeHash: hashLoginCode(code, phoneDigits),
          codeSealed: account ? sealCode(code) : null,
          expiresAt: new Date(now.getTime() + CODE_TTL_MS),
        },
        select: { id: true },
      }),
    ]);
    loginCodeId = account ? created.id : null;
  }

  if (account && loginCodeId) {
    const id = loginCodeId;
    await runAfterResponseOrNow(() =>
      // Connexion : aucune session, donc aucun contexte d'école. La file de tâches est isolée par école (RLS).
      runAsSystem("phone-login:deliver", () => deliverUnscoped({ account, loginCodeId: id, purpose, ip })),
    );
  }
}

/** Plafonds de demandes (par adresse, numéro, couple). Lève `RateLimitStoreUnavailableError` si la base des compteurs manque. */
async function consumeRequestLimits(ip: string, phoneDigits: string): Promise<{ ok: true } | { ok: false; reset: Date }> {
  const checks: Array<[string, RateLimitConfig]> = [
    [createRateLimitKey("phone-code:ip", ip), PHONE_CODE_PER_IP_LIMIT],
    [createRateLimitKey("phone-code:phone", phoneDigits), PHONE_CODE_PER_PHONE_LIMIT],
    [createRateLimitKey("phone-code:pair", `${ip}:${phoneDigits}`), PHONE_CODE_PER_PAIR_LIMIT],
  ];
  for (const [key, config] of checks) {
    const result = await checkRateLimitKeyStrict(key, config);
    if (!result.success) return { ok: false, reset: result.reset };
  }
  return { ok: true };
}

/**
 * Demande d'un code de connexion. Le résultat ne dépend JAMAIS de l'existence du
 * compte : `accepted` dans tous les cas, sauf numéro mal formé, limite de débit
 * (comptée avant toute recherche) ou compteurs indisponibles.
 */
export async function requestLoginCode(input: { phone: string; ip: string }): Promise<CodeRequestOutcome> {
  const phoneDigits = toInternationalDigits(input.phone);
  if (!phoneDigits) return { status: "invalid_phone" };

  try {
    const limits = await consumeRequestLimits(input.ip, phoneDigits);
    if (!limits.ok) return { status: "rate_limited", reset: limits.reset };
    const account = await findLoginAccount(phoneDigits);
    await issueCode({ purpose: "LOGIN", phoneDigits, account, ip: input.ip });
  } catch (error) {
    if (error instanceof RateLimitStoreUnavailableError) return { status: "unavailable" };
    throw error;
  }
  return { status: "accepted" };
}

/** Demande, depuis le profil connecté, d'un code qui prouve que le numéro est bien celui de l'utilisateur. */
export async function requestPhoneVerification(input: { userId: string; ip: string }): Promise<VerificationRequestOutcome> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, role: true, roles: true, isActive: true, phone: true, schoolId: true, phoneVerifiedDigits: true },
  });
  if (!user || !user.isActive || !isPhoneLoginEligible(user)) return { status: "not_eligible" };
  const phoneDigits = toInternationalDigits(user.phone);
  if (!phoneDigits) return { status: "invalid_phone" };
  if (user.phoneVerifiedDigits === phoneDigits) return { status: "already_verified" };
  const owner = await prisma.user.findFirst({ where: { phoneVerifiedDigits: phoneDigits, id: { not: user.id } }, select: { id: true } });
  if (owner) return { status: "taken" };

  try {
    const own = await checkRateLimitKeyStrict(createRateLimitKey("phone-verify:user", user.id), PHONE_VERIFY_PER_USER_LIMIT);
    if (!own.success) return { status: "rate_limited", reset: own.reset };
    const limits = await consumeRequestLimits(input.ip, phoneDigits);
    if (!limits.ok) return { status: "rate_limited", reset: limits.reset };
    await issueCode({ purpose: "VERIFY", phoneDigits, account: { id: user.id, schoolId: user.schoolId }, ip: input.ip });
  } catch (error) {
    if (error instanceof RateLimitStoreUnavailableError) return { status: "unavailable" };
    throw error;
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
 * qu'une fois. Les échecs sont aussi comptés par numéro (10/h, 20/jour) : au-delà,
 * la connexion par téléphone de ce numéro est bloquée (`blocked`).
 */
export async function checkLoginCode(
  phone: string,
  code: string,
  options: { purpose?: Purpose; expectedUserId?: string } = {},
): Promise<CodeCheckOutcome> {
  const purpose = options.purpose ?? "LOGIN";
  const phoneDigits = toInternationalDigits(phone);
  if (!phoneDigits || !new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) return { status: "expired" };

  // Tentative comptée AVANT la vérification, rendue si elle réussit : seuls les échecs comptent
  const hourKey = createRateLimitKey("phone-failures:hour", phoneDigits);
  const dayKey = createRateLimitKey("phone-failures:day", phoneDigits);
  const hour = await checkRateLimitKey(hourKey, PHONE_FAILURES_PER_HOUR);
  if (!hour.success) return { status: "blocked" };
  const day = await checkRateLimitKey(dayKey, PHONE_FAILURES_PER_DAY);
  if (!day.success) {
    await releaseRateLimit(hourKey);
    return { status: "blocked" };
  }
  const release = async () => {
    await releaseRateLimit(hourKey);
    await releaseRateLimit(dayKey);
  };

  const now = new Date();
  // Colonnes « timestamp » sans fuseau, écrites en UTC par Prisma : comparer en UTC, quel que
  // soit le fuseau de la session PostgreSQL.
  const nowUtc = Prisma.sql`(${now.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
  const claimed = await prisma.$queryRaw<ClaimedCode[]>(Prisma.sql`
    UPDATE "login_codes" SET "attempts" = "attempts" + 1,
      "codeSealed" = CASE WHEN "attempts" + 1 >= ${MAX_CODE_ATTEMPTS} THEN NULL ELSE "codeSealed" END
    WHERE "id" = (
      SELECT "id" FROM "login_codes"
      WHERE "phoneDigits" = ${phoneDigits} AND "purpose" = ${purpose} AND "consumedAt" IS NULL
        AND "expiresAt" > ${nowUtc} AND "attempts" < ${MAX_CODE_ATTEMPTS}
      ORDER BY "createdAt" DESC LIMIT 1
    )
    AND "consumedAt" IS NULL AND "expiresAt" > ${nowUtc} AND "attempts" < ${MAX_CODE_ATTEMPTS}
    RETURNING "id", "userId", "codeHash", "attempts"`);

  if (claimed.length === 0) {
    const exhausted = await prisma.loginCode.findFirst({
      where: { phoneDigits, purpose, consumedAt: null, expiresAt: { gt: now }, attempts: { gte: MAX_CODE_ATTEMPTS } },
      orderBy: { createdAt: "desc" },
      select: { userId: true },
    });
    return exhausted ? { status: "too_many", userId: exhausted.userId } : { status: "expired" };
  }

  const row = claimed[0];
  const wrongOwner = options.expectedUserId !== undefined && row.userId !== options.expectedUserId;
  if (!hashesMatch(hashLoginCode(code, phoneDigits), row.codeHash) || !row.userId || wrongOwner) {
    return row.attempts >= MAX_CODE_ATTEMPTS
      ? { status: "too_many", userId: row.userId }
      : { status: "invalid", userId: row.userId };
  }

  // Usage unique : un seul des appels simultanés avec le bon code l'emporte
  const used = await prisma.loginCode.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: now, codeSealed: null } });
  if (used.count !== 1) return { status: "invalid", userId: row.userId };
  await release();
  return { status: "ok", userId: row.userId };
}

export type VerificationOutcome =
  | { status: "verified" }
  | { status: "taken" }
  | Exclude<CodeCheckOutcome, { status: "ok" }>;

/** Confirme le numéro de l'utilisateur connecté avec le code reçu dessus. */
export async function confirmPhoneVerification(input: { userId: string; code: string }): Promise<VerificationOutcome> {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { phone: true, role: true, roles: true } });
  const phoneDigits = toInternationalDigits(user?.phone);
  if (!user || !phoneDigits || !isPhoneLoginEligible(user)) return { status: "expired" };

  const outcome = await checkLoginCode(phoneDigits, input.code, { purpose: "VERIFY", expectedUserId: input.userId });
  if (outcome.status !== "ok") return outcome;

  try {
    // Le numéro n'a pas changé entre-temps (sinon la vérification ne vaut plus)
    const updated = await prisma.user.updateMany({
      where: { id: input.userId, phone: user.phone },
      data: { phoneVerifiedAt: new Date(), phoneVerifiedDigits: phoneDigits },
    });
    if (updated.count !== 1) return { status: "expired" };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { status: "taken" };
    throw error;
  }
  await prisma.auditLog.create({
    data: { userId: input.userId, action: "PHONE_VERIFIED", entity: "user", entityId: input.userId },
  });
  return { status: "verified" };
}
