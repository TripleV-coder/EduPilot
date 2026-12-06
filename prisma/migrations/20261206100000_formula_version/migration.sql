-- DEF-018 : version de la formule appliquée, stockée avec chaque moyenne
-- enregistrée (empreinte des règles, coefficients et formules). Null pour les
-- moyennes calculées avant cette migration : elles seront renseignées au
-- prochain recalcul.
ALTER TABLE "student_analytics" ADD COLUMN "formulaVersion" VARCHAR(32);
ALTER TABLE "subject_performances" ADD COLUMN "formulaVersion" VARCHAR(32);
ALTER TABLE "grade_history" ADD COLUMN "formulaVersion" VARCHAR(32);
