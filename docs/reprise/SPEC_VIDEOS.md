# Spécification des vidéos de démonstration

> Pour la phase 08. Objectif : des films **fluides, lents juste ce qu'il faut, agréables à
> regarder**, que des cadres de l'éducation comprennent sans commentaire oral. Rien de robotique :
> on doit croire qu'une personne calme utilise l'application.

## 1. Principes

1. **Une idée par scène**, un geste à la fois, et le temps de lire ce qui apparaît.
2. **Rien ne charge à l'écran** : pages préchauffées, version de production, données prêtes
   (phase 07). Un indicateur de chargement visible plus d'une demi-seconde est un défaut.
3. **Vraie application, vraies règles** : aucun montage ne montre un résultat que l'application
   ne produit pas. Les chiffres affichés sont ceux calculés par l'application.
4. **Lisibilité** : 1920 × 1080, zoom navigateur 110 % pour les écrans denses ; légendes en bas,
   36 px, fond sombre translucide, 2 lignes au plus, 42 caractères par ligne au plus.
5. **Français simple**, sans jargon technique (même règle que le guide utilisateur).

## 2. Méthode technique (la clé de la fluidité)

L'enregistrement vidéo intégré de Playwright plafonne vers 25 images/s et saccade. On filme donc
**l'écran** d'un navigateur réel, pas la page :

| Système | Méthode |
|---|---|
| Linux | `Xvfb :99 -screen 0 1920x1080x24` ; Chromium Playwright **non headless** sur `DISPLAY=:99`, fenêtre 1920 × 1080 sans barre (`--app=` ou `--kiosk`) ; capture `ffmpeg -f x11grab -framerate 60 -video_size 1920x1080 -i :99 -c:v libx264 -preset ultrafast -crf 0` (sans perte, réencodé au montage) |
| Windows | Mieux : **WSL2** (méthode Linux). Sinon `ffmpeg -f gdigrab -framerate 60 -offset_x 0 -offset_y 0 -video_size 1920x1080 -i desktop`, écran en 1920 × 1080 à 100 %, notifications coupées |
| macOS | `ffmpeg -f avfoundation -framerate 60 -capture_cursor 0 -i "<écran>"` |

Réglages navigateur : `deviceScaleFactor: 1`, animations de l'application **gardées** (elles
font partie de l'expérience), `prefers-reduced-motion` **non** activé, polices chargées avant le
départ (`document.fonts.ready`), barre de défilement fine.

### Moteur de tournage (`e2e/film/engine.ts`)
- **Curseur visible** injecté (`addInitScript`) : flèche SVG 28 px avec ombre douce. Avant chaque
  clic, il se déplace vers le centre de la cible en **700 ms, courbe ease-in-out**, s'arrête
  250 ms, puis clique ; **onde de clic** (cercle bleu `#2563EB`, 400 ms). Le vrai clic part au
  même moment (Playwright `click`), pas avant.
- **Frappe humaine** : 55 à 90 ms par caractère (variation aléatoire, graine fixe), pause
  300 ms avant la saisie.
- **Défilement doux** : `scrollIntoView({behavior: "smooth", block: "center"})`, puis 600 ms.
- **Pause de lecture** après chaque changement d'écran : `max(1,5 s, 40 ms × mots visibles dans
  la zone mise en avant)`, plafonnée à 4 s.
- **Mise en avant** : halo (contour 3 px `#2563EB`, rayon 12 px, fond assombri 35 % autour) sur
  l'élément commenté, en fondu 300 ms.
- **Légende** : bulle bas d'écran synchronisée (texte de la scène), entrée en fondu 250 ms ;
  le même texte est écrit dans un fichier `.srt` horodaté (temps réel de la capture).
- **Attente fiable** : après chaque action, attendre l'absence de `[aria-busy="true"]`,
  `.animate-pulse`, `.animate-spin`, puis 2 images d'animation (`requestAnimationFrame`).
- **Garde-fous** : toute erreur console, réponse HTTP ≥ 400 ou erreur d'hydratation pendant une
  scène = scène refaite ; au deuxième échec, arrêt et rapport (pas de film avec une erreur).
- **Téléphone** : contexte 390 × 844, `deviceScaleFactor: 3`, `isMobile: true`, puis incrusté au
  montage dans un cadre de téléphone dessiné en SVG (pas d'image de marque d'un fabricant), sur
  fond `#EFF6FF`.

### Montage (`e2e/film/montage.sh`)
- Carton d'ouverture 3 s : « EduPilot », sous-titre du film, fond `#1D4ED8`, texte blanc ;
  carton de chapitre 2 s entre les parties ; carton de fin 4 s (« Vos avis sont attendus »).
- Fondus enchaînés 0,4 s (`xfade=transition=fade`) entre scènes ; jamais d'effet tape-à-l'œil.
- Zoom doux sur un détail quand le texte est petit : `zoompan` 1,0 → 1,35 sur 1,2 s, maintien,
  retour ; au plus un zoom par scène.
- Sous-titres incrustés (ASS, police sans empattement du système, contour léger) **et** fichier
  `.srt` séparé.
- Sans musique par défaut (aucun fichier sous licence douteuse). Piste audio silencieuse pour la
  compatibilité des lecteurs.
- Sorties : `*.1080p60.mp4` (H.264 High, CRF 18, `yuv420p`, `+faststart`) et `*.720p30.mp4`
  (CRF 23, pour WhatsApp / e-mail ; viser moins de 16 Mo pour les clips courts).

## 3. Films à produire

| # | Film | Durée | Pour qui |
|---|---|---|---|
| F0 | **Une journée dans l'établissement** (film principal, suit la diapositive « Une journée ») | 5 à 7 min | séance de présentation |
| F1 | Des notes au bulletin officiel, sur le modèle de l'école | 90 s | inspecteurs, directeurs |
| F2 | L'appel, même quand le réseau tombe | 60 s | directeurs, censeurs |
| F3 | Les frais : échéancier, paiement mobile, reçu vérifiable | 90 s | gestionnaires, comptables |
| F4 | Le parent sur son téléphone | 75 s | tous |
| F5 | Le chef d'établissement : vue d'ensemble et élèves à suivre | 60 s | directeurs, réseaux |
| F6 | Chaque école garde ses données (cloisonnement, rôles) | 45 s | cadres, APDP |

## 4. Scénario du film principal F0

| Temps | Rôle (écran) | Ce qu'on voit | Légende |
|---|---|---|---|
| 0:00 | — | Carton d'ouverture | « EduPilot — une journée dans un établissement béninois » |
| 0:03 | Direction (1920) | Connexion, accueil coloré : effectifs, présences du jour, recouvrement | « Le chef d'établissement voit l'essentiel dès le matin. » |
| 0:25 | Enseignant (téléphone) | Ouvre sa classe, fait l'appel en touchant les absents, enregistre | « L'appel se fait en quelques secondes, sur téléphone. » |
| 0:50 | Enseignant (téléphone) | Mode avion → appel enregistré quand même → retour réseau → envoyé | « Sans réseau, rien n'est perdu : l'envoi se fait au retour de la connexion. » |
| 1:20 | Parent (téléphone) | Notification d'absence, justificatif envoyé | « La famille est prévenue et peut justifier l'absence. » |
| 1:45 | Enseignant (1920) | Saisie des notes de devoir d'une classe, moyenne calculée | « Les moyennes suivent la formule officielle : (MI + D1 + D2) ÷ 3. » |
| 2:30 | Direction | Conseil de classe : rangs, décisions proposées, validation | « Le rang et la décision se fondent sur la moyenne affichée. » |
| 3:05 | Direction | Bulletin produit sur le modèle habituel de l'école, signature, QR | « Le bulletin garde la présentation habituelle de l'école. » |
| 3:40 | Visiteur (téléphone) | Scan du QR → page de vérification sans donnée personnelle | « N'importe qui peut vérifier qu'un bulletin est authentique. » |
| 4:00 | Comptable | Frais, échéancier d'un élève, encaissement au guichet, reçu numéroté | « Chaque paiement donne un reçu numéroté, vérifiable. » |
| 4:40 | Parent (téléphone) | Paiement Mobile Money de deux enfants, reçu | « L'argent de l'école va sur le compte de l'école. » |
| 5:20 | Direction | Élèves à suivre (absences et notes), message aux familles | « Les élèves en difficulté sont repérés tôt. » |
| 5:55 | — | Carton de fin | « Ce projet est soumis à votre appréciation. Vos avis sont attendus. » |

Les films F1 à F6 reprennent et détaillent ces scènes ; chacun commence par un carton de 2 s et
finit par le carton de fin.

**Honnêteté** : le paiement mobile est filmé en **mode test** du fournisseur ; la légende le dit
(« démonstration en mode test »). L'école est l'« École de démonstration EduPilot ».

## 5. Organisation des fichiers

```
e2e/film/
  engine.ts            curseur, frappe, légendes, attentes, garde-fous, horodatage .srt
  scenes/F0-journee.ts … F6-cloisonnement.ts
  run.ts               préchauffe, lance la capture, rejoue une scène en échec
  montage.sh           cartons, fondus, zooms, sous-titres, exports
  output/              (gitignoré) rushes, .srt, films finaux, rapport qualité
```

## 6. Contrôle qualité automatique (chaque film)

| Contrôle | Commande | Seuil |
|---|---|---|
| Format | `ffprobe` | 1920 × 1080, 60 images/s (59,94 à 60), H.264, `yuv420p` |
| Images figées | `ffmpeg -vf freezedetect=n=0.003:d=6` | aucune pause figée > 6 s hors cartons |
| Images noires | `ffmpeg -vf blackdetect=d=0.5` | aucune hors fondus |
| Saccades | `ffmpeg -vf mpdecimate` sur la capture brute | moins de 2 % d'images dupliquées pendant les mouvements |
| Erreurs | journal du moteur | 0 erreur console, 0 réponse ≥ 400, 0 hydratation |
| Lecture humaine | extraire une image toutes les 3 s, les **regarder** | aucune page vide, aucun « Chargement… », aucun texte anglais ou technique, légendes lisibles |
| Durée | `ffprobe` | dans la fourchette du §3 |

Rapport : `docs/reprise/etat/videos-08.md` (un tableau par film, chemins des fichiers).
