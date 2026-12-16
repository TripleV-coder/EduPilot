# ADR-0016 : le bulletin est le modèle déposé par l'école

**Statut** : Accepté (décisions du propriétaire du 2026-12-07, DECISIONS §9quinquies ; précision cycles / niveaux / séries du 2026-12-06)

## Contexte

Les trois modèles « maison » (officiel, compact, détaillé) et leurs réglages (couleurs, colonnes,
en-tête ministériel, appréciations) ne correspondent pas à ce que fait une école béninoise : elle a
**son** bulletin, Word ou Excel, souvent déjà rempli à la main ou à l'ordinateur. Le propriétaire veut
que l'école dépose ce bulletin, que l'application sache seule où écrire chaque valeur, sans aucune
erreur, et que le résultat soit le bulletin de l'école (logo, « République du Bénin », ministère, nom
de l'école, traits du tableau) rempli proprement.

## Décision

### Contenu imprimé
Par matière : coefficient, moyenne des interrogations (MI), devoir 1, devoir 2, moyenne (primaire :
coefficient et moyenne). En bas : moyenne générale, rang et effectif, moyenne annuelle (dernier bulletin
de l'année), signature, cachet, QR. Jamais : absences, retards, incidents, décision du conseil,
appréciations, moyennes de classe, min/max, période précédente.
Les devoirs 1 et 2 sont les devoirs comptés par le moteur (`evaluationKind = DEVOIR`), dans l'ordre des
dates, comme le moteur les nomme D1 et D2. Plus de deux devoirs ou compositions comptés : refus (le
bulletin n'a que deux colonnes ; ne jamais afficher une moyenne qui ne se déduit pas des colonnes).

### Lecture 100 % locale (ADR-0012), côté serveur
- **PDF avec texte** : `pdfjs-dist` 6 lit les mots positionnés et, par la liste d'opérations, les traits
  du tableau et les fonds de cases. Côté serveur plutôt que navigateur : le fichier (qui peut contenir des
  notes d'élèves) ne quitte pas le serveur de l'école et la CSP n'a pas à changer (`worker-src 'self' blob:`
  existe déjà et n'a pas été élargi).
- **Image, scan, PDF-image** : `tesseract.js` 7 avec les données françaises du paquet npm
  `@tesseract.js-data/fra` (variante `4.0.0_best_int`, 0,7 Mo, chemin local, aucun CDN, `cacheMethod: none`).
  Les traits du tableau sont repérés par analyse des pixels (`sharp`) puis **effacés avant** la lecture des
  caractères (un trait collé au texte d'une case fait perdre des mots). Un PDF dont une image couvre la
  page est traité comme un scan : seule l'image est conservée, la couche de texte invisible disparaît.
- Une seule détection (`model/detect.ts`) pour les deux sources : intitulés par dictionnaire tolérant
  (casse, accents, abréviations, fautes légères ; les chiffres doivent être exacts : « devoir 1 » n'est
  jamais « devoir 2 »), colonnes = abscisses des intitulés bornées par les traits verticaux, lignes =
  bandes entre traits horizontaux, matières rapprochées des matières de l'école (PCT, SVT, HG, EPS, ECM,
  LV1…), jamais de choix arbitraire en cas d'égalité ou d'ambiguïté.

### Écriture
`pdf-lib` + `@pdf-lib/fontkit`, police **Liberation Sans** embarquée (fournie par `pdfjs-dist`, licence OFL).
Le fond est la page du modèle telle quelle (PDF vectoriel conservé ; image placée pleine page). Valeurs
centrées dans leur case (tableau, nombres) ou alignées après l'intitulé (identité), taille réduite jusqu'à
6 pt, virgule française. Au-delà : **refus**, jamais de débordement.

### Nettoyage
Un modèle déjà rempli est nettoyé **dans les cases de valeurs seulement** (colonnes de valeurs ou ignorées,
cases d'identité et de moyennes ; jamais intitulés, bordures ni en-tête). Un rectangle blanc ne suffirait
pas (l'ancien texte resterait dans le fichier et fuirait les notes d'un autre élève) :
- **PDF** : `model/content-stream.ts` réécrit le flux de contenu et retire les opérations d'affichage de
  texte (`Tj`, `TJ`, `'`, `"`) dont l'origine tombe dans une case (matrices `cm`, `Tm`, `Td` suivies).
  Le texte dessiné dans un Form XObject n'est pas retiré ; **le modèle est alors refusé** avec une
  explication (« ce fichier ne permet pas d'effacer proprement les anciennes valeurs… »), à l'essai à
  blanc du dépôt **et** à chaque production. La vérification se fait **par relecture du PDF produit**
  (pdf.js), jamais par recherche d'octets : chaque valeur écrite est relue dans sa case, aucun autre texte
  ne subsiste dans les zones nettoyées.
- **Image** : les pixels de la case sont remplacés par la couleur de fond échantillonnée (médiane des
  pixels clairs) ; il n'y a pas de couche de texte.

### Preuve : BROUILLON → PROUVÉ
`model/status.ts` calcule l'état (jamais cru sur parole) : portée valide, aucun élément obligatoire
manquant pour les cycles couverts, ET (a) un **bulletin d'exemple** rempli dont chaque nombre concorde avec
`build-bulletin.ts` / `class-averages.ts` (élève et période retrouvés par le nom et le numéro de période ;
écarts listés : « Mathématiques, devoir 2 : 12 sur le bulletin, 13,5 dans l'application »), OU (b) la
confirmation « C'est bon » de la personne. La preuve est liée à l'**empreinte de la mise en page** : une
case déplacée la rend caduque. L'empreinte arrondit à 0,01 pt avec un léger biais : PostgreSQL (jsonb)
normalise `354,17499999999995` en `354,175` ; sans ce biais, une preuve était annulée à l'enregistrement
(défaut trouvé par les tests d'intégration). Aucune production depuis un modèle non prouvé : le choix d'un
modèle brouillon est un **refus**, pas un repli silencieux sur le bulletin standard.

### Portée : cycle, niveau, série
Un modèle couvre un cycle (primaire, premier cycle = collège, second cycle = lycée), des niveaux, ou des
séries du lycée. Série > niveau > cycle ; deux modèles non archivés au même degré de précision sur un même
niveau sont refusés ; primaire et secondaire ne se mélangent jamais ; collège + lycée seulement sur choix
explicite. `Class` n'a pas de champ série : elle se lit dans le nom de la classe (« 2nde C », « Tle D »,
« 1ère A2 »). Un niveau sans modèle reçoit le bulletin standard (`model/standard.ts`, même contenu, même
écriture).

### Données et sécurité
Table `bulletin_templates` (RLS forcée, politique `tenant_isolation`), fichier dans `stored_files` de type
`bulletin-model`, **absent de `UPLOAD_TYPES`** : aucune route générique ne le sert ; seule
`/api/bulletins/templates/[id]/page` le lit, après contrôle de l'école. Type vérifié par octets magiques,
10 Mo au plus, pixels limités. Dépôt, mise à jour, confirmation et archivage sont audités. Archiver, jamais
effacer (DECISIONS 2026-11-05). `report_card_settings` : seules les images de signature et de cachet
restent utilisées ; les autres colonnes (modèle, couleurs, colonnes, en-tête, appréciations, pied de page)
sont **conservées mais inutilisées** — une suppression ne gagne rien et risquerait des données.

### Signature
`seal.ts` scelle exactement ce qui est imprimé (`printedContent`). Les bulletins signés **avant** cette
migration paraissent « modifiés depuis la signature » et se re-signent (l'ancienne signature est marquée
remplacée, jamais effacée). Rien n'est en production : acceptable, documenté dans la migration.

## Durcissement après revue de sécurité indépendante

- **Document neuf** : le fichier déposé n'est jamais réutilisé. La page 1 est nettoyée (texte retiré du flux, `/Annots`, `/AA`, `/Metadata`… supprimés de la page) puis **copiée dans un `PDFDocument` neuf** : ni catalogue, ni formulaire, ni pièces jointes, ni anciens flux orphelins, ni `/Info` ou XMP d'origine. Métadonnées posées par EduPilot. Constat à l'origine : remplacer `/Contents` laissait l'ancien flux (avec les notes de l'exemple) dans le fichier enregistré.
- **Dépôt refusé** pour un PDF avec champs de formulaire ou annotations autres que des liens (message : l'enregistrer « à plat »).
- **Texte hors des cases** d'un modèle rempli : dans le corps du tableau hors colonne des matières, la zone est ajoutée aux zones nettoyées ; ailleurs, une note décimale, un rang, un mot de l'identité de l'élève d'exemple, ou une valeur écrite après « absences », « appréciation », « décision du conseil », « moyenne de la classe »… fait **refuser** le dépôt avec la liste précise. Un affichage de texte qui part d'une case mais déborde sur du texte du modèle (le retirer emporterait le modèle) est refusé aussi.
- **Contrôle final du fichier produit** : relecture pdf.js COMPLÈTE (le texte hors des cases est identique à celui du modèle ; chaque valeur est dans sa case) ET recherche des anciennes valeurs dans **tous les objets** décodés du fichier (flux, dictionnaires, annotations, métadonnées).
- **Essai de production avant toute preuve** : un modèle n'est PROUVÉ que si, pour chaque cycle couvert, un bulletin a été réellement produit dessus (élève réel de l'école ; à défaut de notes complètes, ses matières avec des notes d'essai, cas le plus chargé avec moyenne annuelle) et relu sans refus. Pour un modèle image, le résultat est relu par reconnaissance de caractères (valeurs en place, anciennes valeurs disparues, 10 % de désaccords tolérés pour les erreurs de lecture). L'essai est enregistré dans la preuve, avec l'empreinte de la mise en page.
- **Cases** posées ou déplacées : elles ne recouvrent jamais le texte imprimé du modèle (zone `keepOut` relevée au dépôt), une autre case, ni le tableau ; les colonnes ne se chevauchent pas. Vérifié à chaque modification et à la confirmation.
- **Accès** : l'école visée est celle de la **période** ; aucune exemption pour SUPER_ADMIN (DECISIONS §1), le personnel n'accède qu'à son école active, parents et élèves qu'aux écoles de leurs enfants.
- **Scellé** : l'empreinte couvre aussi nom, prénoms, matricule, classe, période, année et noms des matières imprimés.
- **Calcul** : pdf.js sans évaluation de code ni police web, dimensions de page contrôlées avant la lecture complète, 2 traitements simultanés au plus avec file bornée et délai (`limits.ts`), un worker de reconnaissance réutilisé, recherche de traits linéaire et bornée, une seule lecture du modèle pour toute une classe (120 élèves au plus par PDF), 12 modèles actifs et 10 dépôts par heure au plus par école, fichier et modèle créés dans une transaction. Limite assumée : le délai libère la requête mais n'interrompt pas un calcul déjà parti (pas de `worker_threads`).
- **Déploiement** : `outputFileTracingIncludes` couvre pdf.js (`legacy/build`, polices), tesseract.js (worker, cœur, données françaises), `@napi-rs/canvas`, `sharp` ; vérifié après `npm run build` en chargeant ces modules depuis `.next/standalone` (lecture PDF, rendu, OCR).

## Contre-vérification (2026-12-08) : textes de l'exemple, zones d'origine, bombes, empreinte versionnée

- **Étape « Textes du bulletin d'exemple »** (modèle REMPLI seulement). Rien n'est deviné : tout texte hors des cases de valeurs qui n'est pas reconnu avec certitude comme texte du modèle (intitulés reconnus, matières imprimées, en-tête institutionnel AU-DESSUS du tableau sans chiffre, date, identité de l'exemple ni intitulé non retenu) est présenté à l'école avec « garder » / « effacer ». Les textes à chiffre ou date, à identité de l'élève d'exemple, ou qui suivent naissance, né(e), parent, tuteur, téléphone, mention, sexe, absences, retards, appréciation, décision, conseil, observations, rang, effectif… sont PRÉ-COCHÉS « effacer ». Les textes « effacer » deviennent des zones nettoyées (retrait réel du flux ; refus si leur retrait emporterait du texte du modèle, vérifié à la validation). Tant que l'étape n'est pas validée par une personne, le modèle ne peut ni être prouvé ni produire. Le choix, qui et quand entrent dans la mise en page : `layoutHash` couvre les choix. Un modèle vierge n'avait pas cette étape (étendue à tout modèle le 2026-12-13, voir plus bas). Constat à l'origine : « Moyenne du trimestre : 14 », « Effectif 41 », « Né(e) le 12/03/2010 à Cotonou », « Parent : ADJOVI Paul Tel 97123456 », « Mention : Bien », « Rang 3 » étaient acceptés et imprimés sur le bulletin d'un autre élève ; reproduits dans `file-hygiene.test.ts` et `bulletin-templates.test.ts`.
- **Zones d'origine persistées** : `layout.sampleValueBoxes` garde la zone de chaque valeur d'origine de l'exemple. Au rendu, à la confirmation et à l'essai de production, toute ancienne valeur doit être couverte par une zone nettoyée ACTUELLE, sinon refus. Déplacer une case d'un modèle rempli (PATCH) ajoute automatiquement l'ancienne zone aux zones nettoyées. Un modèle analysé avant ce contrôle (sans `keepOut` / `sampleValueBoxes`) n'est jamais contrôlé en silence : nouvelle analyse exigée (message clair). Les colonnes sont aussi comparées au texte imprimé (`keepOut`).
- **Décompression bornée** (`safe-decode.ts`) : 20 Mo par flux et 50 Mo au total, refus clair au-delà ; une bombe Flate de 200 Mo décompressés (moins de 2 Mo de fichier) est refusée avant toute lecture. Le décodeur de pdf-lib (sans plafond) n'est plus utilisé sur les fichiers déposés.
- **Délais** : lecture d'un dépôt et essai de production sous la limite de calcul (2 simultanés, file bornée) ; production d'un bulletin et d'une classe aussi ; le worker de reconnaissance de caractères dépassant 90 s est TERMINÉ et recréé (pas d'empilement). **Non fait : `worker_threads` / processus enfant** pour la lecture PDF et le rendu : le serveur Next regroupe le code applicatif (aucun point d'entrée JavaScript autonome livré pour un worker TypeScript), et le chargement de ces modules depuis un fichier séparé est un chantier de packaging à part. Mitigations en place : plafonds de taille décodée, de page, de dépôts, de concurrence, délai de requête.
- **Empreinte versionnée** : `DocumentSignature.hashVersion` (1 = ancien contenu, 2 = contenu imprimé + modèle utilisé). Une signature se compare à l'empreinte de SA version : un bulletin signé avant le changement ne passe pas à tort en « modifié » ; aucune signature n'est effacée. La v2 scelle le modèle utilisé (identifiant et empreinte de sa mise en page, ou « standard ») : changer de modèle ou déplacer une case fait passer le bulletin en « modifié ». Les nouvelles signatures sont en v2.
- **Recherche des anciennes valeurs dans le fichier produit** : sur les chaînes de texte seulement (littérales et hexadécimales, Latin-1 et UTF-16), avec les variantes 14,50 / 14.50 / 14,5 / 14.5 (jamais l'entier seul), sans confondre avec les mots-clés du format (`/Parent`). Une valeur identique à une valeur écrite sur ce bulletin n'est pas une fuite.
- **Déploiement** : inclusions complétées (`wasm-feature-detect`, `bmp-js`, `zlibjs`, `idb-keyval`, `is-url`, `node-fetch`, `regenerator-runtime`, pdf-lib, fontkit, pako, qrcode…). Après `npm run build`, un script exécuté par `node` depuis `.next/standalone` lit un PDF (pdf.js), rend une image (canvas), fait une OCR française locale (tesseract) et produit un bulletin (pdf-lib + police embarquée + QR).

## Dépendances ajoutées

| Paquet | Rôle | Taille installée | Licence |
|---|---|---|---|
| `pdf-lib` 1.17 | écriture et réécriture du PDF | 25 Mo | MIT |
| `@pdf-lib/fontkit` 1.1 | police embarquée | < 5 Mo | MIT |
| `pdfjs-dist` 6.5 | lecture du PDF (texte, traits), rendu des aperçus | 38 Mo | Apache-2.0 |
| `@napi-rs/canvas` 1.2 | rendu pdf.js côté serveur (aperçu, scan) | 35 Mo (binaire de la plateforme) | MIT |
| `tesseract.js` 7 + `tesseract.js-core` | reconnaissance de caractères locale | 2 Mo + 44 Mo (WebAssembly) | Apache-2.0 |
| `@tesseract.js-data/fra` | données de langue françaises | 6,7 Mo (dont 0,7 Mo utilisés) | Apache-2.0 |

`sharp` (déjà présent) sert à l'analyse des pixels. `next.config.js` : ces paquets sont externes
(`serverExternalPackages`) et leurs données tracées (`outputFileTracingIncludes`).

## « Rien gardé sans accord » : textes et images, tout modèle (2026-12-13, DECISIONS §9quinquies du 2026-12-08)

- **Tout modèle, vierge ou rempli**, passe par l'étape « Textes et images du modèle » (`layout.textReview`, marquée
  `reviewVersion: 2`). Gardés d'office : les intitulés reconnus et les matières imprimées dont le rapprochement est
  exact (`subjectConfidence = 1`). L'en-tête institutionnel n'est plus gardé d'office : il est présenté, pré-coché
  « garder » s'il ne porte aucune marque d'élève. Un modèle analysé avant (`reviewVersion` absent) est refusé avec
  « déposez-le de nouveau » (contrôles, état et rendu).
- **Images** (`images.ts`) : le flux de la page et, jusqu'à 4 niveaux, celui des objets de formulaire qu'il peint
  sont parcourus ; chaque peinture d'image (« Do » d'un objet image, image en ligne « BI … EI ») est relevée avec sa
  zone et une clé stable (chemin du flux + rang). Chaque image devient un élément `kind: "image"` de l'étape.
  Pré-cochée « effacer » : petite (≤ 6 % de la page), à peu près carrée ou en portrait (hauteur/largeur 0,9 à 1,7)
  et à hauteur des cases d'identité (± 40 points) — photo d'identité — ou posée sur la zone de signature.
- **Retrait réel** : une image « effacer » est retirée du flux (page ou formulaire réécrit) ET de la liste des
  ressources ; l'objet n'est donc pas recopié dans le document neuf du bulletin. Elle n'est pas une zone nettoyée
  (aucun rectangle posé dessus). Le PDF produit est relu : une image effacée encore peinte au même endroit fait
  refuser le rendu. Le retrait est essayé à blanc à la validation de l'étape (`checkCleanable`).
- **Dessin dans une case de notes** : `read-pdf.ts` relève la zone de chaque tracé peint (courbes comprises) et de
  chaque image ; un tracé entièrement à l'intérieur d'une case de valeur du tableau (rentrée de 1,5 point : ni
  bordure, ni fond de case) fait refuser le dépôt, ligne et colonne nommées.
- **Bornes** : 40 images au plus, 4 niveaux de formulaires, décompression bornée (`safe-decode.ts`), lecture sous
  `withComputeLimit`. Un objet peint introuvable (« /Fantome Do ») fait refuser le modèle : rien n'est gardé faute
  d'avoir pu le lire.
- Tests : `tests/lib/bulletins-model/nothing-kept-without-consent.test.ts` (modèle vierge logo + photo, modèle rempli
  avec photo, objet image absent du PDF relu, dessin dans une case, fichier piégé) ;
  `tests/integration-db/bulletin-templates.test.ts` (validation exigée aussi pour un modèle vierge).

## Limites

- Lecture : bulletins manuscrits, photographiés de travers ou très dégradés ; en-têtes de colonnes fusionnés
  sur plusieurs niveaux ; case de valeur sous l'intitulé (la valeur est cherchée à droite, ou dans la case
  voisine d'un tableau). La personne corrige en glissant les cases ; rien n'est deviné en silence.
- Le texte dans un Form XObject n'est pas retiré : refus explicite.
- Modèle **image ou scan** : la page entière est une image ; les textes reconnus sont présentés, mais une photo
  ou un tampon inclus dans le scan ne sont pas repérés séparément (pas de détection d'images dans une image).
- Une image peinte par un motif (« pattern ») ou une police Type 3 n'est pas repérée.
- Un exemple rempli ne prouve que s'il est déposé avec le modèle.
- Une seule page est utilisée.
