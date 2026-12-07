# Phase 01 — Remettre la CI GitHub au vert (côté code)

**But** : que chaque contrôle GitHub passe dès que l'humain poussera la branche. Référence :
`docs/PLAN_LANCEMENT_2026-12.md` §1 (causes C1 à C5) et §3.

## Étapes
1. `.github/workflows/pr-validation.yml` : retirer le déclencheur `pull_request_target` ;
   ajouter `ignoreLabels: dependencies` à l'action de titre sémantique.
2. `.github/dependabot.yml` : `prefix: "chore"` avec `include: "scope"` (fin de `chore(deps)(deps)`).
3. **Erreur React #418** (53 occurrences ; rôles SCHOOL_ADMIN, TEACHER, PARENT ; pages
   `/dashboard`, `/dashboard/analytics`, `/dashboard/root-control/*`, `/dashboard/system/info`) :
   - reproduire sur la version de production, base **neuve** :
     `npx playwright test -c playwright.fresh.config.ts` (lire le fichier pour les variables) ;
   - compétence `superpowers:systematic-debugging` ; suspect principal : la session fournie par
     le serveur (PERF-01, 2026-11-30) et tout rendu qui dépend de l'heure, de la locale ou de `window` ;
   - corriger la cause (jamais `suppressHydrationWarning` pour masquer) ;
   - ajouter un test qui échoue si une page émet une erreur d'hydratation.
4. Rejouer en local **chaque job** de `.github/workflows/ci.yml` (lint Node 22 et 24, types,
   unitaires avec couverture, intégration PostgreSQL, build, E2E, E2E démarrage à vide).
5. Commits : `ci: …`, `fix(hydratation): …`.

## Critères de sortie
- [ ] E2E démarrage à vide : 0 anomalie (155 pages × 3 rôles).
- [ ] Chaque job de `ci.yml` rejoué en local est vert (une preuve par job).
- [ ] `actions_humaines` contient : « pousser la branche ; renommer la PR #46 en `feat: …` ;
  poser le label `size/exception` ; vérifier la CI GitHub ».

## Interdit
`git push` ; modifier un test pour le faire passer (seuls les sélecteurs faux se corrigent).
