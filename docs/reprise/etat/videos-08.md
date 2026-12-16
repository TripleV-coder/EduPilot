# Vidéos de démonstration — contrôle qualité (phase 08)

> Généré par `npx tsx e2e/film/qc.ts` le 2026-12-14. Spécification : `docs/reprise/SPEC_VIDEOS.md` §6.
> Les films sont hors de git (`e2e/film/output/` est ignoré) ; on les régénère avec `e2e/film/run.ts` puis `montage.ts`.

| Film | Titre | Durée | Résultat |
|---|---|---:|---|
| F0 | Une journée dans un établissement béninois | 301 s | ✅ conforme |
| F1 | Des notes au bulletin officiel, sur le modèle de l'école | 85 s | ✅ conforme |
| F2 | L'appel, même quand le réseau tombe | 59 s | ✅ conforme |
| F3 | Les frais : échéancier, paiement mobile, reçu vérifiable | 71 s | ✅ conforme |
| F4 | Le parent sur son téléphone | 46 s | ✅ conforme |
| F5 | Le chef d'établissement : vue d'ensemble et élèves à suivre | 49 s | ✅ conforme |
| F6 | Chaque école garde ses données | 42 s | ✅ conforme |

## F0 — Une journée dans un établissement béninois

| Contrôle | Résultat | Détail |
|---|---|---|
| Format | ✅ | 1920 × 1080, 60.00 im/s, h264 High, yuv420p |
| Images figées > 6 s | ✅ | aucune |
| Images noires | ✅ | aucune |
| Saccades à la capture | ✅ | 0 image(s) doublée(s) ou perdue(s) sur 17329 (0.00 %) |
| Erreurs (console, HTTP ≥ 400, hydratation) | ✅ | 0 |
| Scènes complètes | ✅ | toutes tournées |
| Durée | ✅ | 301.4 s (attendu 300 à 420 s) |
| Poids du 720p | ✅ | 8.2 Mo |

Fichiers : `e2e/film/output/F0/F0.1080p60.mp4`, `e2e/film/output/F0/F0.720p30.mp4`, `e2e/film/output/F0/F0.srt`

Planches relues : `e2e/film/output/F0/revue-01.png`, `e2e/film/output/F0/revue-02.png`, `e2e/film/output/F0/revue-03.png`, `e2e/film/output/F0/revue-04.png`, `e2e/film/output/F0/revue-05.png`

## F1 — Des notes au bulletin officiel, sur le modèle de l'école

| Contrôle | Résultat | Détail |
|---|---|---|
| Format | ✅ | 1920 × 1080, 60.00 im/s, h264 High, yuv420p |
| Images figées > 6 s | ✅ | aucune |
| Images noires | ✅ | aucune |
| Saccades à la capture | ✅ | 0 image(s) doublée(s) ou perdue(s) sur 4865 (0.00 %) |
| Erreurs (console, HTTP ≥ 400, hydratation) | ✅ | 0 |
| Scènes complètes | ✅ | toutes tournées |
| Durée | ✅ | 85.1 s (attendu 60 à 150 s) |
| Poids du 720p | ✅ | 2.6 Mo (clip court : < 16 Mo) |

Fichiers : `e2e/film/output/F1/F1.1080p60.mp4`, `e2e/film/output/F1/F1.720p30.mp4`, `e2e/film/output/F1/F1.srt`

Planches relues : `e2e/film/output/F1/revue-01.png`, `e2e/film/output/F1/revue-02.png`

## F2 — L'appel, même quand le réseau tombe

| Contrôle | Résultat | Détail |
|---|---|---|
| Format | ✅ | 1920 × 1080, 60.00 im/s, h264 High, yuv420p |
| Images figées > 6 s | ✅ | aucune |
| Images noires | ✅ | aucune |
| Saccades à la capture | ✅ | 0 image(s) doublée(s) ou perdue(s) sur 3244 (0.00 %) |
| Erreurs (console, HTTP ≥ 400, hydratation) | ✅ | 0 |
| Scènes complètes | ✅ | toutes tournées |
| Durée | ✅ | 58.9 s (attendu 40 à 95 s) |
| Poids du 720p | ✅ | 1.1 Mo (clip court : < 16 Mo) |

Fichiers : `e2e/film/output/F2/F2.1080p60.mp4`, `e2e/film/output/F2/F2.720p30.mp4`, `e2e/film/output/F2/F2.srt`

Planches relues : `e2e/film/output/F2/revue-01.png`

## F3 — Les frais : échéancier, paiement mobile, reçu vérifiable

| Contrôle | Résultat | Détail |
|---|---|---|
| Format | ✅ | 1920 × 1080, 60.00 im/s, h264 High, yuv420p |
| Images figées > 6 s | ✅ | aucune |
| Images noires | ✅ | aucune |
| Saccades à la capture | ✅ | 0 image(s) doublée(s) ou perdue(s) sur 3994 (0.00 %) |
| Erreurs (console, HTTP ≥ 400, hydratation) | ✅ | 0 |
| Scènes complètes | ✅ | toutes tournées |
| Durée | ✅ | 71.0 s (attendu 60 à 130 s) |
| Poids du 720p | ✅ | 2.4 Mo (clip court : < 16 Mo) |

Fichiers : `e2e/film/output/F3/F3.1080p60.mp4`, `e2e/film/output/F3/F3.720p30.mp4`, `e2e/film/output/F3/F3.srt`

Planches relues : `e2e/film/output/F3/revue-01.png`, `e2e/film/output/F3/revue-02.png`

## F4 — Le parent sur son téléphone

| Contrôle | Résultat | Détail |
|---|---|---|
| Format | ✅ | 1920 × 1080, 60.00 im/s, h264 High, yuv420p |
| Images figées > 6 s | ✅ | aucune |
| Images noires | ✅ | aucune |
| Saccades à la capture | ✅ | 0 image(s) doublée(s) ou perdue(s) sur 2493 (0.00 %) |
| Erreurs (console, HTTP ≥ 400, hydratation) | ✅ | 0 |
| Scènes complètes | ✅ | toutes tournées |
| Durée | ✅ | 46.4 s (attendu 45 à 110 s) |
| Poids du 720p | ✅ | 1.4 Mo (clip court : < 16 Mo) |

Fichiers : `e2e/film/output/F4/F4.1080p60.mp4`, `e2e/film/output/F4/F4.720p30.mp4`, `e2e/film/output/F4/F4.srt`

Planches relues : `e2e/film/output/F4/revue-01.png`

## F5 — Le chef d'établissement : vue d'ensemble et élèves à suivre

| Contrôle | Résultat | Détail |
|---|---|---|
| Format | ✅ | 1920 × 1080, 60.00 im/s, h264 High, yuv420p |
| Images figées > 6 s | ✅ | aucune |
| Images noires | ✅ | aucune |
| Saccades à la capture | ✅ | 24 image(s) doublée(s) ou perdue(s) sur 2651 (0.91 %) |
| Erreurs (console, HTTP ≥ 400, hydratation) | ✅ | 0 |
| Scènes complètes | ✅ | toutes tournées |
| Durée | ✅ | 49.4 s (attendu 40 à 95 s) |
| Poids du 720p | ✅ | 1.3 Mo (clip court : < 16 Mo) |

Fichiers : `e2e/film/output/F5/F5.1080p60.mp4`, `e2e/film/output/F5/F5.720p30.mp4`, `e2e/film/output/F5/F5.srt`

Planches relues : `e2e/film/output/F5/revue-01.png`

## F6 — Chaque école garde ses données

| Contrôle | Résultat | Détail |
|---|---|---|
| Format | ✅ | 1920 × 1080, 60.00 im/s, h264 High, yuv420p |
| Images figées > 6 s | ✅ | aucune |
| Images noires | ✅ | aucune |
| Saccades à la capture | ✅ | 0 image(s) doublée(s) ou perdue(s) sur 2254 (0.00 %) |
| Erreurs (console, HTTP ≥ 400, hydratation) | ✅ | 0 |
| Scènes complètes | ✅ | toutes tournées |
| Durée | ✅ | 42.0 s (attendu 30 à 80 s) |
| Poids du 720p | ✅ | 1.0 Mo (clip court : < 16 Mo) |

Fichiers : `e2e/film/output/F6/F6.1080p60.mp4`, `e2e/film/output/F6/F6.720p30.mp4`, `e2e/film/output/F6/F6.srt`

Planches relues : `e2e/film/output/F6/revue-01.png`

## Relecture humaine (2026-12-14)

Toutes les planches `revue-NN.png` (une image toutes les 3 s) ont été regardées, film par film,
après le dernier montage. Aucune page vide, aucun texte anglais ou technique, aucune erreur à
l'écran ; légendes lisibles, sans ponctuation isolée en début de ligne. Les chiffres filmés sont
ceux que calcule l'application (moyennes, rangs, reçus numérotés par la base).

Restent visibles, et assumés :
- un bref « Chargement… » à l'ouverture de la fiche d'un élève (F0, F3, scène du comptable) : c'est
  le temps de chargement réel de cet écran ;
- au retour du réseau (F0, F2), l'écran d'appel se recharge en environ 0,3 s et oublie la classe
  choisie ; la scène la rouvre pour montrer l'appel enregistré.

Écarts à la spécification :
- **Paiement Mobile Money non filmé** (F0, F3, F4) : il exige le compte FedaPay (mode test) de
  l'école de démonstration. Sur décision du propriétaire (2026-12-14), la scène montre le vrai écran
  du parent (reste à payer, échéances, reçus) avec sa mention « paiement en ligne indisponible » ;
  aucun paiement n'est simulé.
- **Zoom fait dans la page** (mouvement de caméra appliqué à l'affichage) et non au montage :
  le zoom ffmpeg sur une vidéo 60 images/s tremble ; l'application et ses clics ne changent pas.
- **Légendes incrustées au montage** (et fichier `.srt`) plutôt qu'une bulle dans la page : un seul
  texte, placé en bas sur ordinateur et à droite du téléphone.
- **Films regroupés** dans `e2e/film/scenes/films.ts` (au lieu d'un fichier par film) ; montage en
  TypeScript (`montage.ts`, au lieu de `montage.sh`) ; contrôle dans `qc.ts`.
- **Rythme du film principal** : lecture ralentie de 30 % (`pace: 1.3`) pour la projection en salle.

Défauts du produit trouvés au tournage et corrigés (avec un test) :
- bulletin sur le modèle de l'école **impossible à produire en production** (`require.resolve` rend
  un numéro de module sous Turbopack) ;
- page « Échec scolaire » : notes écrites « 8.1/20 » et intitulé « Moyenne moyenne ».

Tournage : `DEMO_DATABASE_URL=<base jetable> DEMO_BASE_URL=http://localhost:3104 npx tsx e2e/film/run.ts`,
puis `npx tsx e2e/film/montage.ts F0 … F6` et `npx tsx e2e/film/qc.ts F0 … F6`.
