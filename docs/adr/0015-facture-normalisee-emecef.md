# ADR-0015 : Facture normalisée e-MECeF (DGI), raccordement par école, désactivé sans jeton

**Statut** : Accepté (décision du propriétaire, §9quater, 2026-12-07)

## Contexte

Depuis la circulaire du Directeur général des impôts du 10 juin 2021 (CGI
art. 162 bis et 1084-40), les écoles privées délivrent une **facture
normalisée** (MECeF / e-MECeF) pour tout paiement de frais d'inscription ou de
scolarité. Le reçu numéroté d'EduPilot est une pièce de caisse interne : il ne
la remplace pas. Aucune école n'a encore d'accès DGI, et la documentation
officielle n'a pas pu être consultée lors de l'écriture (aucun accès réseau à
`api.impots.bj` ni à `developer.impots.bj`).

## Décision

Coder le raccordement d'après les sources secondaires, **désactivé tant
qu'aucun jeton n'est saisi**, et le recetter avec le premier accès DGI réel.

- **Par école** (même principe que le compte FedaPay, ADR-0011) : table
  `emecef_settings` (IFU, groupe de taxation, jeton). Le jeton est chiffré
  AES-256-GCM avec la clé des comptes marchands (`PAYMENT_SECRETS_KEY` ou clé
  dérivée du secret maître), lié à l'école et au raccordement : recopié dans la
  ligne d'une autre école, il ne se déchiffre pas. Jamais renvoyé par l'API,
  journalisé ni audité (4 derniers caractères seulement). RLS forcée.
  Réglage réservé à l'administrateur et à la direction de l'école ; le
  super-administrateur n'y a pas accès.
- **Demande de facture posée par la base** : un déclencheur sur `payments`
  (`payments_emecef_request`) écrit, dans la transaction qui valide le
  paiement (VERIFIED ou RECONCILED, quelle que soit la route), une ligne
  `emecef_invoices` « à émettre » et une tâche `emecef.issue`, seulement si
  l'école a un raccordement actif (activé, jeton non expiré). Il n'appelle
  jamais la DGI : l'encaissement n'est jamais bloqué. Les paiements antérieurs
  au jeton ne sont pas facturés rétroactivement.
- **Une facture par paiement** : `paymentId` unique ; verrou d'émission de
  5 minutes ; création et confirmation en deux étapes, l'identifiant DGI est
  enregistré entre les deux (la reprise confirme, elle ne recrée pas) ; une
  facture confirmée est immuable et non supprimable (garde-fou en base).
- **Remboursement** : facture d'avoir (FA) qui référence le code de la facture
  d'origine, émise seulement après confirmation de celle-ci. Sans facture
  d'origine, ligne `NOT_APPLICABLE` visible.
- **Relances** : la file `BackgroundJob` (attente croissante, 5 essais) ; jeton
  refusé = arrêt des essais automatiques (message visible) ; refus de la DGI =
  `REJECTED`, relance manuelle ; balayage quotidien des factures restées à
  émettre. La comptabilité les voit et les relance dans
  Paramètres › Facture normalisée.
- **Reçu PDF** : code MECeF/DGI, NIM, compteurs, date et QR de la DGI quand la
  facture est confirmée, sinon « Facture normalisée à émettre ».
- Tout est isolé dans `src/lib/finance/emecef/adapter.ts` : aucun autre fichier
  ne connaît la forme des échanges avec la DGI.

## Ce qui n'est PAS confirmé (à confirmer à la recette)

Rien de ce qui suit n'a été lu dans la documentation officielle :

1. Adresse de base `https://developer.impots.bj/sygmef-emcf/api` (surchargeable
   par `EMECEF_API_BASE_URL`, https et `impots.bj` seulement) ; existence d'un
   environnement de test distinct.
2. Authentification par jeton JWT en en-tête `Authorization: Bearer`.
3. Chemins : `POST /invoice`, `PUT /invoice/{uid}/confirm`,
   `GET /info/status` (test du jeton).
4. Corps de création : `ifu`, `type` (FV/FA), `items[{name, price, quantity,
   taxGroup}]`, `operator.name`, `payment[{name, amount}]`, `reference` (avoir) ;
   noms des modes de paiement (ESPECES, MOBILEMONEY, VIREMENT, CHEQUES, AUTRE).
5. Réponses : `uid` à la création ; `codeMECeFDGI`, `nim`, `counters`,
   `dateTime`, `qrCode` à la confirmation ; champs de message d'erreur.
6. Groupes de taxation A à F et celui qui s'applique à la scolarité : choisi
   par l'école, sans valeur par défaut.
7. Client : aucun nom de client n'est envoyé (champ optionnel supposé).
   L'obligation de nommer le client sur la facture d'une école reste à vérifier.
8. Avoir : montant positif et `reference` = code MECeF d'origine (supposé) ;
   annulation d'une facture non implémentée.
9. Durée de validité du jeton : seule la date `exp` standard d'un JWT est lue
   si elle existe.
10. Pas de facture e-MECeF par lot ni de rattrapage des paiements antérieurs au
    jeton : à décider avec le propriétaire.

Si la documentation contredit un point, la correction se limite à
`adapter.ts` (et à ses tests).

## Conséquences

- Aucun appel à la DGI sans jeton saisi par l'école ; les tests simulent
  toujours `fetch`.
- Une école qui active le raccordement avant la recette court le risque de
  factures refusées : elles restent visibles et relançables.
- Le message « Facture normalisée à émettre » du reçu s'affiche aussi pour une
  école sans raccordement : le reçu EduPilot ne dispense pas de la facture
  normalisée.
