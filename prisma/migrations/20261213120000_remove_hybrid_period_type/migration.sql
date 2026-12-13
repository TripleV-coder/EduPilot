-- Découpage « hybride » retiré des choix (phase 05). Données existantes migrées :
--  - une période HYBRID devient SEMESTER si son année compte 2 périodes, TRIMESTER sinon ;
--  - une configuration d'école HYBRID devient SEMESTER si elle compte 2 périodes, TRIMESTER sinon (défaut béninois).
UPDATE "periods" p
SET "type" = CASE WHEN (SELECT COUNT(*) FROM "periods" q WHERE q."academicYearId" = p."academicYearId") = 2 THEN 'SEMESTER'::"PeriodType" ELSE 'TRIMESTER'::"PeriodType" END
WHERE p."type" = 'HYBRID';

UPDATE "academic_configs"
SET "periodType" = CASE WHEN "periodsCount" = 2 THEN 'SEMESTER'::"PeriodType" ELSE 'TRIMESTER'::"PeriodType" END
WHERE "periodType" = 'HYBRID';

-- Retrait de la valeur de l'énumération (PostgreSQL ne sait pas retirer une valeur : type recréé)
ALTER TYPE "PeriodType" RENAME TO "PeriodType_old";
CREATE TYPE "PeriodType" AS ENUM ('TRIMESTER', 'SEMESTER');
ALTER TABLE "academic_configs" ALTER COLUMN "periodType" DROP DEFAULT;
ALTER TABLE "academic_configs" ALTER COLUMN "periodType" TYPE "PeriodType" USING ("periodType"::text::"PeriodType");
ALTER TABLE "academic_configs" ALTER COLUMN "periodType" SET DEFAULT 'TRIMESTER';
ALTER TABLE "periods" ALTER COLUMN "type" TYPE "PeriodType" USING ("type"::text::"PeriodType");
DROP TYPE "PeriodType_old";
