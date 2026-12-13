-- Facture normalisée : la demande de facture ne dépend plus du contexte
-- d'isolation de la requête qui valide le paiement (revue du 2026-12-07).
-- Seule la fonction change ; le déclencheur payments_emecef_request reste.

CREATE OR REPLACE FUNCTION edupilot_emecef_request_invoice() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  prev_bypass TEXT;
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

  -- Lectures et écritures du raccordement de l'école DES FRAIS, quel que soit
  -- le contexte d'isolation de la requête (sinon une facture obligatoire
  -- serait omise en silence, p. ex. l'ancien paiement d'un élève transféré).
  -- Levée limitée à ce bloc : la valeur précédente est remise avant de rendre
  -- la main ; une exception annule de toute façon toute la transaction.
  prev_bypass := current_setting('app.rls_bypass', true);
  PERFORM set_config('app.rls_bypass', 'on', true);

  SELECT f."schoolId" INTO school_id FROM "fees" f WHERE f."id" = NEW."feeId";
  IF school_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM "emecef_settings" s
    WHERE s."schoolId" = school_id AND s."enabled"
      AND (s."tokenExpiresAt" IS NULL OR s."tokenExpiresAt" > (NOW() AT TIME ZONE 'UTC'))
  ) THEN
    PERFORM set_config('app.rls_bypass', coalesce(prev_bypass, ''), true);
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
      PERFORM set_config('app.rls_bypass', coalesce(prev_bypass, ''), true);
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
  PERFORM set_config('app.rls_bypass', coalesce(prev_bypass, ''), true);
    RETURN NEW;
END;
$$;

