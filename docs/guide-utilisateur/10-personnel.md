# 10. Personnel : présence, congés, paie

Module « Ressources humaines et paie » (à activer dans les modules).

---

## 10.1 Présence du personnel ✅
*Présence du personnel* : pointage quotidien de chaque membre du personnel.

| Statut | Signification |
|---|---|
| Présent | — |
| En retard | — |
| Absent | — |
| En congé | — |

Un récapitulatif par personne compte les jours de chaque statut.

## 10.2 Congés ✅
*Congés* : chacun dépose ses demandes, la direction les valide.
- **Types** : maladie, congé annuel, maternité ou paternité, exceptionnel (événement familial…), sans solde.
- **États** : en attente, accepté, refusé, annulé.
- La date de fin ne peut pas précéder la date de début.
- Le nombre de jours compte **tous les jours du calendrier**, premier et dernier jour inclus. Exemple : du lundi au vendredi = 5 jours ; du vendredi au lundi = 4 jours, week-end compris.

## 10.3 Paie ✅
*Paie* : on saisit pour chaque agent, chaque mois, le **salaire de base**, les **primes** et les **retenues** (avance, prêt…). EduPilot **calcule le reste** selon les règles béninoises :

| Élément | Calcul |
|---|---|
| Salaire brut | base + primes |
| CNSS, part salariale | 3,6 % du brut (plafond mensuel si l'école en règle un) |
| Impôt sur le salaire (ITS) | barème mensuel **par tranches** : 0 % jusqu'à 60 000 F, 10 % jusqu'à 150 000, 15 % jusqu'à 250 000, 19 % jusqu'à 500 000, 30 % au-delà. Base : le brut arrondi au millier inférieur (ou le brut moins la CNSS salariale, si l'école le choisit) |
| Redevance ORTB | 1 000 F sur le salaire de **mars**, 3 000 F sur celui de **juin** (pas en juin si la base est d'au plus 60 000 F) |
| **Net à payer** | brut − CNSS salariale − ITS − ORTB − retenues saisies (jamais sous 0) |
| Charges de l'employeur | CNSS pension 6,4 %, prestations familiales 9 %, risques professionnels 1 % (de 1 à 4 % selon l'activité) |
| Versement patronal (VPS) | **2 %** pour une école privée, 4 % sinon |

- **Tous les taux sont réglables** par l'école (bouton *Régler* sur la page Paie). Ce sont les valeurs relevées en décembre 2026 : **faites-les confirmer par votre comptable**.
- Les taux utilisés sont **figés sur chaque fiche** : changer un taux ne modifie pas une fiche déjà calculée.
- Le bulletin de paie détaille chaque ligne, ainsi que le **coût total pour l'employeur**.
- À la validation, l'écriture comptable est **détaillée** : salaires (66100), charges sociales (66400), VPS (64100), net dû (42200), CNSS (43100), impôts retenus (44700) et retenues (42100).

| Étape | Effet |
|---|---|
| **Brouillon** | la fiche est modifiable |
| **Validée** | l'écriture comptable détaillée est créée automatiquement, en partie double (voir ci-dessus) ; une fiche établie avant le calcul automatique garde l'écriture d'origine, au montant net |
| **Payée** | le salaire est versé |

Le bulletin de paie peut ensuite être édité.

## 10.4 Contrats du personnel ✅ (module « Signature électronique » à activer)
*Personnel → Contrats* : la direction **rédige** un contrat en texte libre (titre, fonctions, durée, rémunération, clauses), pour un membre du personnel de son école. La personne reçoit une notification et retrouve le contrat dans le même écran.
- **Deux signatures** : le membre du personnel signe son contrat, la direction signe pour l'établissement (tracé ou nom saisi). Chacun ne signe qu'une fois ; le texte signé est scellé par une empreinte.
- Le contrat n'est indiqué « Signé » que lorsque **la personne concernée et un membre de la direction** l'ont signé ; deux signatures de la direction ne suffisent pas.
- Chaque personne ne voit **que ses propres contrats** ; la direction voit tous les contrats de l'école et l'état des signatures.
- Un contrat signé n'est jamais effacé par l'application.

## 10.5 Points sensibles encore ouverts 🔧
- Les taux de paie préremplis viennent de sources publiques non officielles : **à confirmer** par un comptable (base de l'ITS, plafond CNSS, montants ORTB).
- Les primes sont toutes soumises à la CNSS et à l'ITS : une prime exonérée doit pour l'instant être saisie en dehors de la fiche.
- Les congés comptent les jours du calendrier et non les jours ouvrés : à confirmer par l'établissement.
