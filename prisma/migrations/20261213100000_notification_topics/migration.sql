-- Notifications par type et par canal (phase 05) : thèmes coupés par la personne, « CANAL:THEME »
ALTER TABLE "communication_preferences" ADD COLUMN "mutedTopics" TEXT[] DEFAULT ARRAY[]::TEXT[];
