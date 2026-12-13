# Phase 03 — Bulletin : « rien gardé sans accord » (textes et images)

**But** : appliquer `docs/DECISIONS.md` §9quinquies, ligne « Rien gardé sans accord ». Aujourd'hui
`src/lib/bulletins/model/strays.ts` ne présente que les **textes** d'un bulletin d'exemple
**rempli**.

## Attendu
1. Pour **tout** modèle (vierge ou rempli) : seuls les intitulés reconnus avec certitude et les
   noms de matières exacts sont gardés d'office.
2. Tout autre texte **et toute image** (logo, photo, tampon, signature scannée) est présenté une
   fois à l'école : « garder » / « effacer ». Pré-coché « effacer » s'il ressemble à une donnée
   d'élève (chiffre, date, nom, photo d'identité : image à peu près carrée ou portrait, petite,
   près des cases d'identité).
3. « Effacer » retire **réellement** l'élément du fichier produit (texte et objet image du flux
   PDF), pas un rectangle blanc posé dessus.
4. Un dessin dans une case de valeur fait refuser le modèle, avec un message clair.
5. Traitement borné et isolé (limites de `model/limits.ts`, `safe-decode.ts`) : un fichier piégé
   ne fait jamais tomber le serveur.
6. Écran Paramètres → Bulletin : l'étape s'affiche aussi pour un modèle vierge ; aperçu de chaque
   image avec sa vignette.

## Critères de sortie
- [ ] Tests unitaires : modèle vierge avec logo + photo ; modèle rempli avec photo ; image effacée
  absente des objets du PDF produit (vérifié en relisant le PDF).
- [ ] Tests d'intégration bulletins verts ; banc de précision vert.
- [ ] Guide `05-bulletins-et-conseils.md` et ADR-0016 mis à jour.
