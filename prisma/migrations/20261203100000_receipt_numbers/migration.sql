-- Numérotation continue des reçus (décision du 2026-12-03).
--
-- Par école et par année scolaire, attribuée en base au moment exact où un
-- paiement devient validé (VERIFIED ou RECONCILED), quelle que soit la route :
-- guichet, paiement en ligne, paiement groupé, échéance, rapprochement.
--   reçu         : 2026-2027/000123
--   remboursement: AV-2026-2027/000004 (série à part)
-- Le compteur est incrémenté dans la même transaction que le paiement : une
-- transaction annulée n'use aucun numéro (pas de trou). Un numéro attribué
-- n'est jamais modifié ni réattribué.

ALTER TABLE "payments" ADD COLUMN "receiptNumber" TEXT;
ALTER TABLE "payments" ADD COLUMN "receiptSchoolId" TEXT;

CREATE UNIQUE INDEX "payments_receiptSchoolId_receiptNumber_key"
  ON "payments"("receiptSchoolId", "receiptNumber");

CREATE TABLE "receipt_sequences" (
  "schoolId"   TEXT    NOT NULL,
  "series"     TEXT    NOT NULL,
  "yearLabel"  TEXT    NOT NULL,
  "lastNumber" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "receipt_sequences_pkey" PRIMARY KEY ("schoolId", "series", "yearLabel"),
  CONSTRAINT "receipt_sequences_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE OR REPLACE FUNCTION edupilot_assign_receipt_number() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  school_id  TEXT;
  year_label TEXT;
  serie      TEXT;
  n          INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."receiptNumber" IS NOT NULL THEN
    IF NEW."receiptNumber" IS DISTINCT FROM OLD."receiptNumber"
       OR NEW."receiptSchoolId" IS DISTINCT FROM OLD."receiptSchoolId" THEN
      RAISE EXCEPTION 'Paiement % : le numéro de reçu % est définitif', OLD."id", OLD."receiptNumber"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."receiptNumber" IS NOT NULL THEN
    RAISE EXCEPTION 'Paiement % : le numéro de reçu est attribué par la base, jamais fourni', NEW."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" NOT IN ('VERIFIED', 'RECONCILED') OR NEW."deletedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT f."schoolId", ay."name" INTO school_id, year_label
  FROM "fees" f
  LEFT JOIN "academic_years" ay ON ay."id" = f."academicYearId"
  WHERE f."id" = NEW."feeId";

  IF year_label IS NULL THEN
    SELECT ay."name" INTO year_label FROM "academic_years" ay
    WHERE ay."schoolId" = school_id AND ay."isCurrent" LIMIT 1;
  END IF;
  IF year_label IS NULL THEN
    year_label := to_char(coalesce(NEW."paidAt", now()), 'YYYY');
  END IF;

  serie := CASE WHEN NEW."refundOfId" IS NOT NULL THEN 'AV' ELSE 'RECU' END;

  INSERT INTO "receipt_sequences" ("schoolId", "series", "yearLabel", "lastNumber")
  VALUES (school_id, serie, year_label, 1)
  ON CONFLICT ("schoolId", "series", "yearLabel")
  DO UPDATE SET "lastNumber" = "receipt_sequences"."lastNumber" + 1
  RETURNING "lastNumber" INTO n;

  NEW."receiptSchoolId" := school_id;
  NEW."receiptNumber" := CASE WHEN serie = 'AV' THEN 'AV-' ELSE '' END
                         || year_label || '/' || lpad(n::text, 6, '0');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS payments_receipt_number ON "payments";
CREATE TRIGGER payments_receipt_number
  BEFORE INSERT OR UPDATE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION edupilot_assign_receipt_number();

-- Reprise : les paiements déjà validés reçoivent un numéro, dans l'ordre
-- chronologique de leur encaissement. Contexte système le temps de la reprise
-- (les paiements sont sous RLS forcée).
SELECT set_config('app.rls_bypass', 'on', false);

DO $$
DECLARE
  row_id TEXT;
BEGIN
  FOR row_id IN
    SELECT "id" FROM "payments"
    WHERE "status" IN ('VERIFIED', 'RECONCILED') AND "deletedAt" IS NULL AND "receiptNumber" IS NULL
    ORDER BY coalesce("paidAt", "createdAt"), "createdAt", "id"
  LOOP
    UPDATE "payments" SET "updatedAt" = "updatedAt" WHERE "id" = row_id;
  END LOOP;
END;
$$;

SELECT set_config('app.rls_bypass', '', false);
