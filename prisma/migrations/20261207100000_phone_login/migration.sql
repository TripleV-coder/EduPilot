-- Connexion par numéro de téléphone (code SMS / WhatsApp), parents et élèves seulement.
-- Seule l'empreinte HMAC du code est conservée ; une ligne sans userId est un leurre
-- (numéro inconnu, personnel, partagé, plafond atteint) pour ne pas révéler les comptes.
-- Pas de RLS sur cette table, volontairement : elle est lue AVANT toute authentification
-- (aucune session, donc aucun contexte d'école) et ne porte aucune donnée d'école :
-- un numéro, une empreinte, des compteurs. `schoolId` ne sert qu'au plafond quotidien d'envois.
CREATE TABLE "login_codes" (
    "id" TEXT NOT NULL,
    "phoneDigits" TEXT NOT NULL,
    "userId" TEXT,
    "schoolId" TEXT,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "login_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "login_codes_phoneDigits_createdAt_idx" ON "login_codes"("phoneDigits", "createdAt");
CREATE INDEX "login_codes_schoolId_createdAt_idx" ON "login_codes"("schoolId", "createdAt");
CREATE INDEX "login_codes_expiresAt_idx" ON "login_codes"("expiresAt");
ALTER TABLE "login_codes" ADD CONSTRAINT "login_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Recherche d'un compte par numéro, quelle que soit la façon dont il a été saisi
-- (espaces, « + », « 00 »). Index d'expression, hors schéma Prisma.
CREATE INDEX "users_phone_digits_idx" ON "users" ((regexp_replace("phone", '[^0-9]', '', 'g')));
