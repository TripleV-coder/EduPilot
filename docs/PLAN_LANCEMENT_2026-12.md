# Plan de lancement — 7 jours (du 8 au 14 décembre 2026)

> Établi le 2026-12-07 à partir d'un état **mesuré** ce jour-là (voir §1). But : à la fin du
> jour 7, EduPilot tourne en production sur un serveur, la CI/CD GitHub est verte, et une
> première école pilote l'utilise.
>
> Deux colonnes de travail se déroulent **en parallèle** :
> - **Code** : ce que fait l'assistant (Claude) dans le dépôt.
> - **Vous** : comptes, achats, contacts extérieurs. Certaines démarches ont des délais : elles
>   commencent **dès le jour 0**, sinon elles bloqueront les jours 3 à 7.
>
> Règle : on ne passe pas au jour suivant tant que les **critères de sortie** du jour ne sont pas
> tous cochés. Si un jour déborde, on décale ; on ne saute pas une étape.

---

## 1. Point de départ mesuré (2026-12-07)

| Élément | État |
|---|---|
| Types, lint, 4 893 tests unitaires, `npm audit` | ✅ verts en local |
| **CD (déploiement)** sur GitHub | 🔴 **0 réussite sur 65 exécutions**, jamais déployé |
| **CI** sur GitHub | 🔴 23 réussites sur 100 ; rouge sur la PR #46 |
| **PR Validation** sur GitHub | 🔴 23 échecs sur 30 |
| Commits non poussés | 18 (tout le bulletin sur modèle de l'école) |
| Serveur, domaine, secrets de déploiement | ❌ aucun |
| Recette FedaPay réelle (sandbox) | ❌ jamais faite (pas de clés) |
| École pilote | ❌ aucune |

### Pourquoi tout est rouge sur GitHub (causes vérifiées une par une)

| # | Workflow | Cause exacte | Correctif (jour) |
|---|---|---|---|
| C1 | PR Validation › *Semantic PR title* | Le titre de la PR #46 (« Reçus numérotés… ») n'a pas de préfixe `feat:` ; les PR Dependabot ont un sujet « **B**ump… » en majuscule, refusé par la règle « minuscule » | J1 |
| C2 | PR Validation › *PR size guardrail* | PR #46 = **27 129 lignes** pour un plafond de 1 500 ; le label `size/exception` existe mais n'a pas été posé | J1 |
| C3 | PR Validation (`pull_request_target`) | `startup_failure` : le workflow est déclenché deux fois (`pull_request` **et** `pull_request_target`) ; le second est inutile et risqué | J1 |
| C4 | CI › *E2E démarrage à vide* | **53 erreurs React #418** (rendu serveur ≠ rendu navigateur) sur `/dashboard`, `/analytics`, `root-control/*` pour les rôles admin d'école, enseignant, parent. Apparu après la fusion du 24/11 (suspect : la session fournie par le serveur, PERF-01 du 30/11) | J1 |
| C5 | CI › *Quality Gate* | Échoue seulement parce que C4 échoue | J1 |
| C6 | CD › *Docker Build & Push* (24/11) | Panne passagère de GitHub Packages (503), jamais relancée ; aucune nouvelle tentative automatique | J3 |
| C7 | CD › *Deploy* | **Aucun secret ni variable** (`STAGING_DEPLOY_KEY`, `STAGING_DEPLOY_COMMAND`, `STAGING_URL`…), aucun environnement GitHub, **aucun serveur** | J0 (vous) + J3 |
| C8 | CD › conception | Le CD lance `prisma migrate deploy` **depuis GitHub** : il faudrait exposer la base sur Internet. Or l'image migre déjà la base à son démarrage (`scripts/server/docker-entrypoint.sh`). Le serveur, lui, construit l'image sur place (`install.sh`) au lieu d'utiliser celle du CD : les deux modèles ne se parlent pas | J3 |
| C9 | CD « skipped » (34 fois) | Normal : le CD ne part que si la CI de `main` est verte. Disparaît avec C4 | — |
| C10 | `main` sans protection de branche | Rien n'empêche de fusionner une PR rouge, d'où l'accumulation | J2 |

---

## 2. Jour 0 — aujourd'hui ou demain matin (Vous, ≈ 2 h)

Démarches **à délai** à lancer immédiatement. Rien de code.

| # | Action | Où | Délai typique | Débloque |
|---|---|---|---|---|
| V1 | Commander un **VPS** 4 vCPU / 8 Go / Ubuntu 24.04 à **votre vrai nom** | Contabo « Cloud VPS » ou OVH « VPS-1 » (≈ 5 €/mois) | 1 h à 1 j (vérification d'identité possible) | J3 |
| V2 | Acheter un **nom de domaine** et prévoir deux sous-domaines : `app.` (production) et `recette.` | Registraire au choix (≈ 10 €/an) | immédiat | J3 |
| V3 | Créer **deux comptes FedaPay sandbox** (école A et école B) et noter clé `sk_sandbox_…` + secret de webhook de chacun | dashboard FedaPay | immédiat | J4 |
| V4 | Soumettre à Meta le **modèle WhatsApp « authentification »** (code de connexion) | WhatsApp Manager | 1 à 2 j | J4 |
| V5 | Réserver un fournisseur **SMS** (secours) et un **SMTP** (e-mails) et noter les identifiants | au choix | immédiat | J4 |
| V6 | Contacter **1 à 3 écoles pilotes** : rendez-vous le jour 7, demander **leur bulletin vierge (PDF)**, leur liste d'élèves (Excel) et, si possible, le **gabarit EducMaster** | téléphone / visite | — | J6, J7 |
| V7 | Envoyer à un **comptable** la liste des taux de paie à confirmer (`docs/conformite/TEXTES_BENIN_2026-12-06.md` §2) | e-mail | quelques jours | après lancement |
| V8 | Déposer la **déclaration APDP** (brouillon prêt : `docs/conformite/APDP_DOSSIER.md`) | APDP | semaines | à déposer avant J7 |
| V9 | Écrire à la **DGI** pour l'accès développeur e-MECeF | DGI | semaines | après lancement |

**Critère de sortie J0** : V1, V2, V3 faits ou commandés ; V4, V6, V8 envoyés.

---

## 3. Jour 1 — Remettre la CI GitHub au vert

**Code**

1. **PR Validation** (`.github/workflows/pr-validation.yml`) :
   - retirer le déclencheur `pull_request_target` (C3) ;
   - titre sémantique : ignorer les PR étiquetées `dependencies` (option `ignoreLabels` de
     l'action) pour que Dependabot ne soit plus refusé pour « Bump » (C1) ;
   - `.github/dependabot.yml` : préfixe `chore` + `include: scope` pour ne plus produire
     `chore(deps)(deps)`.
2. Renommer la PR #46 en `feat: reçus numérotés, paie, bulletins sur le modèle de l'école, connexion par code, hors-ligne` et lui poser le label **`size/exception`** (C1, C2). Découper 27 000 lignes déjà relues n'apporte plus rien ; la règle reste pour les suivantes.
3. **Erreur React #418** (C4) :
   - la reproduire en local avec la version de production (`npm run build`, puis le scénario
     `e2e/fresh-install/fresh-install.spec.ts`) ;
   - trouver la cause par bissection sur les commits du 24/11 au 06/12 ;
   - corriger, et ajouter un test qui échoue si une page renvoie une erreur d'hydratation.
4. Relancer en local : types, lint, tests unitaires, **tests d'intégration sur base réelle**,
   build, E2E « démarrage à vide ».
5. **Pousser** les 18 commits + les correctifs ; suivre la CI de la PR #46.

**Critères de sortie J1**
- [ ] PR #46 : **toutes** les vérifications vertes (CI, Lighthouse, PR Validation).
- [x] 0 erreur #418 sur les 155 pages × 3 rôles du scénario « démarrage à vide ». *(phases 01, 04 et 06 : 157 pages × 3 rôles sans anomalie)*

---

## 4. Jour 2 — Fusion dans `main` et dernier manque du bulletin

**Code**

1. Fusionner la PR #46 → la CI de `main` doit être verte.
2. Traiter la PR Dependabot #45 (fusion si verte, sinon fermeture motivée).
3. **Protéger `main`** (C10) : fusion seulement par PR, CI + PR Validation obligatoires.
4. Coder la décision **« Rien gardé sans accord »** (DECISIONS §9quinquies, notée au 2026-12-08) :
   aujourd'hui seul le texte d'un bulletin d'exemple **rempli** est présenté à l'école. Il faut :
   - présenter aussi les **images** (logo, photo, tampon) avec « garder / effacer », pré-cochées
     « effacer » si elles ressemblent à une photo d'identité ;
   - appliquer l'étape aux modèles **vierges** aussi ;
   - « effacer » retire réellement l'élément du fichier ; un dessin dans une case fait refuser le modèle ;
   - tests unitaires + intégration ; guide `05-bulletins-et-conseils.md` mis à jour.
5. Supprimer les 6 copies de travail d'agents et la branche `wip` (vérifié le 07/12 : aucun travail perdu).

**Critères de sortie J2**
- [ ] `main` vert, protégé ; aucune PR ouverte en rouge.
- [x] Un modèle vierge avec un logo et une photo passe par l'étape « garder / effacer ». *(phase 03)*

---

## 5. Jour 3 — Serveur et déploiement automatique (CD vert)

**Vous** (≈ 1 h, avec l'assistant en guidage pas à pas) : DNS de `app.` et `recette.` vers le VPS,
accès SSH par clé, exécution de `deploy/contabo/install.sh` (guide : `docs/DEPLOIEMENT_VPS.md`).

**Code** — réaligner le CD sur le serveur réel (C6, C7, C8) :
1. Le CD construit l'image **une fois** sur GitHub (GHCR), avec **3 tentatives** en cas de panne passagère.
2. Le déploiement se fait **par SSH** sur le VPS : `docker compose pull` puis `up -d` sur l'image
   `sha-<commit>` ; la surcouche `deploy/contabo/docker-compose.prod.yml` utilise cette image au
   lieu de construire sur place.
3. **Supprimer** l'étape `prisma migrate deploy` lancée depuis GitHub : les migrations restent
   faites par le conteneur au démarrage (la base n'est jamais exposée).
4. Test de santé `/api/health` après déploiement, **retour automatique** à l'image précédente si
   le test échoue.
5. Créer les environnements GitHub `staging` (= `recette.`) et `production` (= `app.`, avec
   approbation manuelle) et y saisir : `SSH_HOST`, `SSH_USER`, `SSH_KEY`, `STAGING_URL` /
   `PRODUCTION_URL`. **Vous** collez les valeurs ; l'assistant ne les voit pas.
6. Sauvegarde automatique nuitière de la base (`scripts/backup/postgres-backup.sh`, restauration : `postgres-restore.sh`) + **essai de restauration** sur
   une base jetable.

**Critères de sortie J3**
- [ ] Une exécution **CD verte** de bout en bout jusqu'à `recette.` (première réussite de l'historique).
- [ ] `https://recette.<domaine>/api/health` répond 200 en HTTPS.
- [ ] Une sauvegarde restaurée avec succès.

---

## 6. Jour 4 — Recette des intégrations réelles sur `recette.`

Procédure déjà écrite : `docs/recette-fedapay-sandbox.md`.

1. **Installation** par le jeton d'installation (premier super-administrateur), puis deux écoles A et B.
2. **FedaPay sandbox** sur chaque école (clés de V3) : paiement réussi, refusé, annulé, abandonné,
   webhook rejoué, paiement groupé de deux enfants, remboursement, reçu QR. Vérifier qu'**aucune
   donnée ni aucun argent** ne passe de A à B.
3. Noter les codes d'erreur FedaPay qui garantissent « aucune transaction créée » (réserve TD-025).
4. **WhatsApp** (si V4 approuvé), **SMS**, **e-mail**, **notifications web** : un envoi réel de chaque.
5. Connexion par **code SMS** d'un parent.

**Critères de sortie J4**
- [ ] Tous les scénarios FedaPay conformes, résultats consignés dans `docs/recette-fedapay-sandbox.md`.
- [ ] Un message reçu sur un vrai téléphone par chaque canal configuré.

---

## 7. Jour 5 — Fermer les manques de code restants

| # | Sujet | Critère |
|---|---|---|
| 0a | 🔴 **Abonnement de l'école** : rien ne fait passer une école de « essai » à « active » ni ne prolonge l'essai (`subscriptionStatus` n'est écrit qu'à la création, `root/schools` PATCH ne connaît que `planId` et `isActive`). Au 31e jour, tout le personnel est bloqué en écriture, sans recours | Console root : activer, prolonger l'essai, suspendre ; tracé au journal ; test |
| 0b | 🔴 **Créer un échéancier** : `POST /api/payment-plans` (2 à 12 tranches) n'est appelé par aucun écran | Bouton « Échelonner » sur le dossier financier de l'élève ; test |
| 0c | 🔴 **Cours en ligne** : la création d'un cours n'inscrit pas les élèves et aucun écran n'appelle `/api/courses/[id]/enroll` ; « terminer une leçon » répond 403 « Vous devez être inscrit » à tout élève | Inscription automatique des élèves de la classe ; test |
| 0d | 🟠 **Menu de la direction** : ni *Enseignants* ni *Classes* (absents aussi du catalogue des services) | Entrées ajoutées ; test du menu |
| 0e | 🟠 **Page RH enseignants** : façade « Module en préparation », « Calcul à brancher », bouton désactivé en dur et noms de tables affichés, alors que congés et paie existent (`staff/leaves`, `staff/payroll`) | Page branchée sur les vraies données ou cartes retirées |
| 0f | 🟠 **Bourses** : ni modification ni annulation à l'écran (l'API `PATCH`/`DELETE` existe) | Annuler / modifier avec recalcul de l'échéancier ; test |
| 0g | 🟠 **Vacances de l'école** : l'écran les liste seulement ; aucune création, modification ni suppression | Gestion complète à l'écran |
| 1 | **SEC-04 tranche B** : retirer les exemptions du SUPER_ADMIN aux contrôles d'école sur **l'argent, les notes et les dossiers d'élèves** d'abord (invariant n° 1 des décisions) | Balayage d'isolation : le SUPER_ADMIN reçoit un refus sur les données d'une école sans mode assistance |
| 2 | Orientation : choix **post-BAC** (FAST, EPAC, ENS…) enregistrables | Enregistrement accepté, test |
| 3 | Écran d'**historique des réclamations** (les données existent) | Écran + test |
| 4 | **Notifications par type** (aujourd'hui tout ou rien par appareil, TD-029) | Réglage par type, test |
| 5 | Tests des **9 routes** jamais testées (dont `payments/initiate-batch`, `finance/reminders`) | 9 fichiers de test verts |
| 6 | TD-026 : routes sans écran → décision « brancher ou retirer » appliquée | Plus aucune route orpheline |
| 7 | Guide : retirer « le premier visiteur devient administrateur » (faux : un jeton est exigé) | Guide à jour |

Ce qui reste de SEC-04 (le mode assistance tracé, tranche C) passe la semaine suivante, **avant
qu'un second opérateur que vous-même n'ait le rôle SUPER_ADMIN**.

**Critères de sortie J5** : chaque ligne cochée, CI verte, déployé automatiquement sur `recette.`.

---

## 8. Jour 6 — Recette complète par rôle et décision « on lance / on ne lance pas »

Sur `recette.`, avec les **vraies données de l'école pilote** (V6) dans une école d'essai :

1. Parcours complet : création de l'année et des périodes → classes → import des élèves → enseignants
   → appel → notes (y compris **hors connexion**) → conseil → **bulletin sur le modèle de l'école
   pilote** (preuve du modèle) → signature → frais, échéancier, paiement sandbox → espace parent.
2. Chaque rôle (9) ouvre son accueil et ses pages principales, **sur téléphone (390 px)** et sur ordinateur.
3. **PERF-01** : mesure en 4G lente sur les 5 pages clés, objectif LCP < 2,5 s.
4. Balayage sécurité : `npm audit`, en-têtes, scan d'isolation, accès anonymes refusés.

### Grille « Go / No-Go » (tout doit être ✅)
- [ ] CI et CD verts sur `main` ; protection de branche active.
- [ ] Recette FedaPay conforme ; isolation A/B prouvée.
- [ ] Bulletin de l'école pilote produit sur son modèle, chiffres vérifiés à la main sur 3 élèves.
- [ ] Sauvegarde nuitière + restauration prouvées.
- [ ] Aucune erreur dans le journal du serveur pendant le parcours complet.
- [ ] Déclaration APDP déposée (V8).

---

## 9. Jour 7 — Mise en production et première école

1. Déploiement `production` (approbation manuelle) sur `app.<domaine>` ; installation par jeton.
2. Création de l'école pilote ; **essai de 30 jours** actif.
3. Paiement en ligne : **désactivé** tant que l'école n'a pas saisi **ses** clés FedaPay **réelles**
   dans *Paramètres › Paiement en ligne* (compte marchand de l'école, ADR-0011) ; encaissement au
   guichet disponible dès le premier jour.
4. Accompagnement sur place : directeur, secrétariat, comptable, 2 enseignants ; remise du guide
   (`docs/guide-utilisateur/`).
5. Surveillance la première semaine : journal d'erreurs interne, sauvegardes, temps de réponse ;
   indicateurs avant/après (PIL-01) relevés dès le premier jour.

**Critère de sortie J7** : l'école pilote a fait un appel, saisi des notes et encaissé un frais réel.

---

## 10. Ce qu'une semaine ne peut pas fermer (et pourquoi ce n'est pas bloquant)

| Sujet | Dépend de | Effet au lancement |
|---|---|---|
| Export des notes au **gabarit EducMaster** (INT-01b) | Gabarit officiel (école pilote ou MESTFP) | Le matricule est déjà géré ; l'export se code en 3 à 5 j dès réception du gabarit |
| **Facture normalisée e-MECeF** (INT-02) | Accès développeur DGI | Le reçu EduPilot reste une pièce de caisse ; l'école garde sa facturation normalisée actuelle jusqu'à la recette |
| **Taux de paie** et seuils d'exclusion | Comptable, établissement | Valeurs officielles préremplies et modifiables ; à valider avant la première paie |
| Manques secondaires relevés le 2026-12-07 : modifier/supprimer un événement ou un ancien élève, modifier un cours après création (modules et leçons), import d'emploi du temps, écran des factures e-MECeF émises, autorisations parentales et contrats à signer, choix « hybride » à retirer, tables mortes (`CommunicationPreference`, `SubjectGroupAnalysis`, `VoiceCampaignTranslation`, `Benchmark*`), route doublon `/api/subjects/categories` | — (≈ 5 j) | Contournables pendant le pilote ; à fermer en semaine 2 |
| **SEC-04 tranche C** (mode assistance tracé) | — (≈ 2 j) | Semaine 2 ; tant qu'elle n'est pas faite, vous restez le seul SUPER_ADMIN |
| Couverture `src/lib` de 55 % à 60 % | — | Qualité interne, sans effet pour l'école |

---

## 10 bis. Point au 2026-12-15 (fin de la reprise, phases 00 à 10)

| Jour | Côté code | Reste (actions humaines) |
|---|---|---|
| J1 | ✅ Erreur #418 corrigée et protégée par `e2e/hydration.spec.ts` | Pousser la branche, vérifier la CI GitHub |
| J2 | ✅ PR #46 fusionnée (2026-12-13) ; bulletin « rien gardé sans accord » | Ouvrir la PR des 42 commits suivants ; protéger `main` |
| J3 | ✅ CD : migrations avec la version de Prisma verrouillée | Serveur, domaine, secrets GitHub, première exécution CD verte, restauration d'une sauvegarde |
| J4 | — | Recette FedaPay en mode test, WhatsApp/SMS sur vrai téléphone |
| J5 | ✅ 0a à 0g, SEC-04 tranche B, post-BAC, historique, notifications par type, 9 routes testées, TD-026, guide | SEC-04 tranche C (mode assistance) |
| J6 | ✅ Recette complète par rôle (phase 06), revue finale (phase 10) | Grille Go / No-Go : tout ce qui dépend du serveur et de la recette réelle |
| J7 | — | Mise en production, école pilote, déclaration APDP |

Le détail, les notes sur 100 et l'ordre des actions humaines sont dans `docs/reprise/RAPPORT_FINAL.md`.

## 11. Suivi

Cocher chaque critère dans ce fichier au fil de la semaine et faire **un commit par jour**
(`docs(lancement): jour N`). Toute décision nouvelle va dans `docs/DECISIONS.md`.
