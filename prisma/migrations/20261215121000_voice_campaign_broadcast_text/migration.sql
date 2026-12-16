-- Campagnes vocales : le texte effectivement diffusé (dans la langue de la campagne) est conservé
-- sur la campagne, pour savoir ce que les familles ont entendu. Il était dans
-- voice_campaign_translations, retirée le 2026-12-13 (le projet n'a jamais été déployé :
-- aucune campagne réelle n'a perdu son texte). Les campagnes existantes reprennent leur texte français.
ALTER TABLE "voice_campaigns" ADD COLUMN "text" TEXT;
UPDATE "voice_campaigns" SET "text" = "textFr" WHERE "text" IS NULL;
ALTER TABLE "voice_campaigns" ALTER COLUMN "text" SET NOT NULL;
ALTER TABLE "voice_campaigns" ALTER COLUMN "text" SET DEFAULT '';
