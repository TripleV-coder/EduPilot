-- Numéros de reçu : isolation par école et garde-fous (suite de 20261203100000,
-- après la revue de sécurité du 2026-12-06).
--
-- 1. Compteurs isolés par école. Le rôle applicatif peut seulement LIRE les
--    compteurs des écoles de son contexte : aucune politique d'écriture, donc
--    aucune écriture directe possible (une remise à zéro bloquerait les
--    encaissements, une avance créerait des trous).
-- 2. Seul le déclencheur écrit le compteur. Il s'exécute avec les droits du
--    propriétaire (SECURITY DEFINER) et la table n'est PAS en FORCE : le
--    propriétaire n'est pas soumis à la politique. Une fonction de déclencheur
--    ne peut pas être appelée directement : ces droits ne servent qu'ici.
-- 3. L'année de la série est celle des frais ; à défaut, l'année scolaire de
--    l'école qui contient la date du paiement (et non l'année « courante »
--    au moment de la validation) ; à défaut, l'année courante ; en dernier
--    recours l'année civile.
-- 4. receiptSchoolId n'est jamais fourni par l'application : il reste vide
--    tant que le paiement n'a pas de numéro.
-- 5. Un paiement numéroté ne peut plus être supprimé (ni directement, ni par
--    cascade) : une pièce comptable se désactive (deletedAt), elle ne s'efface
--    pas, et le carnet de reçus ne doit pas avoir de trou.

CREATE OR REPLACE FUNCTION edupilot_assign_receipt_number() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  school_id  TEXT;
  year_label TEXT;
  serie      TEXT;
  n          INTEGER;
  paid_on    TIMESTAMP(3);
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
  NEW."receiptSchoolId" := NULL;

  IF NEW."status" NOT IN ('VERIFIED', 'RECONCILED') OR NEW."deletedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;

  paid_on := coalesce(NEW."paidAt", now());

  SELECT f."schoolId", ay."name" INTO school_id, year_label
  FROM public."fees" f
  LEFT JOIN public."academic_years" ay ON ay."id" = f."academicYearId"
  WHERE f."id" = NEW."feeId";

  IF year_label IS NULL THEN
    SELECT ay."name" INTO year_label FROM public."academic_years" ay
    WHERE ay."schoolId" = school_id AND paid_on >= ay."startDate" AND paid_on <= ay."endDate"
    ORDER BY ay."startDate" DESC, ay."id"
    LIMIT 1;
  END IF;
  IF year_label IS NULL THEN
    SELECT ay."name" INTO year_label FROM public."academic_years" ay
    WHERE ay."schoolId" = school_id AND ay."isCurrent"
    ORDER BY ay."startDate" DESC, ay."id"
    LIMIT 1;
  END IF;
  IF year_label IS NULL THEN
    year_label := to_char(paid_on, 'YYYY');
  END IF;

  serie := CASE WHEN NEW."refundOfId" IS NOT NULL THEN 'AV' ELSE 'RECU' END;

  INSERT INTO public."receipt_sequences" ("schoolId", "series", "yearLabel", "lastNumber")
  VALUES (school_id, serie, year_label, 1)
  ON CONFLICT ("schoolId", "series", "yearLabel")
  DO UPDATE SET "lastNumber" = public."receipt_sequences"."lastNumber" + 1
  RETURNING "lastNumber" INTO n;

  NEW."receiptSchoolId" := school_id;
  NEW."receiptNumber" := CASE WHEN serie = 'AV' THEN 'AV-' ELSE '' END
                         || year_label || '/' || lpad(n::text, 6, '0');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION edupilot_keep_numbered_payment() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."receiptNumber" IS NOT NULL THEN
    RAISE EXCEPTION 'Paiement % : le reçu % ne peut pas être supprimé (désactiver le paiement à la place)', OLD."id", OLD."receiptNumber"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS payments_keep_numbered ON "payments";
CREATE TRIGGER payments_keep_numbered
  BEFORE DELETE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION edupilot_keep_numbered_payment();

ALTER TABLE "receipt_sequences" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON "receipt_sequences";
DROP POLICY IF EXISTS tenant_read ON "receipt_sequences";
CREATE POLICY tenant_read ON "receipt_sequences"
  FOR SELECT
  USING ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]));
