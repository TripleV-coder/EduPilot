# Phase 07 — Environnement de démonstration

**But** : une école complète et crédible pour les vidéos et la présentation, **sans jamais
toucher au produit** (zéro donnée factice dans le code de l'application).

## Règles
- Base **jetable** dédiée (`scripts/quality/disposable-pg.mjs` le garantit), jamais la base de dev.
- Le script vit dans `scripts/demo/` (hors `src/`), il est relançable et idempotent.
- L'école s'appelle **« École de démonstration EduPilot »** ; chaque écran le montre.
- Noms d'élèves et de familles : prénoms et noms béninois courants, combinés au hasard d'une
  liste fixe (graine fixe), **aucune personne réelle** ; téléphones au format béninois mais dans
  une plage non attribuée ; e-mails en `@demo.edupilot.invalid`.

## Contenu attendu
Un établissement secondaire (collège + lycée, séries A1, C, D) et une école primaire du même
réseau ; année 2026-2027 avec T1 clos et T2 en cours ; 6 classes de 30 à 45 élèves ; enseignants
avec emplois du temps ; notes complètes du T1 (MI, D1, D2) avec quelques absences justifiées et
non justifiées ; un conseil de classe validé ; un **modèle de bulletin** déposé et prouvé ; frais,
échéanciers, paiements au guichet et en ligne (statuts variés), une bourse, un remboursement ;
appels sur 4 semaines ; annonces, messages, rendez-vous ; un parent avec deux enfants.
Comptes de démonstration par rôle, mots de passe dans `scripts/demo/COMPTES.md` (gitignoré).

## Critères de sortie
- [ ] `node scripts/demo/seed-demo.mjs` reconstruit tout en moins de 5 minutes.
- [ ] Moyennes, rangs et bulletins de la démo vérifiés par le banc de précision.
- [ ] Aucun écran vide, aucun graphique sans données sur les pages filmées en phase 08.
