# Phase 05 — Manques secondaires

**But** : fermer `docs/PLAN_LANCEMENT_2026-12.md` §7 lignes 2 à 7 et §10 « manques secondaires ».

| Sujet | Attendu |
|---|---|
| Orientation post-BAC refusée (`src/lib/validations/orientation.ts` n'accepte que les séries) | Choix post-BAC enregistrables, sans mélange avec les séries |
| Historique des réclamations (données enregistrées, pas d'écran) | Écran de consultation |
| Notifications par type (tout ou rien ; table `CommunicationPreference` jamais utilisée) | Réglage par type et par canal |
| Événements, anciens élèves : ni modification ni suppression | Modifier / supprimer (archivage prudent, `DECISIONS.md` §2) |
| Cours : impossible d'ajouter modules et leçons après création (`/api/modules*` sans écran) | Édition du cours |
| Import d'emploi du temps (`/api/import/schedules`, `preview`, `templates` sans écran) | Brancher à l'écran d'import, ou retirer les routes |
| Factures e-MECeF émises (`/api/schools/[id]/emecef/invoices` sans écran) | Liste en Finance |
| Autorisations parentales et contrats à signer | Écrans de création, puis signature (`/api/signatures` les accepte) |
| Découpage « hybride » (`HYBRID`) | Retiré des choix (données existantes migrées) |
| Tables mortes : `SubjectGroupAnalysis`, `VoiceCampaignTranslation`, `BenchmarkSnapshot*` ; route doublon `/api/subjects/categories` (doublon de `/api/subject-categories`) | Retirées par migration, après vérification qu'aucune donnée n'est à garder |
| 9 routes sans test (`TECH_DEBT.md`, mesure du 2026-12-06) | 9 fichiers de tests |
| Guide : « le premier visiteur devient administrateur » (faux : jeton exigé) | Guide corrigé (chapitre 17) |

## Critères de sortie
- [ ] Chaque ligne faite avec sa preuve ; `TECH_DEBT.md` et `EDUPILOT_ROADMAP.md` à jour.
- [ ] Types, lint, unitaires, intégration verts.
