# Phase 06 — Recette complète en local, version de production

**But** : prouver que tout fonctionne ensemble avant de filmer et de présenter.

## Étapes
1. `npm run build` puis `npm run start` sur une base jetable neuve + seed.
2. Rejouer : unitaires, intégration, E2E (`npm run test:e2e`), E2E démarrage à vide, balayage
   d'accessibilité (`e2e/a11y.spec.ts`), balayage UI (`e2e/audit/ui-sweep.spec.ts`).
3. Parcours manuel scripté par rôle (9 rôles, `docs/guide-utilisateur/17-parcours-par-role.md`),
   **en 1440 px et en 390 px** : chaque page du menu s'ouvre sans erreur console, sans texte
   anglais, sans « undefined », « NaN », « Invalid Date », sans chevauchement.
4. Parcours de bout en bout : année et périodes → classes → import élèves → enseignants → appel
   (dont hors connexion) → notes → conseil → bulletin sur modèle → signature → frais, échéancier,
   encaissement guichet → espace parent.
5. Mesure PERF-01 : LCP en 4G lente simulée sur accueil, élèves, finance, appel, saisie des notes.
6. Compétences : `ecc:production-audit`, puis `security-review` sur le diff depuis la phase 00.

## Critères de sortie
- [ ] Tout vert ; 0 erreur console ; 0 erreur d'hydratation.
- [ ] LCP < 2,5 s sur les 5 pages (ou écart chiffré dans `reste`).
- [ ] Rapport `docs/reprise/etat/recette-06.md` : tableau rôle × page × résultat.
