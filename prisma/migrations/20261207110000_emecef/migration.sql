-- Facture normalisée e-MECeF (DGI du Bénin), ADR-0015 — décision du 2026-12-07.
--
-- 1. Raccordement par école (jeton chiffré), factures normalisées liées aux
--    paiements (une seule par paiement), journal des tentatives.
-- 2. Un déclencheur sur les paiements demande la facture AU MOMENT où le
--    paiement devient validé, quelle que soit la route (guichet, paiement en
--    ligne, groupé, échéance, rapprochement, remboursement), et seulement si
--    l'école a un raccordement actif. Il n'appelle jamais la DGI : il écrit
--    une ligne « à émettre » et une tâche de fond dans la même transaction,
--    donc l'encaissement n'est jamais bloqué.
-- 3. Isolation par école (RLS forcée) ; une facture confirmée est définitive.

-- CreateEnum
CREATE TYPE "EmecefInvoiceType" AS ENUM ('FV', 'FA');

-- CreateEnum
CREATE TYPE "EmecefInvoiceStatus" AS ENUM ('TO_ISSUE', 'AWAITING_CONFIRMATION', 'ISSUED', 'REJECTED', 'NOT_APPLICABLE');

-- CreateTable
CREATE TABLE "emecef_settings" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "ifu" TEXT NOT NULL,
    "tokenCiphertext" TEXT NOT NULL,
    "encryptionKeyVersion" INTEGER NOT NULL,
    "tokenLast4" TEXT NOT NULL,
    "tokenExpiresAt" TIMESTAMP(3),
    "taxGroup" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastCheckedAt" TIMESTAMP(3),
    "lastCheckResult" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "emecef_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emecef_invoices" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "type" "EmecefInvoiceType" NOT NULL,
    "status" "EmecefInvoiceStatus" NOT NULL DEFAULT 'TO_ISSUE',
    "originalInvoiceId" TEXT,
    "dgiUid" TEXT,
    "codeMecef" TEXT,
    "nim" TEXT,
    "counters" TEXT,
    "dgiDateTime" TEXT,
    "qrCode" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "lockedAt" TIMESTAMP(3),
    "issuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "emecef_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emecef_attempts" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "httpStatus" INTEGER,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emecef_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "emecef_settings_schoolId_key" ON "emecef_settings"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "emecef_invoices_paymentId_key" ON "emecef_invoices"("paymentId");

-- CreateIndex
CREATE INDEX "emecef_invoices_schoolId_status_idx" ON "emecef_invoices"("schoolId", "status");

-- CreateIndex
CREATE INDEX "emecef_invoices_status_updatedAt_idx" ON "emecef_invoices"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "emecef_attempts_invoiceId_createdAt_idx" ON "emecef_attempts"("invoiceId", "createdAt");

-- CreateIndex
CREATE INDEX "emecef_attempts_schoolId_createdAt_idx" ON "emecef_attempts"("schoolId", "createdAt");

-- AddForeignKey
ALTER TABLE "emecef_settings" ADD CONSTRAINT "emecef_settings_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emecef_invoices" ADD CONSTRAINT "emecef_invoices_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emecef_invoices" ADD CONSTRAINT "emecef_invoices_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emecef_invoices" ADD CONSTRAINT "emecef_invoices_originalInvoiceId_fkey" FOREIGN KEY ("originalInvoiceId") REFERENCES "emecef_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emecef_attempts" ADD CONSTRAINT "emecef_attempts_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emecef_attempts" ADD CONSTRAINT "emecef_attempts_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "emecef_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Isolation (RLS) : une école ne voit que son raccordement et ses factures ─
ALTER TABLE "emecef_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "emecef_settings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "emecef_settings";
CREATE POLICY tenant_isolation ON "emecef_settings"
  USING ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]))
  WITH CHECK ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]));

ALTER TABLE "emecef_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "emecef_invoices" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "emecef_invoices";
CREATE POLICY tenant_isolation ON "emecef_invoices"
  USING ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]))
  WITH CHECK ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]));

ALTER TABLE "emecef_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "emecef_attempts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "emecef_attempts";
CREATE POLICY tenant_isolation ON "emecef_attempts"
  USING ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]))
  WITH CHECK ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]));

-- ── Garde-fous ──────────────────────────────────────────────────────────────

-- Le groupe de taxation est une lettre A à F ; l'IFU compte 13 chiffres.
ALTER TABLE "emecef_settings"
  ADD CONSTRAINT "emecef_settings_taxGroup_check" CHECK ("taxGroup" IN ('A', 'B', 'C', 'D', 'E', 'F')),
  ADD CONSTRAINT "emecef_settings_ifu_check" CHECK ("ifu" ~ '^[0-9]{13}$');

-- Une facture ne change jamais d'école, de paiement ni de type ; une facture
-- confirmée par la DGI est définitive (code, NIM, compteurs, QR) et ne se supprime pas.
CREATE OR REPLACE FUNCTION edupilot_emecef_invoice_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'ISSUED' THEN
      RAISE EXCEPTION 'Facture normalisée % confirmée : suppression interdite.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."schoolId" IS DISTINCT FROM OLD."schoolId"
     OR NEW."paymentId" IS DISTINCT FROM OLD."paymentId"
     OR NEW."type" IS DISTINCT FROM OLD."type" THEN
    RAISE EXCEPTION 'Facture normalisée % : école, paiement et type non modifiables.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'ISSUED' AND (
       NEW."status" IS DISTINCT FROM OLD."status"
       OR NEW."codeMecef" IS DISTINCT FROM OLD."codeMecef"
       OR NEW."nim" IS DISTINCT FROM OLD."nim"
       OR NEW."counters" IS DISTINCT FROM OLD."counters"
       OR NEW."dgiDateTime" IS DISTINCT FROM OLD."dgiDateTime"
       OR NEW."qrCode" IS DISTINCT FROM OLD."qrCode"
       OR NEW."dgiUid" IS DISTINCT FROM OLD."dgiUid"
       OR NEW."issuedAt" IS DISTINCT FROM OLD."issuedAt") THEN
    RAISE EXCEPTION 'Facture normalisée % confirmée : définitive.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" = 'ISSUED' AND NEW."codeMecef" IS NULL THEN
    RAISE EXCEPTION 'Facture normalisée % : le code MECeF est obligatoire pour une facture confirmée.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "emecef_invoices_guard"
BEFORE UPDATE OR DELETE ON "emecef_invoices"
FOR EACH ROW EXECUTE FUNCTION edupilot_emecef_invoice_guard();

-- La facture et son paiement appartiennent à la même école ; l'avoir et sa
-- facture d'origine aussi.
CREATE OR REPLACE FUNCTION edupilot_emecef_invoice_school_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  payment_school TEXT;
  original_school TEXT;
BEGIN
  SELECT f."schoolId" INTO payment_school
  FROM "payments" p JOIN "fees" f ON f."id" = p."feeId"
  WHERE p."id" = NEW."paymentId";
  IF payment_school IS DISTINCT FROM NEW."schoolId" THEN
    RAISE EXCEPTION 'Facture normalisée : le paiement doit appartenir à l''établissement de la facture.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."originalInvoiceId" IS NOT NULL THEN
    SELECT "schoolId" INTO original_school FROM "emecef_invoices" WHERE "id" = NEW."originalInvoiceId";
    IF original_school IS DISTINCT FROM NEW."schoolId" THEN
      RAISE EXCEPTION 'Facture d''avoir : la facture d''origine doit appartenir au même établissement.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "emecef_invoices_school_guard"
BEFORE INSERT ON "emecef_invoices"
FOR EACH ROW EXECUTE FUNCTION edupilot_emecef_invoice_school_guard();

-- ── Demande de facture à la validation d'un paiement ────────────────────────
-- Seulement si l'école a un raccordement ACTIF (activé, jeton non expiré).
-- Remboursement (montant négatif lié à un paiement) : facture d'avoir FA qui
-- référence la facture du paiement d'origine ; sans facture d'origine, aucune
-- facture à émettre (ligne NOT_APPLICABLE, visible de la comptabilité).
CREATE OR REPLACE FUNCTION edupilot_emecef_request_invoice() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  school_id   TEXT;
  original_id TEXT;
  new_id      TEXT;
  new_type    "EmecefInvoiceType";
BEGIN
  IF NEW."status" NOT IN ('VERIFIED', 'RECONCILED') OR NEW."deletedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."status" IN ('VERIFIED', 'RECONCILED') AND OLD."deletedAt" IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT f."schoolId" INTO school_id FROM "fees" f WHERE f."id" = NEW."feeId";
  IF school_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM "emecef_settings" s
    WHERE s."schoolId" = school_id AND s."enabled"
      AND (s."tokenExpiresAt" IS NULL OR s."tokenExpiresAt" > (NOW() AT TIME ZONE 'UTC'))
  ) THEN
    RETURN NEW;
  END IF;

  IF NEW."refundOfId" IS NOT NULL THEN
    new_type := 'FA';
    SELECT i."id" INTO original_id FROM "emecef_invoices" i
    WHERE i."paymentId" = NEW."refundOfId" AND i."status" <> 'NOT_APPLICABLE';
    IF original_id IS NULL THEN
      INSERT INTO "emecef_invoices" ("id", "schoolId", "paymentId", "type", "status", "lastError", "updatedAt")
      VALUES (gen_random_uuid()::text, school_id, NEW."id", 'FA', 'NOT_APPLICABLE',
              'Remboursement d''un paiement sans facture normalisée : aucun avoir à émettre.', (NOW() AT TIME ZONE 'UTC'))
      ON CONFLICT ("paymentId") DO NOTHING;
      RETURN NEW;
    END IF;
  ELSE
    new_type := 'FV';
  END IF;

  INSERT INTO "emecef_invoices" ("id", "schoolId", "paymentId", "type", "status", "originalInvoiceId", "updatedAt")
  VALUES (gen_random_uuid()::text, school_id, NEW."id", new_type, 'TO_ISSUE', original_id, (NOW() AT TIME ZONE 'UTC'))
  ON CONFLICT ("paymentId") DO NOTHING
  RETURNING "id" INTO new_id;

  -- Tâche de fond dans la même transaction : relancée avec attente croissante par la file existante.
  IF new_id IS NOT NULL THEN
    INSERT INTO "background_jobs" ("id", "type", "payload", "schoolId", "runAt", "createdAt")
    VALUES (gen_random_uuid()::text, 'emecef.issue',
            jsonb_build_object('invoiceId', new_id, 'schoolId', school_id), school_id,
            (NOW() AT TIME ZONE 'UTC'), (NOW() AT TIME ZONE 'UTC'));
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "payments_emecef_request"
AFTER INSERT OR UPDATE OF "status", "deletedAt" ON "payments"
FOR EACH ROW EXECUTE FUNCTION edupilot_emecef_request_invoice();
