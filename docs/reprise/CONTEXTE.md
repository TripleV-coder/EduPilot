# Reprise du projet — contexte pour l'assistant

> Chargé automatiquement par `CLAUDE.md`. Établi le 2026-12-07, à la préparation du transfert
> vers un autre ordinateur. Court par principe : le détail est dans les fichiers cités.

## Où en est le projet (mesuré le 2026-12-07)

- Types, lint, **4 893 tests unitaires**, `npm audit` : verts en local. Build vert en CI.
- **GitHub rouge** : CD 0 réussite sur 65 ; CI rouge sur la PR #46 (53 erreurs React #418 dans
  « E2E démarrage à vide ») ; PR Validation rouge (titre, taille, `pull_request_target`).
  Causes détaillées : `docs/PLAN_LANCEMENT_2026-12.md` §1.
- **Jamais déployé**, aucune école pilote.
- Manques fonctionnels vérifiés dans le code : `docs/PLAN_LANCEMENT_2026-12.md` §7 (lignes 0a à 0g)
  et §10.

## Comment travailler ici

1. Le travail est découpé en **phases** : `docs/reprise/phases/`. Chaque phase dit son but, ses
   étapes, ses critères de sortie et ce qu'elle ne doit **pas** faire.
2. À la fin d'une phase, écrire `docs/reprise/etat/phase-NN.json` :
   `{"phase":"NN","statut":"ok"|"bloque","date":"AAAA-MM-JJ","preuves":["commande → résultat"],"reste":["…"],"actions_humaines":["…"]}`.
   `ok` seulement si **chaque** critère de sortie est prouvé par une commande relancée dans la phase.
3. Un commit par lot thématique (`docs/DECISIONS.md` §2). **Jamais** de `git push`, de déploiement,
   ni d'action sur une base réelle ou un compte extérieur : ce sont des actions humaines, à lister
   dans `actions_humaines`.
4. Les décisions de `docs/DECISIONS.md` ne se rediscutent pas. Une règle métier nouvelle ou
   ambiguë : s'arrêter (`statut: "bloque"`) et poser les questions, ne rien deviner.
5. Zéro donnée factice dans le produit. Les données de démonstration vivent **uniquement** dans
   une base jetable (`scripts/quality/disposable-pg.mjs`) et l'école s'appelle visiblement
   « École de démonstration ».
6. Toute règle visible par l'utilisateur est reportée dans `docs/guide-utilisateur/` (sans jargon).
7. Next.js 16 : lire `node_modules/next/dist/docs/` avant d'écrire du code Next (voir `AGENTS.md`).
