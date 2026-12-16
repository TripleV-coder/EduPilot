# 5. Bulletins, rangs et conseil de classe

---

## 5.1 Le bulletin : celui de votre école ✅

Le bulletin d'EduPilot **est le bulletin habituel de votre école**. Vous le déposez une seule fois ; ensuite, tous les bulletins sont produits sur ce modèle, avec le logo, « République du Bénin », le ministère et le nom de l'école tels que vous les avez.

### Ce que contient le bulletin
Rien d'autre que ceci :

| Où | Contenu |
|---|---|
| **L'élève** | nom et prénoms, classe, période, année scolaire, et le matricule si votre modèle a la case |
| **Une ligne par matière** (collège et lycée) | coefficient · moyenne des interrogations (MI) · devoir 1 · devoir 2 · moyenne de la matière |
| **Une ligne par matière** (primaire) | coefficient · moyenne de la matière (une note sur 20 par matière) |
| **En bas** | moyenne générale · rang dans la classe et effectif · **moyenne annuelle sur le dernier bulletin de l'année** |
| **Signature** | signature, cachet de l'école et code QR de vérification (bulletins signés) |

Ne figurent **jamais** sur le bulletin : les absences et retards, les incidents, la décision du conseil de classe, les appréciations, les moyennes de la classe, la plus faible et la plus forte moyenne, la période précédente.

### Obtenir un bulletin
Dans *Notes → Bulletins* : choisissez la classe, la période, puis un élève ou **toute la classe**, et cliquez **« Bulletin PDF »**. Le bulletin s'ouvre dans un nouvel onglet : on l'imprime ou on l'enregistre. Un bulletin de toute la classe est un seul document, un bulletin par page.

### Quand l'application refuse de produire un bulletin
Elle ne produit jamais un bulletin approximatif. Elle s'arrête et **explique** pourquoi, en nommant l'élève et la matière :
- une **note manque** (« Note manquante : Awa Dossou, Français, devoir 2 ») ;
- une **matière de la classe n'a pas de ligne** sur votre modèle ;
- une **case est introuvable** sur votre modèle (par exemple la moyenne générale) ;
- un **texte ne tient pas** dans sa case, même en réduisant la taille ;
- une matière a **plus de deux devoirs** (le bulletin n'a que deux colonnes de devoir) ;
- votre modèle **n'est pas encore prouvé** (voir 5.1 bis).

Une note « NC » n'est jamais remplacée par un zéro silencieux : elle bloque l'impression du bulletin tant que le professeur n'a pas tranché (chapitre 4).

### Bulletins des années passées ✅
Après le passage en classe supérieure, un transfert ou un départ, le bulletin d'une période passée reste **le même document** (même classe, mêmes notes, même rang). Son code QR, s'il a été signé, reste authentique.

### Tant que l'école n'a pas de modèle ✅
L'école reçoit un **bulletin standard simple**, avec exactement le même contenu. Il sert en attendant : déposez votre modèle dès que possible.

---

## 5.1 bis Déposer le modèle de son école ✅

Dans *Paramètres → Bulletin* :

1. **Déposez votre bulletin habituel** : un PDF (enregistré depuis Word ou Excel), une photo ou un scan. Il peut être **vierge ou déjà rempli**.
2. L'application **lit** le bulletin sur votre serveur (rien ne part ailleurs) : elle repère toute seule les colonnes (coefficient, MI, devoirs, moyenne), les lignes de matières, les cases nom, classe, période, année, matricule, moyenne générale, rang, effectif, moyenne annuelle, et la zone de signature. Les abréviations courantes sont comprises (PCT, SVT, HG, EPS, ECM, Maths…).
3. Elle vous montre **l'aperçu** : chaque information est marquée d'une couleur. Si une case n'est pas à la bonne place, **faites-la glisser** ; vous pouvez aussi la redimensionner, ajouter une case oubliée, ou changer le rôle d'une colonne.
4. Une **liste de contrôles** (vert, orange, rouge) dit ce qui est bon et ce qui reste à corriger.
5. Un **aperçu rempli avec un vrai élève de l'école** montre le résultat final.
6. Cliquez **« C'est bon »**. Le modèle est alors **prouvé** : les bulletins peuvent être produits.

### Un bulletin déjà rempli prouve le modèle tout seul ✅
Si votre fichier est un bulletin **déjà rempli** (d'un élève de l'école), l'application retrouve l'élève et la période, **recalcule** ses notes, et compare **chaque nombre**. Si tout concorde, le modèle est prouvé sans rien d'autre. S'il y a un écart, elle le dit précisément, par exemple : « Mathématiques, devoir 2 : 12 sur le bulletin, 13,5 dans l'application ». Le modèle reste alors **brouillon**.

### Les anciennes valeurs sont effacées ✅
Un bulletin déjà rempli est **nettoyé** avant d'être rempli de nouveau : seulement dans les cases de valeurs, jamais les bordures, les titres, le logo ni l'en-tête. Pour un PDF, l'ancien texte est **retiré du fichier** (il n'est pas seulement caché) : les notes d'un autre élève ne se retrouvent jamais dans un bulletin. Si un fichier ne permet pas ce nettoyage propre, l'application le refuse et explique : déposez un bulletin vierge ou un PDF exporté depuis Word ou Excel.

### Fichiers refusés au dépôt ✅
L'application refuse, en expliquant pourquoi :
- un PDF avec des **champs de formulaire ou des annotations** : enregistrez-le « à plat » (Imprimer, puis Enregistrer en PDF) ;
- un bulletin déjà rempli qui contient, **en dehors des cases de notes**, des textes qui ne font pas partie du bulletin (absences, appréciations, décision du conseil, moyennes de la classe, nom de l'élève d'exemple ailleurs que dans sa case) : l'application vous liste ces textes ; déposez un bulletin vierge ou retirez-les ;
- un fichier dont les anciennes valeurs ne peuvent pas être effacées proprement ;
- un modèle avec un **dessin dans une case de notes** (trait, forme ou image) : il resterait sous les notes ; l'application indique la ligne et la colonne, retirez-le et déposez de nouveau ;
- un fichier piégé ou démesuré (trop d'images, objets introuvables, contenu qui se décompresse en une taille énorme) : il est refusé sans gêner le reste de l'application.

### Étape « Textes et images du modèle » ✅
**Rien n'est gardé sans votre accord**, que votre bulletin soit vierge ou déjà rempli. Avant tout, l'application vous montre :
- **chaque texte** qu'elle ne reconnaît pas avec certitude, en dehors des cases de notes : l'en-tête de l'école (République, ministère, nom, devise, adresse), mais aussi par exemple « Né(e) le 12/03/2010 à Cotonou », « Parent : … Tél … », « Mention : Bien », « Rang 3 », « Absences : 3 » ;
- **chaque image** du bulletin (logo, photo, tampon, signature scannée), avec sa vignette.

Seuls les intitulés reconnus (Coef, Moyenne, Rang, Nom, Classe…) et les noms de matières de votre école ne vous sont pas demandés : ils font partie du modèle.

Pour chaque élément, vous choisissez **Garder** (il s'imprimera sur tous les bulletins) ou **Effacer** (il disparaît de tous les bulletins : il est retiré du fichier, pas caché sous un rectangle blanc).
- Ce qui ressemble à une information d'élève est **déjà coché « Effacer »** : un texte avec un chiffre ou une date, le nom de l'élève d'exemple, un texte qui suit un intitulé qui ne fait pas partie du bulletin (naissance, parent, téléphone, mention, absences, appréciation, rang, effectif…), une **photo d'identité** (petite image en portrait à hauteur des cases de l'élève), une image posée dans la **zone de signature** (l'application y met elle-même la signature, le cachet et le code de vérification de l'école).
- Le reste (en-tête de l'école, logo) est coché « Garder » : vérifiez quand même.
- Cliquez **« Valider ces choix »** : tant que ce n'est pas fait, le modèle ne peut pas être prouvé et aucun bulletin n'est produit. Si vous changez un choix ou déplacez une case, il faut valider de nouveau.
- Si vous **déplacez une case** d'un bulletin d'exemple, l'ancien emplacement de la valeur reste effacé : l'ancienne valeur ne peut jamais apparaître ailleurs.
- Un modèle déposé avant cette règle doit être **déposé de nouveau** pour être relu.

### Brouillon et prouvé ✅
- **Brouillon** : aucun bulletin n'est produit depuis ce modèle.
- **Prouvé** : par un bulletin d'exemple qui concorde, ou parce que vous avez vérifié l'aperçu et cliqué « C'est bon ».
- **Essai de production** : avant d'être prouvé, l'application écrit réellement un bulletin sur votre modèle pour chaque cycle couvert (avec un vrai élève de l'école, ou des notes d'essai s'il manque des notes) et le relit. Si une matière, une case ou un texte pose problème, « C'est bon » est refusé avec la raison.
- Une case ne peut pas être placée sur le texte du modèle (en-tête, intitulés), sur une autre case ni dans le tableau.
- Si vous **déplacez une case** après coup, le modèle redevient brouillon : il faut confirmer de nouveau.
- Un modèle déposé avant ces contrôles doit être **déposé de nouveau** (l'application le dit).
- Un PDF qui se décompresse en une taille démesurée est refusé.
- Limites : 12 modèles au plus par école, 10 dépôts par heure, 120 élèves au plus pour un PDF de classe.

### Un modèle par cycle, par niveau, par série ✅
Le primaire, le **premier cycle** (collège, 6ᵉ à 3ᵉ) et le **second cycle** (lycée, 2nde à Tle) ont chacun leur bulletin. Au dépôt, vous indiquez les classes couvertes : **tout un cycle**, **certains niveaux** (6ᵉ, 5ᵉ…), ou **une série du lycée** (C, D, A1…) si l'école a un bulletin par série.
- Le choix **le plus précis l'emporte** : série, puis niveau, puis cycle.
- Deux modèles ne peuvent pas couvrir le même niveau au même degré de précision : l'application refuse et vous dit lequel gêne.
- Un modèle ne sert **jamais** à la fois au primaire et au secondaire. Collège et lycée ne partagent un modèle que si vous le demandez expressément.
- L'écran **Classes couvertes** liste chaque niveau (et série) avec son modèle, ou « pas encore de modèle → bulletin standard ».
- Au primaire, la ligne de matière ne contient que le coefficient et la moyenne : le modèle du primaire n'a pas besoin des colonnes MI et devoirs.

### Plusieurs modèles, archivage ✅
Vous pouvez déposer plusieurs modèles (primaire, collège, lycée…). **Archiver** un modèle le retire de l'usage sans rien effacer.

### Déposer sa signature et le cachet ✅
Toujours dans *Paramètres → Bulletin*, le chef d'établissement dépose **une seule fois** l'image de sa signature et celle du cachet de l'école (PNG, JPEG ou WebP, 1 Mo au plus). Ils s'impriment, avec le code QR, dans la zone de signature repérée sur votre modèle, seulement sur les bulletins **signés**.

### Signer les bulletins de la classe ✅
1. Le conseil de classe doit d'abord être **validé** pour la période. Tant qu'il ne l'est pas, la signature est refusée.
2. Dans *Notes → Bulletins*, après avoir choisi la classe et la période, le bouton **« Signer les bulletins de la classe »** signe d'un coup tous les bulletins de la classe.
3. Chaque bulletin signé porte la signature, le cachet et un **code QR**. Quiconque scanne ce code (sans compte) voit si le bulletin est **authentique**, **modifié depuis la signature** ou **remplacé**. Cette page n'affiche **aucune information sur l'élève** : seulement l'établissement, la classe, la période, la fonction du signataire et la date.

### Si une note change après la signature ✅
Le bulletin est signalé « modifié depuis la signature » et son code QR cesse d'être valide. Le bouton propose de **signer de nouveau** les bulletins concernés. L'ancienne signature est **conservée dans l'historique**, marquée comme remplacée : rien n'est effacé. La signature couvre **exactement ce qui est imprimé et le modèle utilisé** : changer une appréciation, la vie scolaire ou la décision du conseil (qui ne sont plus sur le bulletin) ne l'invalide pas ; changer de modèle ou déplacer une case, si. Les bulletins signés **avant** ce changement restent « signés » tant que leurs notes ne changent pas (rien n'est effacé).

### Qui peut signer : la délégation ✅
- Le **chef d'établissement** (directeur ou administrateur de l'école) signe sans formalité.
- Un **censeur ou un directeur des études** ne signe que si le chef d'établissement le lui a **accordé expressément, pour une période précise**, dans *Paramètres → Bulletin → Délégation de signature*. Pour une autre période, la signature lui reste refusée.
- Le chef d'établissement peut **retirer** la délégation à tout moment. La liste garde la trace de qui a reçu la délégation, de qui l'a accordée, quand, et pour quelle période.
- Chaque dépôt de modèle, confirmation, archivage, signature et délégation est enregistré dans le journal d'audit de l'école.

### Ce qui est encore limité 🔧
- Les bulletins photographiés de travers, très abîmés, ou dont les intitulés sont manuscrits sont mal lus : dites-le à l'application en glissant les cases, ou déposez un PDF.
- Un bulletin d'exemple ne prouve le modèle que s'il est déposé en même temps que lui.
- Le bulletin n'a que deux colonnes de devoir : une matière avec trois devoirs ou plus est refusée tant que le calcul de l'école n'est pas adapté.

---

## 5.2 Les rangs ✅

| Rang | Sur quoi | Quand |
|---|---|---|
| **Rang de classe** | moyenne générale de la **période** | sur chaque bulletin de période |
| **Rang annuel** | moyenne **annuelle** | sur le dernier bulletin de l'année |
| **Rang de promotion** (option) | même moyenne, mais parmi **tous les élèves du même niveau** (toutes les 3ᵉ, par exemple) | si l'école l'active |

- **Ex aequo** : deux élèves qui ont la même moyenne affichée ont le **même rang**, et le rang suivant est sauté (deux 5ᵉ, puis un 7ᵉ).
- **Effectif affiché** (« 12ᵉ sur 45 ») : élèves **inscrits et actifs** dans la classe. Un élève qui **abandonne** n'est plus compté.
- Un élève sans aucune moyenne n'a pas de rang.
- ✅ Le rang de promotion s'active dans *Paramètres → Règles de l'établissement*.

---

## 5.3 Mentions et appréciations ✅

Le barème officiel retenu :

| Moyenne | Mention |
|---|---|
| 18 et plus | Excellent |
| de 16 à moins de 18 | Très bien |
| de 14 à moins de 16 | Bien |
| de 12 à moins de 14 | Assez bien |
| de 10 à moins de 12 | Passable |
| moins de 10 | **Échec** |

Toute moyenne a exactement une mention : il n'y a pas de « trou » entre deux tranches. La mention se lit sur la moyenne affichée (arrondie au centième).

---

## 5.4 Le conseil de classe

On l'ouvre dans *Notes → Conseils de classe*, pour une classe et une période.

### Ce qu'il présente ✅
- La liste des élèves classés par moyenne, avec leur **rang**, leur moyenne générale, leur nombre d'incidents de la période et le nombre de notes NC.
- Une **décision proposée** pour chaque élève (voir ci-dessous).
- Un **statut** :
  - « À saisir » : aucune note ;
  - « En discussion » : matières incomplètes, ou décision d'avertissement ;
  - « Validé ».
- Des **chiffres de classe** : moyenne de la classe, médiane, part des élèves à 14 et plus, part des élèves sous 10, nombre de tableaux d'honneur, d'encouragements et d'avertissements.
- Les **participants** attendus (professeur principal et enseignants de la classe) et la date du prochain conseil prévu au calendrier.

### Les décisions proposées (seuils réglables par l'école) ✅

| Décision | Condition par défaut |
|---|---|
| **Avertissement conduite** | 3 incidents ou plus dans la période (prime sur tout le reste) |
| **Tableau d'honneur** | moyenne générale de 16 ou plus |
| **Encouragements** | moyenne générale de 14 ou plus |
| **Avertissement travail** | moyenne générale inférieure à 10 |
| Aucune | entre 10 et 14 |

L'école règle ces seuils dans la configuration académique, avec deux contrôles : le seuil du tableau d'honneur ne peut pas être inférieur à celui des encouragements, et celui des encouragements doit dépasser celui de l'avertissement. Les décisions sont des **propositions** : c'est le conseil qui décide.

### Valider le conseil
- ✅ La **direction** valide le conseil d'une classe pour une période. Cette validation :
  1. **fige les notes** de la période. Une note ne peut plus être modifiée que par une **réclamation** (chapitre 6) ;
  2. **gèle les coefficients** appliqués à la période ;
  3. est **définitive** et tracée (qui, quand).
- ✅ Sur l'écran du conseil de classe, le bouton **« Valider le conseil »** (visible de la direction) demande une confirmation, puis affiche « Conseil validé · notes figées ».
- ✅ Les **règles de calcul** en vigueur sont gelées en même temps que les coefficients.
- ✅ Le verrouillage s'applique partout : saisie des notes, modification ou suppression d'une note isolée, création d'une évaluation, évaluation de compétence.

---

## 5.5 Ce que voient les familles

- Le parent et l'élève consultent les bulletins dans *Mes notes* ou *Notes de mes enfants*, et peuvent ouvrir le bulletin officiel.
- *Mes notes* affiche les notes, les moyennes par matière et la moyenne générale. Pour « Toute l'année », c'est la moyenne des périodes déjà évaluées.
