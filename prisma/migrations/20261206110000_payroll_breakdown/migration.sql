-- Paie béninoise automatique (2026-12-06) : brut, coût employeur, détail des
-- cotisations et impôts, taux appliqués figés au calcul. Colonnes nullables :
-- les fiches saisies avant ce calcul restent telles quelles.
ALTER TABLE "payroll_entries" ADD COLUMN "grossAmount" INTEGER;
ALTER TABLE "payroll_entries" ADD COLUMN "employerCost" INTEGER;
ALTER TABLE "payroll_entries" ADD COLUMN "breakdown" JSONB;
ALTER TABLE "payroll_entries" ADD COLUMN "ratesSnapshot" JSONB;
