-- Orientation post-BAC (phase 05) : une recommandation porte SOIT une série du lycée, SOIT une filière
-- d'études supérieures, jamais les deux ni aucune.
CREATE TYPE "HigherEducationTrack" AS ENUM ('UNIV_SCIENCES', 'UNIV_MEDECINE', 'UNIV_LETTRES', 'UNIV_FLASH', 'UNIV_DROIT', 'UNIV_ECONOMIE', 'UNIV_AGRO', 'EPAC', 'ENS', 'ENAM', 'ENEAM');

ALTER TABLE "orientation_recommendations" ALTER COLUMN "recommendedSeries" DROP NOT NULL;
ALTER TABLE "orientation_recommendations" ADD COLUMN "higherEducationTrack" "HigherEducationTrack";
ALTER TABLE "orientation_recommendations" ADD CONSTRAINT "orientation_recommendations_one_choice"
  CHECK (("recommendedSeries" IS NULL) <> ("higherEducationTrack" IS NULL));
