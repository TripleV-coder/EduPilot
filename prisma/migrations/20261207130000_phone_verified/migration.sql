-- Connexion par téléphone : numéro vérifié obligatoire, code scellé, plafonds.

-- Numéro prouvé par un code reçu dessus. `phoneVerifiedDigits` : écriture canonique
-- (international sans « + »), unique entre comptes : un numéro vérifié ne désigne qu'un compte.
ALTER TABLE "users" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "phoneVerifiedDigits" TEXT;
CREATE UNIQUE INDEX "users_phoneVerifiedDigits_key" ON "users"("phoneVerifiedDigits");

-- Le rapprochement se fait désormais sur le numéro vérifié : l'index d'expression sur
-- le champ libre `phone` (migration 20261207100000) ne sert plus.
DROP INDEX IF EXISTS "users_phone_digits_idx";

-- Tout changement de `phone`, par n'importe quel chemin (profil, création ou modification
-- de compte, imports), retire la vérification : le nouveau numéro doit être reprouvé.
CREATE FUNCTION "users_reset_phone_verification"() RETURNS trigger AS $$
BEGIN
    IF NEW."phone" IS DISTINCT FROM OLD."phone" THEN
        NEW."phoneVerifiedAt" := NULL;
        NEW."phoneVerifiedDigits" := NULL;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "users_phone_change_resets_verification"
    BEFORE UPDATE OF "phone" ON "users"
    FOR EACH ROW EXECUTE FUNCTION "users_reset_phone_verification"();

-- Codes : finalité (connexion ou vérification), code scellé, nombre d'envois.
ALTER TABLE "login_codes" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'LOGIN';
ALTER TABLE "login_codes" ADD COLUMN "codeSealed" TEXT;
ALTER TABLE "login_codes" ADD COLUMN "sends" INTEGER NOT NULL DEFAULT 1;
