-- Date de fin d'une inscription (revue des bulletins, 2026-12-07).
--
-- Un bulletin d'une période passée doit rester le même document après le
-- départ de l'élève (passage en classe supérieure, transfert, abandon) : les
-- moyennes de la classe comptent l'élève pour les périodes terminées avant son
-- départ. La date est posée EN BASE dès que l'inscription quitte ACTIVE, quel
-- que soit le chemin d'écriture, et retirée si elle redevient ACTIVE.

ALTER TABLE "enrollments" ADD COLUMN "endedAt" TIMESTAMP(3);

CREATE OR REPLACE FUNCTION edupilot_enrollment_ended_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'ACTIVE' THEN
    NEW."endedAt" := NULL;
  ELSIF OLD."status" = 'ACTIVE' AND NEW."endedAt" IS NULL THEN
    NEW."endedAt" := (NOW() AT TIME ZONE 'UTC');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enrollments_ended_at ON "enrollments";
CREATE TRIGGER enrollments_ended_at
  BEFORE UPDATE OF "status" ON "enrollments"
  FOR EACH ROW EXECUTE FUNCTION edupilot_enrollment_ended_at();

-- Reprise : inscriptions déjà terminées, au mieux à leur dernière modification.
UPDATE "enrollments" SET "endedAt" = "updatedAt" WHERE "status" <> 'ACTIVE' AND "endedAt" IS NULL;
