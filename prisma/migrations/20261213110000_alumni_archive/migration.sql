-- Anciens élèves : « supprimer » archive au lieu d effacer (DECISIONS §2, phase 05)
ALTER TABLE "alumni" ADD COLUMN "archivedAt" TIMESTAMP(3);
