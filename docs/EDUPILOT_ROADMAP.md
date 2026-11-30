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
documentée avec webhooks sortants, multi-pays (devises, calendriers), facture électronique
normalisée (marché ivoirien, cf. Lakoli).

## Ordre conseillé des prochaines sessions

1. Pousser QA-01 et réparer la CD (OPS-01).
2. SEC-03, puis FIN-03 et FIN-02 (petits, sûrs, renforcent la promesse n° 1).
3. FIN-04 dès que le plan de comptes est validé.
4. OFF-01.
5. PERF-01 : code livré le 2026-11-30 (premier contenu dans le HTML). Reste la mesure 4G lente. REC-01 et FIN-05 livrés le même jour (migration `batchReference` à appliquer).
