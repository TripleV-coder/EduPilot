# Phase 08 — Vidéos de démonstration fluides

**But** : produire les films décrits dans `docs/reprise/SPEC_VIDEOS.md` (scénario, réglages,
contrôle qualité). Lire ce fichier en entier avant de commencer.

## Étapes
1. Construire `e2e/film/` (nouveau, distinct de `e2e/tour/` qui reste le balayage technique) :
   moteur de tournage (curseur visible animé, frappe humaine, pauses, défilement doux, bulles de
   légende) + un fichier de scène par film.
2. Tourner sur la version de production (`npm run start`), environnement de la phase 07, pages
   préchauffées, en 1920 × 1080 à 60 images/s selon la méthode de la spécification.
3. Montage ffmpeg : cartons, chapitres, sous-titres incrustés + fichier `.srt`, fondus.
4. Contrôle qualité automatique (spécification §6) ; puis regarder soi-même des images extraites
   toutes les 3 s et corriger toute image d'erreur, de chargement ou de page vide.

## Critères de sortie
- [ ] Les films de la spécification §3 existent en 1080p60 et en 720p (partage).
- [ ] Contrôle qualité vert pour chaque film (rapport `docs/reprise/etat/videos-08.md`).
- [ ] Vidéos hors de git (`e2e/film/output/` gitignoré) ; chemins listés dans `preuves`.
