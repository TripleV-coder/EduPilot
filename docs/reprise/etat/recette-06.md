# Recette 06 — version de production, base jetable neuve

**Date** : 2026-12-14  
**Build** : production (`npm run build`), serveur `next start` sur `http://localhost:3100`  
**Base** : PostgreSQL jetable `edupilot_recette` (port `5436`, marqueur `edupilot:disposable`), seed complet
(3 établissements, 985/986 élèves, 130 020 notes, 3 378 paiements).  
**Rôle applicatif** : `edupilot_app` (non superutilisateur, `BYPASSRLS=false`).

## Résultats

| Contrôle | Commande | Résultat |
|---|---|---|
| TypeScript | `npm run type-check` | 0 erreur |
| ESLint | `npm run lint` | 0 erreur |
| Build production | `npm run build` | OK, contrôle des secrets d'artefact inclus |
| Unitaires | `npm test` | 470 fichiers, 4 926 tests passés |
| Intégration | `npm run test:integration` | 122 fichiers, 1 169 tests passés |
| E2E complet | `npx playwright test` | 96 passés, 15 ignorés, 0 échec |
| E2E démarrage à vide | `playwright.fresh.config.ts` sur base neuve | 2 passés, 0 échec (8,5 min) |
| Balayage UI | `UI_SWEEP=1` | 200 pages, 0 anomalie (16,5 min) |
| Balayage rôles | `ROLE_SWEEP=1` | 156 vérifications (78 pages × 2 largeurs), 0 anomalie (6,5 min) |
| Sécurité runtime | `scripts/quality/security.mjs` | 12/12 PASS |
| Dépendances de production | `npm audit --omit=dev` | 0 vulnérabilité |

### E2E démarrage à vide

Base `edupilot_recette_fresh` recréée, `prisma migrate deploy`, aucun seed, serveur `3101` avec
`ROOT_USER_EMAILS=` vide et `INITIAL_SETUP_TOKEN` fourni **au serveur et au lanceur Playwright**.
Parcours validé : création du Super Administrateur avec jeton, école, année, classe, enseignant,
élève, parent, note, bulletin, consultation par le parent. Puis 157 pages × 3 rôles en école vide
sans anomalie.

### Sécurité runtime (`security.mjs`)

Tous les contrôles attendus passent : limite des échecs de connexion par compte et par adresse,
non-contournement par `X-Forwarded-For`, IDOR inter-établissement GET/PATCH/DELETE en 404 sans
écriture, `?schoolId` d'une autre école en 403, `/api/health` public, crons avec secret invalide en
401, corps JSON vide ou cassé en 400. Le serveur de ce contrôle tourne **sans**
`RATE_LIMIT_RELAXED`, comme en production.

### LCP — Slow 4G, CPU ×4, première visite

| Page | Première visite | Consentement déjà donné |
|---|---:|---:|
| Accueil (`/dashboard`) | 1 204 ms | 980 ms |
| Élèves | 940 ms | 884 ms |
| Finance | 948 ms | 984 ms |
| Appel | 932 ms | 1 004 ms |
| Saisie des notes | 928 ms | 872 ms |

Toutes les mesures sont sous 1,3 s, très en dessous du seuil de 2,5 s. Le bandeau de consentement
est rendu côté serveur et masqué par un script inline noncé dès que le choix est enregistré ; il
reste l'élément LCP mais n'attend plus l'hydratation.

### Parcours métier complet

Script `/tmp/opencode/journey.cjs` sur le build final : 12 étapes, 12 OK.

| Étape | Résultat |
|---|---|
| Années et périodes | OK |
| Classes | OK |
| Import élèves CSV | OK |
| Enseignants | OK |
| Appel hors connexion puis envoi différé | OK |
| Saisie des notes | OK |
| Conseil de classe validé | OK |
| Bulletins et signature | OK |
| Frais et échéancier | OK |
| Encaissement guichet | OK |
| Réconciliation | OK |
| Espace parent | OK |

Deux défauts réels ont été trouvés et corrigés par ce parcours :

- l'import considérait l'absence de téléphone parent comme un échec de validation et bloquait le
  bouton « Importer » (`src/lib/import/validators.ts`, test unitaire ajouté) ;
- le seed ne rattachait aucun plan aux établissements, ce qui appliquait le quota par défaut de
  50 élèves et refusait l'import (`QUOTA_EXCEEDED`). `prisma/seeds/seed-foundation.ts` crée
  désormais les plans canoniques et affecte `GROUPE` / `ESSENTIEL`.

### Tableau rôle × page × largeur

Chaque cellule « OK » signifie : HTTP 200, 0 erreur console, 0 requête API échouée, 0 texte
technique (`undefined`, `NaN`, `Invalid Date`, anglais résiduel), 0 débordement horizontal.

| Rôle | Page | 1440 px | 390 px |
|---|---|---|---|
| super-admin | `/dashboard` | OK | OK |
| super-admin | `/dashboard/root-control/schools` | OK | OK |
| super-admin | `/dashboard/users` | OK | OK |
| super-admin | `/dashboard/finance` | OK | OK |
| super-admin | `/dashboard/analytics` | OK | OK |
| super-admin | `/dashboard/notifications` | OK | OK |
| super-admin | `/dashboard/ai` | OK | OK |
| super-admin | `/dashboard/services` | OK | OK |
| super-admin | `/dashboard/settings` | OK | OK |
| network-admin | `/dashboard` | OK | OK |
| network-admin | `/dashboard/students` | OK | OK |
| network-admin | `/dashboard/grades` | OK | OK |
| network-admin | `/dashboard/attendance` | OK | OK |
| network-admin | `/dashboard/finance` | OK | OK |
| network-admin | `/dashboard/messages` | OK | OK |
| network-admin | `/dashboard/ai` | OK | OK |
| network-admin | `/dashboard/services` | OK | OK |
| network-admin | `/dashboard/settings` | OK | OK |
| school-admin | `/dashboard` | OK | OK |
| school-admin | `/dashboard/students` | OK | OK |
| school-admin | `/dashboard/grades` | OK | OK |
| school-admin | `/dashboard/attendance` | OK | OK |
| school-admin | `/dashboard/finance` | OK | OK |
| school-admin | `/dashboard/messages` | OK | OK |
| school-admin | `/dashboard/ai` | OK | OK |
| school-admin | `/dashboard/services` | OK | OK |
| school-admin | `/dashboard/settings` | OK | OK |
| director | `/dashboard` | OK | OK |
| director | `/dashboard/students` | OK | OK |
| director | `/dashboard/grades` | OK | OK |
| director | `/dashboard/attendance` | OK | OK |
| director | `/dashboard/finance` | OK | OK |
| director | `/dashboard/messages` | OK | OK |
| director | `/dashboard/ai` | OK | OK |
| director | `/dashboard/services` | OK | OK |
| director | `/dashboard/settings` | OK | OK |
| teacher | `/dashboard` | OK | OK |
| teacher | `/dashboard/students` | OK | OK |
| teacher | `/dashboard/grades/entry` | OK | OK |
| teacher | `/dashboard/grades/cahier` | OK | OK |
| teacher | `/dashboard/attendance` | OK | OK |
| teacher | `/dashboard/schedule` | OK | OK |
| teacher | `/dashboard/messages` | OK | OK |
| teacher | `/dashboard/ai` | OK | OK |
| teacher | `/dashboard/services` | OK | OK |
| student | `/dashboard` | OK | OK |
| student | `/dashboard/grades` | OK | OK |
| student | `/dashboard/homework` | OK | OK |
| student | `/dashboard/schedule` | OK | OK |
| student | `/dashboard/attendance` | OK | OK |
| student | `/dashboard/orientation/me` | OK | OK |
| student | `/dashboard/messages` | OK | OK |
| student | `/dashboard/ai` | OK | OK |
| student | `/dashboard/services` | OK | OK |
| parent | `/dashboard` | OK | OK |
| parent | `/dashboard/students` | OK | OK |
| parent | `/dashboard/grades` | OK | OK |
| parent | `/dashboard/homework` | OK | OK |
| parent | `/dashboard/attendance` | OK | OK |
| parent | `/dashboard/finance` | OK | OK |
| parent | `/dashboard/liaison` | OK | OK |
| parent | `/dashboard/services` | OK | OK |
| parent | `/dashboard/settings` | OK | OK |
| accountant | `/dashboard` | OK | OK |
| accountant | `/dashboard/students` | OK | OK |
| accountant | `/dashboard/finance` | OK | OK |
| accountant | `/dashboard/wallet` | OK | OK |
| accountant | `/dashboard/accounting` | OK | OK |
| accountant | `/dashboard/services` | OK | OK |
| accountant | `/dashboard/settings` | OK | OK |
| staff | `/dashboard` | OK | OK |
| staff | `/dashboard/attendance` | OK | OK |
| staff | `/dashboard/students` | OK | OK |
| staff | `/dashboard/announcements` | OK | OK |
| staff | `/dashboard/incidents` | OK | OK |
| staff | `/dashboard/calendar` | OK | OK |
| staff | `/dashboard/services` | OK | OK |
| staff | `/dashboard/settings` | OK | OK |

### Revue production et sécurité

Les skills `ecc:production-audit` et `security-review` ne sont pas installés dans cet
environnement. Les contrôles équivalents du dépôt ont été exécutés : build production avec
`check-artifact-secrets`, `npm audit --omit=dev`, `security.mjs` (12/12), balayages UI et rôles,
E2E complet et démarrage à vide.

## Reste

- Aucun manque fonctionnel bloquant pour la phase 06.
- Les scripts `journey.cjs` et `lcp.cjs` sont des outils de recette temporaires dans
  `/tmp/opencode`, non versionnés.
- La base de recette courante a reçu les plans par mise à jour manuelle ; le seed corrigé permet
  de reproduire l'état sur une base neuve.
