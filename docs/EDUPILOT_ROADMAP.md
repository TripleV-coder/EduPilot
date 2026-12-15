# EduPilot — Feuille de route priorisée (phase 5)

> 2026-11-24. Efforts en jours d'un développeur. ✅ = fait dans ce lot (voir
> [`EDUPILOT_CHANGELOG.md`](EDUPILOT_CHANGELOG.md)).

## P0 — argent, fuites, livraison bloquée

| ID | Problème | Fichiers | Tests / acceptation | Effort | État |
|---|---|---|---|---|---|
| FIN-01 | Bourses ignorées sans échéancier, jamais recalculées, montant fixe déduit plusieurs fois | `lib/finance/scholarships.ts`, `online-payments.ts`, `expected-fees.ts`, `payment-notices.ts`, routes `scholarships`, `payment-plans`, dialogue | 13 unitaires + 10 sur base réelle (dont concurrence) ; dû identique partout | 2 | ✅ |
| QA-01 | CI `main` rouge (axe 4.14) | `EduTopBar.tsx` | 0 violation axe sur 6 pages ; test composant | 0,2 | ✅ (à pousser) |
| OPS-01 | CD jamais déployée : job Lighthouse sans serveur, `trivy-action@master` cassé, **étiquette d'image `sha-` jamais produite** (type=sha ignore `value`), références d'image en majuscules | `.github/workflows/ci-cd.yml`, `ci.yml` | Une exécution CD verte jusqu'au déploiement (vérifiable au prochain passage sur `main`) ; secrets `STAGING_DEPLOY_COMMAND` / `*_DATABASE_URL` requis | 0,5 | ✅ corrigé, à confirmer sur `main` |

## P1 — fiabilité du cœur et expérience

| ID | Problème | Fichiers | Dépendances | Acceptation | Effort |
|---|---|---|---|---|---|
| OFF-02 | Page hors ligne mensongère | `dashboard/offline/page.tsx` | — | Liste conforme à `cache-policy.ts` | ✅ |
| SEC-03 | Balayage IDOR à rejouer sur les routes récentes | `tenant-isolation-sweep.test.ts`, `fixtures/tenant-graph.ts` | — | Toute route `[id]` refuse une autre école | ✅ 20 routes ajoutées (98 balayées, 0 fuite) + test de complétude |
| FIN-04 | Encaissements absents de la comptabilité | `lib/accounting/payment-posting.ts`, `collection.ts`, `online-payments.ts`, `/api/accounting/sync-payments` | Scolarité = service de comptabilité (décision du 2026-11-24) ; comptes SYSCOHADA par défaut | Écriture par validation, contre-passation, remboursement ; soldes = débits − crédits ; rattrapage idempotent | ✅ |
| OFF-01 | Appel et notes hors ligne | `lib/offline/`, `use-offline-outbox`, pages appel et notes, `Evaluation.clientKey` | — | Coupure réseau simulée : aucune saisie perdue, refus présentés, aucun doublon | ✅ (page ouverte avant la coupure ; consultation hors ligne non couverte) |
| PERF-01 | Mobile mesuré le 2026-11-24 : première visite LCP 0,8 à 3,1 s (élèves, finance, appel, saisie au-dessus de 2,5 s) parce que la session puis les données partaient après le HTML. **30/11** : session fournie par le serveur, premier contenu de ces quatre pages rendu dans le HTML. Mesure 4G lente à refaire. | `SessionProvider`, `lib/perf/preload-screens.ts` | — | LCP < 2,5 s en première visite sur les 5 pages | code livré, mesure restante |
| FIN-03 / FIN-06 | Transitions de paiement implicites ; **validation manuelle d'un paiement en ligne possible (200)** | `lib/finance/payment-state.ts`, `finance/payments/[id]`, trigger `payments_no_return_to_pending` | — | Validation manuelle en ligne et retour à PENDING refusés, y compris en SQL direct | ✅ |

## P2 — différenciation

| ID | Sujet | Dépendances | Effort |
|---|---|---|---|
| FIN-02 | Journal des événements fournisseur | — | ✅ 2026-11-24 (`payment_provider_events`) |
| REC-01 | Reçus vérifiables par QR (page publique de vérification sans donnée personnelle) | — | ✅ 2026-11-30 |
| FIN-05 | Paiement de plusieurs enfants d'une même école en une transaction (répartition serveur, un verrou par élève et par frais, somme exacte) | FIN-02 | ✅ 2026-11-30 |
| INT-01a | Matricule EducMaster de l'élève (fiche, import, bulletin, unicité) | — | ✅ 2026-11-24 |
| INT-01b | Export des notes au gabarit EducMaster + import des listes | **Gabarit officiel** (à obtenir d'une école pilote ou du MESTFP) | 3-5 |
| BIZ-01 | Grille tarifaire publique + essai de 30 jours | — | ✅ 2026-11-30 (Essentiel / Fiabilité / Groupe ; `trialEndsAt`) |
| PIL-01 | 1 à 3 écoles pilotes avec indicateurs avant/après | Commercial | — |
| SEC-02 | Cumul de rôles borné par école | — | ✅ 2026-11-30 |

## P3 — expansion

IA (accélérer l'inférence ou proposer un serveur GPU mutualisé, avec mesure), API publique
documentée avec webhooks sortants, multi-pays (devises, calendriers). La facture normalisée
béninoise n'est plus une expansion : elle est obligatoire pour les écoles privées (INT-02).

## Lot du 2026-12-06 — bouclage des décisions du 2026-12-03 (§9ter, §9quater)

| ID | Sujet | État |
|---|---|---|
| REC-02 | Numérotation continue des reçus par école et par année (série AV pour les remboursements), isolée par école, numéro définitif | ✅ 2026-12-06 |
| PAY-01 | Paie béninoise automatique (CNSS, ITS par tranches, ORTB, VPS 2 % privé) avec taux réglables et écriture SYSCOHADA détaillée | ✅ 2026-12-06 (taux à confirmer par un comptable) |
| ACA-01 | Seuil d'exclusion proposée par cycle (arrêté 012/MESTFP) | ✅ 2026-12-06 (seuils à confirmer) |
| ACA-02 | Version de formule stockée avec chaque moyenne (DEF-018) | ✅ 2026-12-06 |
| HLT-01 | Dossier médical : lecture élève et parent, ouverture et contacts d'urgence par le parent | ✅ 2026-12-06 |
| ACC-01 | Échéances fiscales saisies par école (fin de la liste fixe) | ✅ 2026-12-06 |
| BUL-01 | Signature des bulletins de la classe, délégation par période, QR vérifiable, trois modèles | ✅ 2026-12-07 |
| AUTH-01 | Connexion par code SMS (parents et élèves), numéro vérifié obligatoire, durcie après revue de sécurité | ✅ 2026-12-07 (modèle WhatsApp « authentification » à faire approuver par Meta) |
| OFF-02 | Consultation hors connexion étendue (coffre chiffré, sans le médical, purge 7 jours) | ✅ 2026-12-07 |
| INT-02 | Facture normalisée e-MECeF (obligatoire pour les écoles privées) : raccordement codé, désactivé sans jeton DGI | ✅ codé 2026-12-07 ; 🔧 recette bloquée par l'accès DGI (format à confirmer, ADR-0015) |

## Lot phase 05 — manques secondaires (2026-12-13)

| Sujet | État |
|---|---|
| Orientation post-BAC : filière du supérieur enregistrable (11 filières), distincte des séries, réservée aux élèves de Terminale | ✅ 2026-12-13 (`HigherEducationTrack`, migration, validation et tests) |
| Historique des réclamations : écran *Notes › Historique* (changements journalisés, borné à l'école et aux matières de l'enseignant) | ✅ 2026-12-13 |
| Notifications par type et par canal (notes, absences, paiements, messages, informations) ; messages de sécurité jamais coupés | ✅ 2026-12-13 (`CommunicationPreference.mutedTopics`, réglages et filtres push/WhatsApp/SMS) |
| Événements : modifier et archiver ; type d'événement aligné sur la création | ✅ 2026-12-13 |
| Anciens élèves : modifier et retirer de l'annuaire par archivage (`archivedAt`), jamais d'effacement | ✅ 2026-12-13 |
| Cours : modules et leçons après création ; suppression d'un module refusée si une leçon a été suivie | ✅ 2026-12-13 |
| Import d'emploi du temps branché à l'écran d'import (une classe, heures vérifiées, matière inconnue signalée, tout ou rien) ; `import/preview` et `import/templates` retirés | ✅ 2026-12-13 (table `import_templates` conservée sans route) |
| Factures normalisées e-MECeF : liste *Finance › Factures normalisées* (à émettre, émises, refusées), relance manuelle | ✅ 2026-12-13 |
| Découpage « hybride » retiré des choix, données migrées vers trimestres/semestres | ✅ 2026-12-13 |
| Tables mortes (`subject_group_analyses`, `voice_campaign_translations`, `benchmark_*`) supprimées ; route doublon `subjects/categories` retirée | ✅ 2026-12-13 |
| 9 routes sans test | ✅ 2026-12-13 (6 nouveaux fichiers, 2 déjà présents) |
| Guide : « le premier visiteur devient administrateur » corrigé (jeton d'installation exigé) | ✅ 2026-12-13 |
| Autorisations parentales et contrats à signer | ✅ 2026-12-13 — le parent signe l'autorisation de l'inscription à l'événement (consentement = signature, pas une case) ; la direction rédige le contrat du personnel en texte libre, l'établissement et la personne le signent |

## Lot phases 06 à 10 — recette, démonstration, présentation, revue finale (2026-12-14 → 15)

| Sujet | État |
|---|---|
| Recette complète (9 rôles, 1440 et 390 px, LCP < 1,3 s en 4G lente simulée) | ✅ 2026-12-14 (`docs/reprise/etat/recette-06.md`) |
| Environnement de démonstration jetable (« École de démonstration EduPilot ») et 7 films | ✅ 2026-12-14/15 (phases 07 et 08) |
| Primaire et secondaire étanches jusqu'entre un site et ses annexes | ✅ 2026-12-15 |
| Dossier de présentation 1.1, diapositives, fiche, grille, déroulé, questions, kit de démo | ✅ 2026-12-15 (hors git, `docs/presentation/`) |
| Revue de code (high) : 12 défauts corrigés (historique des notes, contrats, opérateur, signatures parentales, événements, orientation, campagnes vocales, images du bulletin) | ✅ 2026-12-15 |
| Revue de sécurité : secrets de compte hors des réponses d'API, écriture du programme bornée à l'école active | ✅ 2026-12-15 |
| Élève sans adresse électronique (TD-031) | 🔴 À décider avant un pilote en collège |
| Écritures de direction bornées à l'école active dans toutes les routes (TD-034) | 🟡 Balayage à faire |
| SEC-04 tranche C (mode assistance tracé) | 🟡 À faire avant un second opérateur |

## Ordre conseillé des prochaines sessions

> **Remplacé le 2026-12-07 par [`PLAN_LANCEMENT_2026-12.md`](PLAN_LANCEMENT_2026-12.md)** : plan jour
> par jour (CI/CD au vert, serveur, recette, école pilote). La liste ci-dessous est conservée pour l'historique.

1. **Fusion dans `main`** du lot du 2026-12-06/07 (validation complète faite le 2026-12-07 : 4 815 tests unitaires, 1 046 d'intégration, build).
2. **SEC-04 — tranche B faite (2026-12-13)** : le SUPER_ADMIN n'entre plus dans les données d'une école (verrou central, exemptions retirées). Reste la tranche C : mode assistance tracé.
3. **INT-01b** : fournir le gabarit EducMaster (école pilote / MESTFP), puis brancher export notes + import listes. **INT-02** : obtenir l'accès e-MECeF de la DGI pour la recette (l'écran de suivi des factures est en place depuis le 2026-12-13).
4. Hors code produit : mesure PERF-01 (4G lente), confirmation OPS-01 sur `main`, commercial PIL-01.
