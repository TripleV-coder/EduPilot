# Conformité aux textes béninois — vérification du 2026-12-06

> Objet : confronter les règles déjà codées et le plan de bouclage aux textes du
> Bénin. Méthode : recherches sur des sources publiques (DGI, presse, guides de
> paie). **Aucun texte officiel n'a pu être lu en entier** : les points marqués
> « à confirmer » doivent l'être par un expert-comptable béninois, la DGI, la
> CNSS ou le MESTFP avant d'être tenus pour acquis.

## 1. Écarts majeurs

### 1.1 Facture normalisée obligatoire pour les écoles privées 🔴

- **Texte** : circulaire du Directeur général des impôts du 10 juin 2021,
  fondée sur les articles 162 bis et 1084-40 du Code général des impôts.
  Les établissements privés (maternelle, primaire, secondaire, université)
  délivrent une **facture normalisée** (MECeF ou e-MECeF) pour tout paiement de
  frais d'inscription, de scolarité ou de formation, quel que soit leur régime
  fiscal.
- **État d'EduPilot** : le reçu porte un numéro continu interne et un QR
  vérifiable par EduPilot. Ce reçu est une **pièce de caisse interne**. Il ne
  remplace pas la facture normalisée, qui porte le code et le QR de la DGI.
- **Conséquence** : une école privée qui n'utilise que le reçu EduPilot n'est
  pas en règle.
- **À faire** : raccordement à l'API e-MECeF, avec un jeton par école (même
  principe que le compte FedaPay par école, ADR-0011). Il faut un accès
  développeur délivré par la DGI ; la documentation officielle n'a pas pu être
  lue. En attendant, le guide utilisateur doit dire clairement que le reçu
  EduPilot ne dispense pas de la facture normalisée.

### 1.2 Paie : VPS à 2 % pour l'enseignement privé 🔴

- Le taux général du versement patronal sur salaires est de 4 %. Il est
  **réduit à 2 % pour les établissements d'enseignement privé**. Il est assis
  sur la même base que l'ITS (brut arrondi au millier inférieur) et reste une
  charge de l'employeur.
- **Correction du plan** : préremplir **2 %** pour une école privée (4 % reste
  disponible en réglage).

### 1.3 Paie : redevance ORTB 🟠

- Sources récentes : **1 000 F** ajoutés à l'ITS du salaire de **mars**,
  **3 000 F** ajoutés à celui de **juin**. Les salariés de la première tranche
  (≤ 60 000 F) en sont dispensés en juin. Un ancien document de la DGI parle de
  4 000 F : ancienne règle probable.
- **Correction du plan** : l'ORTB n'est pas un forfait mensuel. Elle s'applique
  par mois de paie, montants réglables. À confirmer.

## 2. Paie : valeurs à préremplir (toutes réglables, à confirmer)

| Élément | Valeur relevée | Fiabilité |
|---|---|---|
| ITS (CGI art. 125, barème mensuel par tranches) | 0 % ≤ 60 000 ; 10 % 60 001–150 000 ; 15 % 150 001–250 000 ; 19 % 250 001–500 000 ; 30 % au-delà | Plusieurs sources concordantes, inchangé depuis la loi de finances 2022 |
| Base de l'ITS | Brut arrondi au millier inférieur ; déduction ou non de la CNSS salariale : **sources en désaccord** | À confirmer |
| CNSS salarié (pension) | 3,6 % | Concordant |
| CNSS employeur | 6,4 % pension + 9 % prestations familiales + 1 à 4 % risques professionnels | Source secondaire |
| Plafond CNSS | 600 000 F selon une source, aucun selon une autre | À confirmer |
| VPS | 4 % (2 % enseignement privé) | Concordant |
| ORTB | 1 000 F en mars, 3 000 F en juin | À confirmer |

Le calcul doit être **tranche par tranche** (erreur fréquente : taux unique).

## 3. Échéances fiscales et sociales

La liste fixe affichée par la page Comptabilité (TVA mai, acompte IS, CNSS
« 30 mai », patente) n'a pas de source et ne correspond à aucune école. Aucune
date officielle du mois n'a pu être confirmée (ITS et VPS : le 10 du mois
suivant selon une source sur le VPS). Décision du propriétaire du 2026-12-06 :
échéances **réglables par école**, rien par défaut.

## 4. Notes, passage, bulletins

| Règle codée | Texte relevé | Constat |
|---|---|---|
| Moyenne de matière (MI + D1 + D2) ÷ 3 | Presse : M = (MEPE + NPS1 + NPS2) ÷ 3, ou ÷ 4 avec un 3ᵉ devoir (article 10 d'un arrêté non identifié) | Conforme pour 2 devoirs. **Le cas d'un 3ᵉ devoir surveillé (÷ 4)** est à vérifier dans le moteur |
| Référence « arrêté MESTFP 2020 » | Un **règlement pédagogique** de l'enseignement secondaire général a été publié le 2 octobre 2024 | Texte plus récent que celui cité : à lire et à confronter |
| Passage : seuil unique (10/20) + rachat | Arrêté n° 012/MESTFP du 7 février 2020 : passage à 10/20, **redoublement entre 6,50 et 10**, en dessous **exclusion** (presse : 6,50 et 7,50 selon le cycle) | **Manque** : aucune décision « exclusion » ni seuil bas réglable |
| Bulletin retenu si impayé : désactivé par défaut | Instructions ministérielles (2025) : interdiction de renvoyer un élève ou de retenir ses dossiers d'examen pour impayé ; une décision de la Cour constitutionnelle (DCC24-007) porte sur le renvoi dans le privé | Défaut OFF cohérent. L'option payante doit rester sans effet sur les évaluations et les dossiers d'examen |
| Gratuité des filles | Annoncée pour le secondaire public à la rentrée 2026-2027 | **Non gérée** : à prévoir pour les écoles publiques (bourse automatique ou frais à zéro) |
| Frais non homologués | Note du ministère du 30 octobre 2026 (public) : seuls les frais homologués | **Manque** : aucune notion de frais homologué |

## 5. Données personnelles (Code du numérique, loi 2017-20 révisée par la loi 2020-35)

- Les données de santé sont des données sensibles : l'accès parent (lecture et
  saisie, décision du 2026-12-06) doit rester borné à ses propres enfants,
  tracé, et absent du cache hors ligne (décision du 2026-12-06).
- Les articles précis sur les mineurs et le consentement parental n'ont pas pu
  être cités : à faire relire dans le dossier APDP (`APDP_DOSSIER.md`).
- L'IA 100 % locale et le refus des services hors du Bénin (ADR-0012) restent
  cohérents avec l'article 391 cité dans le registre.

## Sources

- [Bénin Web TV — écoles privées et factures normalisées](https://beninwebtv.com/benin-ecoles-et-universites-privees-sommees-de-delivrer-des-factures-normalisees/)
- [Banouto — facture normalisée obligatoire dans les écoles privées](https://www.banouto.bj/article/economie/20210610-benin-la-facture-normalisee-devenue-obligatoire-dans-les-ecoles-et-universites-privees)
- [DGI — manuel de facturation e-MECeF](https://api.impots.bj/media/62b9cd08db7f0_MANUEL%20DE%20FACTURATION%20E-MECEF.pdf)
- [Africa Paie RH — ITS Bénin](https://africapaierh.com/juridique/benin/impot-sur-salaire/)
- [Yoon — fiscalité des entreprises au Bénin](https://www.yoon.africa/guide-pratique/fiscalite-entreprises-benin)
- [Africarrières — charges employeur](https://africarrieres.com/benin/fr/guide/employeur-entreprise/charges-employeur)
- [Paienova — simulateur salaire Bénin](https://www.paienova.com/outils/simulateur-salaire-benin)
- [eRegulations Bénin — impôts sur salaires](https://benin.eregulations.org/media/formulaire%20imp%C3%B4t%20sur%20salaire.pdf)
- [Eduactions — réformes, seuils 6,50 et 7,50](https://eduactions.bj/presse/reformes-dans-lenseignement-secondaire-general-technique-et-professionnel-les-apprenants-ayant-moins-de-650-et-750-de-moyenne-exclus-du-systeme)
- [Bénin Web TV — arrêté passage et redoublement 2020](https://archives.beninwebtv.bj/2020/02/benin-nouvel-arrete-sur-les-conditions-de-passage-et-de-redoublement-dans-les-ceg/)
- [Africaho — règlement pédagogique 2024](https://africaho.bj/article/benin-le-reglement-pedagogique-des-etablissements-publics-et-prives-fixe/)
- [La Nouvelle Tribune — contrôles des frais scolaires, novembre 2026](https://lanouvelletribune.info/2026/11/benin-le-gouvernement-annonce-des-controles-inopines-pour-mettre-fin-aux-frais-scolaires-illegaux/)
- [Cour constitutionnelle — DCC24-007](https://courconstitutionnelle.bj/files/decisions/DCC24-007_11_janvier_2024.pdf)
- [AllAfrica — gratuité pour les filles dans le secondaire](https://fr.allafrica.com/stories/202609150143.html)
- [SGG — loi 2017-20 Code du numérique](https://sgg.gouv.bj/doc/loi-2017-20/download)
