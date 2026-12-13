---
description: Exécute une phase de reprise (00 à 10) de docs/reprise/phases
argument-hint: <numéro de phase, ex. 02>
---
Exécute la **phase $ARGUMENTS** de la reprise du projet.

1. Lis `docs/reprise/CONTEXTE.md`, puis le fichier `docs/reprise/phases/$ARGUMENTS-*.md` en entier,
   et les états déjà écrits dans `docs/reprise/etat/`.
2. Si la phase précédente n'a pas `"statut": "ok"`, arrête-toi et dis-le.
3. Suis les étapes de la phase dans l'ordre. Tiens la liste des étapes à jour au fil du travail.
4. Prouve chaque critère de sortie par une commande relancée maintenant (pas de mémoire, pas de
   suppositions). Un critère non prouvé = `"statut": "bloque"`.
5. Écris `docs/reprise/etat/phase-$ARGUMENTS.json` au format de `CONTEXTE.md`, fais les commits
   de la phase, ne pousse rien.
6. Termine par un résumé : fait, preuves, reste, actions humaines.
