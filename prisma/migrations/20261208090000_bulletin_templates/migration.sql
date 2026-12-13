-- Le bulletin est le modèle déposé par l'école (DECISIONS §9quinquies).
--
-- 1. Table des modèles de bulletin : mise en page lue par l'application, portée (cycles,
--    niveaux, séries), état BROUILLON / PROUVÉ / ARCHIVÉ et empreinte de la mise en page
--    prouvée. Le fichier déposé est un fichier stocké (stored_files, type « bulletin-model »)
--    appartenant à l'école.
-- 2. Isolation par école (RLS forcée) : une école ne voit, n'écrit ni ne prouve que ses modèles.
-- 3. Les anciens réglages du bulletin (modèle maison, couleurs, colonnes, en-tête ministériel,
--    appréciations, pied de page, cachet) restent en base dans report_card_settings : ils ne sont
--    plus lus (désactivés, pas effacés). Seules les images de signature et de cachet servent encore.
--
-- Effet sur les bulletins déjà signés : le contenu scellé suit désormais exactement ce qui est
-- imprimé (sans appréciations, décision du conseil, vie scolaire) ; l'empreinte d'un bulletin
-- signé avant cette date est donc différente : il apparaît « modifié depuis la signature » et se
-- re-signe. Aucune signature n'est effacée (l'ancienne est marquée « remplacée »).

CREATE TYPE "BulletinTemplateStatus" AS ENUM ('DRAFT', 'PROVEN', 'ARCHIVED');

CREATE TABLE "bulletin_templates" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" "BulletinTemplateStatus" NOT NULL DEFAULT 'DRAFT',
  "sourceKind" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "originalName" TEXT NOT NULL,
  "layout" JSONB NOT NULL,
  "cycles" "SchoolLevel"[],
  "classLevelIds" TEXT[],
  "series" TEXT[],
  "allowBothSecondary" BOOLEAN NOT NULL DEFAULT false,
  "provenBy" TEXT,
  "provenHash" TEXT,
  "provenAt" TIMESTAMP(3),
  "proofReport" JSONB,
  "createdById" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "bulletin_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bulletin_templates_no_mixed_cycle" CHECK (NOT ('MIXED'::"SchoolLevel" = ANY ("cycles"))),
  CONSTRAINT "bulletin_templates_proven_has_hash" CHECK ("status" <> 'PROVEN' OR ("provenHash" IS NOT NULL AND "provenBy" IS NOT NULL))
);

CREATE INDEX "bulletin_templates_schoolId_status_idx" ON "bulletin_templates"("schoolId", "status");

ALTER TABLE "bulletin_templates"
  ADD CONSTRAINT "bulletin_templates_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bulletin_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bulletin_templates" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "bulletin_templates";
CREATE POLICY tenant_isolation ON "bulletin_templates"
  USING ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]))
  WITH CHECK ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]));
