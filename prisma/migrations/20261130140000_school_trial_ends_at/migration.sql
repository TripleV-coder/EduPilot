-- BIZ-01 : date de fin d'essai (30 jours). Null = écoles créées avant
-- cette migration (pas de coupure rétroactive). Les nouvelles écoles
-- reçoivent trialEndsAt à la création.

ALTER TABLE "schools" ADD COLUMN "trialEndsAt" TIMESTAMP(3);
