-- Signature des bulletins, délégation et modèles de bulletin (DECISIONS §9ter).
--
-- Le chef d'établissement dépose sa signature et le cachet de l'école, puis
-- signe les bulletins d'une classe une fois le conseil validé. Un censeur /
-- directeur des études signe seulement par délégation explicite, pour une
-- période précise, révocable. Aucune donnée existante n'est modifiée.

-- CreateEnum
CREATE TYPE "ReportCardTemplate" AS ENUM ('OFFICIAL', 'COMPACT', 'DETAILED');

-- AlterTable
ALTER TABLE "document_signatures" ADD COLUMN     "delegationId" TEXT,
ADD COLUMN     "supersededAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "report_card_settings" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "template" "ReportCardTemplate" NOT NULL DEFAULT 'OFFICIAL',
    "showLogo" BOOLEAN NOT NULL DEFAULT true,
    "primaryColor" TEXT,
    "accentColor" TEXT,
    "ministryHeader" TEXT,
    "columns" JSONB,
    "showAppreciations" BOOLEAN NOT NULL DEFAULT true,
    "footerText" TEXT,
    "showStamp" BOOLEAN NOT NULL DEFAULT true,
    "signatureFile" TEXT,
    "stampFile" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_card_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signature_delegations" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "delegateId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "grantedById" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,

    CONSTRAINT "signature_delegations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "report_card_settings_schoolId_key" ON "report_card_settings"("schoolId");

-- CreateIndex
CREATE INDEX "signature_delegations_schoolId_periodId_revokedAt_idx" ON "signature_delegations"("schoolId", "periodId", "revokedAt");

-- CreateIndex
CREATE INDEX "signature_delegations_delegateId_idx" ON "signature_delegations"("delegateId");

-- AddForeignKey
ALTER TABLE "document_signatures" ADD CONSTRAINT "document_signatures_delegationId_fkey" FOREIGN KEY ("delegationId") REFERENCES "signature_delegations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_card_settings" ADD CONSTRAINT "report_card_settings_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signature_delegations" ADD CONSTRAINT "signature_delegations_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signature_delegations" ADD CONSTRAINT "signature_delegations_delegateId_fkey" FOREIGN KEY ("delegateId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signature_delegations" ADD CONSTRAINT "signature_delegations_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signature_delegations" ADD CONSTRAINT "signature_delegations_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- ── Garde-fous ──────────────────────────────────────────────────────────────

-- Un bulletin (docId « élève:période ») n'a qu'une signature en vigueur :
-- re-signer marque d'abord l'ancienne comme remplacée, jamais d'effacement.
CREATE UNIQUE INDEX "document_signatures_report_card_current"
  ON "document_signatures" ("schoolId", "docId")
  WHERE "docType" = 'REPORT_CARD' AND "supersededAt" IS NULL AND "docId" LIKE '%:%';

-- Une signature ne change ni d'école, ni de document, ni d'empreinte : seule
-- la marque « remplacée » peut être posée (et jamais retirée).
CREATE OR REPLACE FUNCTION edupilot_signature_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."schoolId" IS DISTINCT FROM OLD."schoolId"
     OR NEW."docType" IS DISTINCT FROM OLD."docType"
     OR NEW."docId" IS DISTINCT FROM OLD."docId"
     OR NEW."contentHash" IS DISTINCT FROM OLD."contentHash"
     OR NEW."signerName" IS DISTINCT FROM OLD."signerName" THEN
    RAISE EXCEPTION 'Signature % : école, document, empreinte et signataire non modifiables.', OLD."id";
  END IF;
  IF OLD."supersededAt" IS NOT NULL AND NEW."supersededAt" IS DISTINCT FROM OLD."supersededAt" THEN
    RAISE EXCEPTION 'Signature % déjà remplacée : elle ne revient pas en vigueur.', OLD."id";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "document_signatures_guard"
  BEFORE UPDATE ON "document_signatures"
  FOR EACH ROW EXECUTE FUNCTION edupilot_signature_guard();

-- Une délégation ne change ni d'école, ni de personne, ni de période ; une
-- délégation révoquée ne se rétablit pas (en accorder une nouvelle).
CREATE OR REPLACE FUNCTION edupilot_signature_delegation_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."schoolId" IS DISTINCT FROM OLD."schoolId"
     OR NEW."delegateId" IS DISTINCT FROM OLD."delegateId"
     OR NEW."periodId" IS DISTINCT FROM OLD."periodId"
     OR NEW."grantedById" IS DISTINCT FROM OLD."grantedById" THEN
    RAISE EXCEPTION 'Délégation % : école, personne, période et auteur non modifiables.', OLD."id";
  END IF;
  IF OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt" THEN
    RAISE EXCEPTION 'Délégation % révoquée : elle ne se rétablit pas.', OLD."id";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "signature_delegations_guard"
  BEFORE UPDATE ON "signature_delegations"
  FOR EACH ROW EXECUTE FUNCTION edupilot_signature_delegation_guard();

-- Au plus une délégation active par personne, école et période.
CREATE UNIQUE INDEX "signature_delegations_one_active"
  ON "signature_delegations" ("schoolId", "delegateId", "periodId")
  WHERE "revokedAt" IS NULL;

-- ── Isolation (RLS) : une école ne voit que ses réglages et ses délégations ─
ALTER TABLE "report_card_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "report_card_settings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "report_card_settings";
CREATE POLICY tenant_isolation ON "report_card_settings"
  USING ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]))
  WITH CHECK ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]));

ALTER TABLE "signature_delegations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "signature_delegations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "signature_delegations";
CREATE POLICY tenant_isolation ON "signature_delegations"
  USING ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]))
  WITH CHECK ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]));
