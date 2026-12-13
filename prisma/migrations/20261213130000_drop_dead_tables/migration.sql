-- Phase 05 — retrait des tables mortes, après vérification qu'aucun écran ni
-- service ne les lit (le projet n'a jamais été déployé : aucune donnée réelle).
--
-- 1. La langue de diffusion d'une campagne vocale est conservée sur la campagne
--    elle-même : `voice_campaign_translations` ne servait qu'à cela.
-- 2. Les analyses par groupe de matières et les instantanés de référence
--    nationale ne sont plus produits ni affichés.

ALTER TABLE "voice_campaigns" ADD COLUMN "lang" "VoiceLang" NOT NULL DEFAULT 'FR';

UPDATE "voice_campaigns" c
SET "lang" = t."lang"
FROM (
    SELECT DISTINCT ON ("campaignId") "campaignId", "lang"
    FROM "voice_campaign_translations"
    ORDER BY "campaignId", "createdAt" DESC
) t
WHERE t."campaignId" = c."id";

DROP TABLE "subject_group_analyses";
DROP TABLE "voice_campaign_translations";
DROP TABLE "benchmark_snapshot_indicators";
DROP TABLE "benchmark_snapshots";
DROP TYPE "SubjectGroup";
