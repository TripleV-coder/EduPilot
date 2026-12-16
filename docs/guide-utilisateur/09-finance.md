# 9. Argent : frais, paiements, bourses, comptabilité

**Règle de base ✅** : tous les montants sont en **francs CFA entiers**. Le franc CFA n'a pas de centimes : l'application refuse tout montant avec des centimes, ainsi que tout montant nul, négatif ou illisible.

---

## 9.1 Les frais ✅
*Finance → Configuration des frais* : scolarité, inscription et autres lignes tarifaires. Pour chaque frais :
- nom ;
- montant ;
- année scolaire ;
- niveau concerné (facultatif) ;
- date limite ;
- obligatoire ou non.

Un frais déjà payé par au moins une famille **ne peut pas être supprimé** : il est seulement désactivé, pour garder l'historique.

## 9.2 Encaisser un paiement ✅
*Finance → Nouvel encaissement* : élève, frais, montant, mode de paiement :
- espèces ;
- Mobile Money MTN ;
- Mobile Money Moov ;
- virement bancaire ;
- chèque ;
- autre.

- Le montant ne peut pas dépasser le **reste à payer** de ce frais.
- Chaque paiement reçoit une **référence**.
- Un **reçu** en PDF peut être téléchargé.
- Numéro de reçu ✅ : chaque paiement reçoit un **numéro de reçu continu** au moment où il est validé, par école et par année scolaire, par exemple `2026-2027/000123`. Les remboursements ont leur propre série, par exemple `AV-2026-2027/000004`. Un numéro n'est jamais réutilisé ni modifié, même si le paiement est annulé ensuite. Un paiement encore en attente (Mobile Money non confirmé) n'a pas encore de numéro.
- 🔧 Facture normalisée : le reçu d'EduPilot est une pièce de caisse de l'école. Il **ne remplace pas la facture normalisée** de la DGI (MECeF ou e-MECeF), obligatoire pour les écoles privées depuis juin 2021 sur les frais d'inscription et de scolarité. EduPilot sait maintenant la demander à la DGI, **mais seulement si l'école a saisi son jeton** (Paramètres › Facture normalisée, réservé à l'administrateur et à la direction : numéro IFU de l'école, jeton remis par la DGI, groupe de taxation à choisir avec votre comptable). Tant qu'aucun jeton n'est saisi, rien n'est envoyé à la DGI et l'école émet la facture normalisée avec son propre outil. Ce raccordement n'a pas encore été essayé avec la vraie DGI : il passe en ✅ après un premier essai réel.
  - Une fois le jeton saisi, chaque paiement validé donne lieu à une facture normalisée, et chaque remboursement à une facture d'avoir. Les paiements validés avant la saisie du jeton ne sont pas facturés après coup.
  - Si la DGI ne répond pas, **l'encaissement n'est jamais bloqué** : la facture reste « à émettre » et EduPilot réessaie seul. La comptabilité voit **toutes** les factures normalisées dans *Finance › Factures normalisées* (à traiter, émises, refusées ; code MECeF, numéro de reçu, dernière erreur) et relance à la main une facture à émettre ou refusée ; si le jeton est refusé ou expiré, un message l'indique et il faut saisir le nouveau jeton.
  - Un paiement n'a jamais deux factures normalisées. Le reçu PDF affiche le code de la DGI, le numéro de machine (NIM) et le code QR de la DGI quand la facture est confirmée ; sinon il porte la mention « Facture normalisée à émettre ».
- Un reçu **confirmé** porte un **code QR**. La page ouverte en le scannant indique l'établissement, le frais, le montant, la date et la référence. Elle n'indique **ni le nom, ni la classe, ni le matricule, ni le téléphone** de l'élève.

Un paiement passe par ces états :

| État | Signification |
|---|---|
| En attente | paiement en ligne lancé, pas encore confirmé |
| Validé | l'argent est reçu |
| Rapproché | rapproché d'un relevé bancaire |
| Annulé | le paiement n'a pas abouti |
| Expiré · à rapprocher | demande de paiement en ligne jamais transmise au fournisseur : rien n'a été prélevé, à rapprocher si besoin |

## 9.3 Payer en ligne par Mobile Money ✅
Le parent paie depuis *Paiements* (*Scolarité et paiements*).
- **Un seul enfant** : sa situation s'affiche directement. **Plusieurs enfants** : on choisit l'enfant ; chacun garde son école, ses frais et son reste à payer. Les montants de deux écoles ne sont jamais additionnés.
- **Plusieurs enfants dans la même école**, chacun avec un reste payable : on peut tout régler en **un seul** paiement Mobile Money. L'application recalcule chaque solde et répartit la somme, un montant par enfant et par frais. L'argent arrive sur le compte de cette école seulement. Un enfant d'une autre école se règle à part.
- Pour chaque frais de l'année : montant, déjà payé (confirmé), en attente de confirmation, reste à payer, et les **échéances** s'il existe un échéancier. Seuls les frais qui concernent l'enfant apparaissent : son année, son niveau, et les frais facultatifs auxquels il est inscrit.
- Trois façons de payer, selon ce qui existe vraiment :
  - **la prochaine échéance** (seulement la plus ancienne non réglée, si un échéancier existe) ;
  - **tout le solde** ;
  - **un autre montant**, en francs CFA entiers, sans dépasser ce qui est payable maintenant.
  Pour l'échéance et le solde, c'est l'application qui calcule le montant au moment du paiement, pas l'écran.
- Le paiement se fait chez **FedaPay** (MTN, Moov, Celtiis), **sur le compte de l'école de l'enfant**. Chaque école a son propre compte : l'argent ne passe jamais par le compte d'une autre école ni par un compte commun. Si l'école n'a pas de compte actif, le paiement en ligne est indiqué **indisponible** et le parent règle à l'économat.
- Un paiement **en attente réserve son montant**, quel que soit son âge : on ne peut pas payer deux fois la même somme. Tant qu'il attend, seul un « autre montant » reste possible, dans la limite de ce qui n'est pas réservé.
- Deux demandes envoyées **en même temps** (double clic, deux onglets, deux téléphones) ne créent jamais deux paiements pour la même somme.
- Si le fournisseur ne répond pas clairement au lancement, le paiement reste **en vérification** : ne pas le relancer, il sera vérifié automatiquement.
- **Au retour de FedaPay**, la page affiche l'état **enregistré par l'école**, jamais celui annoncé par le navigateur : confirmé, en attente, en vérification ou non abouti. Elle se met à jour seule pendant quelques minutes, puis sur demande. Le paiement reste visible dans l'historique de l'enfant (bouton *Suivre*).
- La confirmation du fournisseur est **vérifiée** : authenticité (secret du compte de l'école), **montant exact** et **devise (franc CFA)**. Sinon rien n'est validé et le paiement est marqué « À rapprocher ». Une confirmation n'est comptée qu'**une fois**.
- **Au bout de 24 h sans réponse**, la maintenance quotidienne interroge le fournisseur avec le compte de l'école : payé au bon montant → validé ; échec → annulé ; incertain → reste en attente ; au-delà de 48 h, l'école est alertée.
- **Sans attendre**, le comptable ou l'administration de l'école peut ouvrir *Finance › Rapprochement* et cliquer sur **Interroger le fournisseur** devant un paiement en ligne en attente, en indiquant un motif (par exemple : la famille présente un débit sur son téléphone). Les règles sont les mêmes : validé seulement si le fournisseur confirme le bon montant, annulé seulement s'il déclare un échec définitif, sinon rien ne change et le montant reste réservé. Le motif, l'auteur et la réponse sont conservés sur le paiement et dans le journal. Il n'existe **aucun moyen de libérer un montant sans réponse du fournisseur**. Un paiement pour lequel le fournisseur n'a jamais donné de numéro de transaction ne peut pas être interrogé : il faut alors vérifier dans l'espace FedaPay de l'école.
- Un paiement en ligne **ne se valide jamais à la main** : seule la confirmation du fournisseur (ou « Interroger le fournisseur ») le valide. Aucun paiement ne peut non plus revenir « en attente ».
- Les paiements ne se font **jamais hors connexion**.
- Le **reçu** PDF n'existe que pour un paiement **confirmé** (validé ou rapproché) ; il ne montre pas les notes internes de l'école.
- Le **remboursement** d'un paiement en ligne se rend depuis l'espace FedaPay de l'école, puis s'enregistre dans EduPilot (voir 9.8 bis) pour que le reste à payer soit juste.

## 9.4 Plans de paiement (échéancier) ✅
Un frais peut être payé en **2 à 12 mensualités**.
- Pour le créer : fiche de l'élève, onglet *Finances*, bouton **Échelonner** sur la ligne du frais (direction et comptabilité). On choisit le nombre d'échéances et la date de la première ; l'aperçu montre chaque échéance avant de valider. Un seul échéancier en cours par élève et par frais.
- Les **bourses actives** de l'élève sont déduites avant le découpage (voir 9.6 : elles restent à jour ensuite).
- Le total est découpé en **mensualités entières dont la somme tombe juste**. Par exemple, 100 000 FCFA en 3 donne 33 334 + 33 333 + 33 333.
- Les échéances tombent le même jour chaque mois. Si ce jour n'existe pas dans le mois, l'échéance tombe le **dernier jour** du mois (le 31 janvier est suivi du 28 ou 29 février, pas du 3 mars).
- Le plan est soldé quand toutes les mensualités sont payées.

## 9.5 Relances automatiques ✅
Pour chaque échéance, la famille reçoit au plus une relance par étape :

| Étape | Quand |
|---|---|
| À venir | dans les **7 jours** avant l'échéance |
| Aujourd'hui | le jour de l'échéance |
| En retard | de 1 à 30 jours après |
| Retard critique | plus de **30 jours** après |

Une échéance non payée passe automatiquement « en retard ». Les jours sont comptés de manière identique, quel que soit le serveur.

## 9.6 Bourses et aides ✅
*Bourses & aides scolaires* : une bourse est soit un **montant**, soit un **pourcentage** (de 1 à 100 %), jamais les deux, avec une date de début et, au besoin, une date de fin.
- Types : mérite, sur critères sociaux, sportive, partielle, totale, autre.
- **Frais concernés** : c'est l'école qui choisit, bourse par bourse. Par défaut, **tous les frais obligatoires** de l'élève ; on peut aussi cocher seulement certains frais (par exemple la cantine seule).
- **La bourse vaut pour l'année entière**, même accordée en cours d'année : elle s'applique au montant annuel du frais, sans calcul au prorata.
- Le **reste à payer change tout de suite partout** : espace parent, guichet, relances, avis de paiement. Il n'y a rien à refaire.
- **Échéancier déjà en cours** : la réduction est retirée des échéances **en partant de la dernière**. Les échéances déjà payées ne bougent pas, et une échéance ramenée à 0 est annulée. Si la bourse est retirée, le montant revient sur la dernière échéance.
- Un **montant fixe** (par exemple 20 000 F) n'est déduit **qu'une fois**, réparti sur les frais concernés en commençant par l'échéance la plus proche.
- **Trop-perçu** : si la famille a déjà payé plus que ce qu'elle doit après la bourse, la direction et la comptabilité reçoivent une alerte avec le montant **à rembourser**. Le remboursement se fait ensuite comme au 9.8 bis. Aucun paiement n'est effacé.
- La famille est prévenue de l'attribution.
- Plusieurs bourses actives s'additionnent. Le reste à payer ne descend jamais sous 0.
- **Retirer une bourse** la **désactive** : elle n'est jamais effacée et reste visible dans l'historique de l'élève. La famille est prévenue et le reste à payer est recalculé aussitôt. Une bourse désactivée peut être réactivée.
- Dans *Bourses & aides scolaires*, la direction **modifie** (nom, montant ou pourcentage, fin, notes), **annule** ou **réactive** une bourse depuis la ligne de l'élève. Un **motif est obligatoire** à chaque fois ; il est inscrit au journal avec l'auteur et la date. La comptabilité consulte la liste sans pouvoir la changer.

## 9.7 Avis de paiement ✅
*Finance → Avis de paiement* : pour un frais et un niveau, l'application calcule le **reste à payer** de chaque élève (son échéancier, ou le montant du frais moins ses bourses, moins ses paiements validés) et prépare les avis à remettre aux familles.

## 9.8 Rapprochement, rapports, exports ✅
- *Réconciliation bancaire* : associer les virements reçus aux paiements des élèves.
- *Rapports financiers* : revenus, impayés, prévisions.
- *Export financier* : extractions pour la comptabilité. Les contenus dangereux pour un tableur sont neutralisés.
- ✅ **Les paiements de scolarité arrivent seuls dans la comptabilité** : chaque paiement validé crée son écriture (caisse, banque ou Mobile Money selon le moyen de paiement, face au compte « Scolarité »). Une annulation crée l'écriture inverse, un remboursement aussi ; aucune écriture n'est effacée. Pour les paiements enregistrés avant cette automatisation, le comptable clique une fois sur **Rattraper les paiements** dans *Comptabilité* ; un second clic n'ajoute rien.

## 9.8 bis Rembourser un paiement ✅
Pour un départ d'élève, un trop-perçu, une activité annulée…
- Qui : le **comptable** ou la **direction**.
- Où : *Finance › Derniers paiements* → bouton **Rembourser** sur un paiement validé.
- On saisit le **montant** (tout ou partie, en FCFA entiers), le **mode** (espèces, Mobile Money, virement, chèque…), le **motif** (obligatoire) et, si on l'a, une référence.
- Le remboursement apparaît en **négatif** sur le compte de l'élève : le **reste à payer** et les **échéances** sont recalculés aussitôt (une échéance déjà soldée peut redevenir due).
- On ne peut jamais rembourser plus que ce qui a été payé, même en plusieurs fois.
- La famille et l'élève reçoivent une notification avec le montant et le motif ; la ligne figure dans leur historique, sans reçu de paiement.
- Chaque remboursement est inscrit au journal d'audit.
- Un paiement remboursé ne peut plus être annulé ni réduit en dessous du montant remboursé. Pour corriger une erreur, on annule d'abord le remboursement.
- Paiement en ligne : l'argent se rend depuis l'espace du fournisseur ; EduPilot en garde la trace.

## 9.9 Cagnottes ✅
*Cagnottes & pots communs* : sortie scolaire, fournitures partagées, cadeau collectif.
- 100 % transparent, sans frais.
- Les contributions vont de 1 à 100 000 000 FCFA (entiers).
- Les contributeurs apparaissent par leurs initiales.
- Une cagnotte peut être ouverte, clôturée ou annulée.
- **Une contribution déclarée par une famille est « en attente »** : elle n'entre pas dans le total collecté tant que l'école n'a pas vérifié la somme.
  - La famille remet l'argent au secrétariat, ou paie par Mobile Money et indique la référence.
  - Le **comptable** ou la **direction** ouvre la cagnotte : la carte *À valider* liste chaque déclaration avec le nom de la famille, la référence et le montant.
  - *Somme reçue* : la contribution est comptée, le journal public l'affiche comme reçue, la famille est prévenue.
  - *Rejeter* : un motif est obligatoire (par exemple « aucune somme reçue à ce nom ») ; la famille le reçoit dans sa notification et le voit sur la cagnotte.
  - Quand le comptable encaisse lui-même au guichet pour une famille, la contribution est comptée tout de suite.
- Chaque décision est inscrite au journal d'audit (auteur, date, motif).

## 9.10 Portefeuille de l'école ✅
*Wallet école* : l'école **déclare ses comptes** (banque, MTN MoMo, Moov Money, Celtiis Cash, caisse, paiements en ligne) avec leur solde d'ouverture. Le solde affiché est **calculé**, jamais inventé :

> solde = solde d'ouverture + encaissements **validés** du canal depuis la déclaration du compte + mouvements saisis (entrées − sorties) − décaissements exécutés

- Plusieurs comptes d'un même canal : seul le plus ancien reçoit les encaissements, pour ne jamais les compter deux fois.
- Seuls les 4 derniers chiffres d'un numéro de compte sont gardés.
- Un compte qui a des mouvements saisis ou des décaissements ne se supprime pas (son historique reste consultable).
- 🔧 Aucune connexion directe aux banques ni aux opérateurs : les soldes réels des comptes peuvent différer (frais, virements faits hors EduPilot).

## 9.11 Comptabilité OHADA ✅
*Comptabilité OHADA* :
- tenue en **partie double** (SYSCOHADA) ;
- une écriture a au moins deux lignes, chacune au débit **ou** au crédit ;
- le total des débits doit **égaler** le total des crédits ;
- chaque montant est un nombre entier de francs, strictement positif.

**Échéances fiscales et sociales** ✅ : la page Comptabilité n'affiche que les échéances **saisies par l'école** (aucune par défaut, car elles dépendent de son régime auprès de la DGI et de la CNSS). Pour chacune : un libellé, un jour, et soit un mois précis (chaque année), soit « chaque mois ». La plus proche apparaît en premier, en rouge à 7 jours ou moins, en orange à 30 jours ou moins. Le directeur, l'administrateur et le comptable peuvent en ajouter ou en retirer.

## 9.12 Points sensibles réglés ✅
- ✅ Réglé : les reçus ont une **numérotation continue** par école et par année scolaire (voir plus haut).
- ✅ Réglé : un élève qui a des paiements ne peut plus être supprimé définitivement ; il est anonymisé et ses pièces comptables sont conservées (chapitre 15.6).
