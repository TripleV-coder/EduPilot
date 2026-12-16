# Registre de dette technique — EduPilot

> Mis à jour le **2026-12-15** (phase 10, revue finale) ; référence détaillée du **2026-09-18** conservée.
> Chiffres **mesurés** sur le dépôt, pas estimés.

## Méthode

- **Effort** : jours-homme
- **Impact** : 1 (cosmétique) → 5 (bloque la croissance)
- **Risque** : 1 (négligeable) → 5 (sécurité / intégrité des données)
- **Priorité** = Impact × Risque ÷ Effort

## Mesure du 2026-12-15 (phase 10)

| Indicateur | Valeur |
|---|---|
| Routes d'API | **359** ; hors `createApiHandler` : les 3 mêmes (`setup`, `auth/[...nextauth]`, `metrics`) |
| `tsc --noEmit`, `tsc -p tsconfig.scripts.json`, `eslint src` | 0 erreur (le contrôle des scripts échouait sur une machine neuve, masqué par un `.tsbuildinfo` périmé : corrigé) |
| Tests | 4 947 unitaires ; intégration sur base neuve (voir `docs/reprise/RAPPORT_FINAL.md`) ; E2E 96 passés, 15 ignorés |
| `npm audit --omit=dev` | 0 vulnérabilité (15 dans les dépendances de développement seulement) |
| Revue de code (high) + revue de sécurité | 12 + 2 constats confirmés, corrigés avec tests (TD-032 à TD-034) |

## Mesure du 2026-12-13 (phase 05)

| Indicateur | Valeur |
|---|---|
| Routes d'API | **358** |
| Routes via `createApiHandler` | **355 / 358** — hors enveloppe, légitimement : `/api/setup` (avant toute session), `/api/auth/[...nextauth]` (next-auth) et `/api/metrics` (jeton Bearer comparé en temps constant, sans donnée personnelle) |
| Routes qu'aucun test n'importe | **0** — les 9 de la mesure du 06/12 ont leur fichier (`staff`, `docs`, `modules`, `gamification/*`, `payments/initiate-batch`, `finance/reminders`, `calendar/holidays`, `root/integrations/test-whatsapp`) |
| `tsc --noEmit`, `eslint src` | 0 erreur |
| Tests « BUG » désactivés | **0** |

## Mesure du 2026-12-06 (branche feat/parcours-ux-mobile)

| Indicateur | Valeur |
|---|---|
| Routes d'API | **342** |
| Routes via `createApiHandler` | **339 / 342** — hors enveloppe, légitimement : `/api/setup` (avant toute session), `/api/auth/[...nextauth]` (next-auth) et `/api/metrics` (jeton Bearer comparé en temps constant, sans donnée personnelle) |
| Routes qu'aucun test n'importe | **9** : `staff`, `docs`, `modules`, `gamification/achievements`, `gamification/leaderboard`, `payments/initiate-batch`, `finance/reminders`, `calendar/holidays`, `root/integrations/test-whatsapp` (mesure par import, plus grossière que la couverture de lignes du 18/09) |
| `tsc --noEmit`, `eslint src` | 0 erreur |
| Tests « BUG » désactivés | **0** (les 5 du 05/12 sont réactivés ; les 2 défauts réels corrigés) |

Les totaux de tests et la couverture sont remesurés à la validation complète du lot (voir `EDUPILOT_ROADMAP.md`).

## État de référence mesuré (2026-09-18)

| Indicateur | Valeur |
|---|---|
| Routes d'API | 288 |
| Routes via `createApiHandler` | **286 / 288** (99,3 %) |
| `tsc --noEmit` | **0 erreur** (strict) |
| `eslint src` | **0 erreur** |
| `any` explicites | **0 en code de production** (2 occurrences : un commentaire pédagogique dans `error-message.ts`, un mock dans `tests/setup.ts`) |
| Tests unitaires et d'API | **2 959** (288 fichiers) |
| Tests d'intégration sur **vrai PostgreSQL** | **323** (51 fichiers) |
| Couverture `src/app/api/**` | lignes **71,2 %**, branches 59,1 %, fonctions 71,2 % — seuils 40/30/40 |
| Couverture `src/lib/**` | lignes **54,9 %**, branches 44,9 %, fonctions 53,5 % — seuils 40/32/38 |
| Couverture `src/components/**` (edu + messaging) | lignes **70,3 %**, branches 52,4 %, fonctions 55,3 % — seuils 50/40/35 |
| Ensemble du périmètre couvert | lignes 65,1 %, instructions 64,0 %, branches 53,2 %, fonctions 61,3 % |
| Routes d'API à **zéro** ligne couverte | **92 / 288** |

Les deux routes hors `createApiHandler` le sont légitimement : `/api/setup`
(création du premier compte, avant toute session) et
`/api/auth/[...nextauth]` (délégué à next-auth, enveloppé par la limite
d'échecs de connexion).

---

## Registre

| ID | Description | Effort | Impact | Risque | Priorité | Statut |
|----|-------------|--------|--------|--------|----------|--------|
| TD-001 | Second facteur non imposé hors `createApiHandler` | 1j | 5 | 5 | 25,0 | ✅ **Corrigé 2026-07-30** |
| TD-002 | Vérification TOTP sans plafond de tentatives | 0,5j | 4 | 5 | 40,0 | ✅ **Corrigé 2026-07-30** |
| TD-003 | Code 2FA erroné n'incrémente pas le verrouillage de compte | 0,5j | 4 | 4 | 32,0 | ✅ **Corrigé 2026-07-30** |
| TD-004 | Routes hors `createApiHandler` | 8j | 4 | 3 | 1,5 | ✅ **Corrigé 2026-08-03** (279/283) |
| TD-005 | Couverture tests des routes API encore faible | 10j | 4 | 3 | 1,2 | 🟡 En cours — **71,2 %** de lignes, seuils 40/30/40, mais **92 routes à zéro** |
| TD-006 | Seuils de couverture sous les cibles long terme | 6j | 3 | 2 | 1,0 | 🟡 Ouvert — cible `src/lib` 60/50/60, atteint 54,9/44,9/53,5 |
| TD-007 | Occurrences de `any` résiduelles | 3j | 2 | 2 | 1,3 | ✅ **Corrigé 2026-08-04** (0 explicite) |
| TD-008 | Logique OTP dupliquée `/mfa-setup` | 0,5j | 2 | 1 | 4,0 | ✅ **Corrigé** (`OtpInput` partagé) |
| TD-009 | Double rate-limit Edge + handler + CSP sur API | 0,5j | 4 | 2 | 16,0 | ✅ **Corrigé 2026-08-03** |
| TD-010 | Fake metrics SMS / WhatsApp / carte transport | 0,5j | 3 | 2 | 12,0 | ✅ **Corrigé 2026-08-03** |
| TD-011 | SMS non branché sur `CommunicationTemplate` | 1j | 3 | 2 | 6,0 | ✅ **Corrigé 2026-08-03** |
| TD-012 | Deux familles de primitives d'interface (`ui/` shadcn et `edu/` maison) | 15j | 3 | 1 | 0,2 | 🟡 Ouvert — **assumé**, à traiter par la refonte |
| TD-013 | Deux jeux de jetons de style décrivant la même charte | 4j | 2 | 1 | 0,5 | 🟡 Ouvert — **assumé**, à traiter par la refonte |
| TD-014 | 92 routes d'API sans aucun test unitaire (mesure de couverture du 18/09) | 8j | 3 | 3 | 1,1 | 🟡 Réduit — les 9 routes sans test du 06/12 ont un fichier depuis le 13/12 ; le stock mesuré par couverture reste à traiter |
| TD-015 | Accueil publique : 913 Ko de JS, animations au défilement (framer-motion) | 2j | 2 | 1 | 1,0 | ✅ **Corrigé 2026-11-06** (lot G : framer-motion retiré du projet, entrées CSS, une seule requête de chiffres) |
| TD-016 | Deux systèmes de notification (sonner + Radix toast) | 2j | 1 | 1 | 0,5 | ✅ **Corrigé 2026-11-06** (lot G : sonner seul, `useToast` adaptateur) |
| TD-017 | « Facturation en masse » sans modèle de données : la page envoie `{classLevelId, feeId, academicYearId}`, l'API attend `{paymentIds}` → toujours 400 | 3j | 3 | 2 | 2,0 | ✅ Corrigé 2026-09-19 (avis de paiement) |
| TD-018 | Clôture d'année scolaire non implémentée (statut `CLOSED` jamais écrit, aucune API) | 3j | 3 | 2 | 2,0 | ✅ Corrigé 2026-09-19 |
| TD-019 | Contributions aux cagnottes déclaratives : un parent enregistre une contribution « payée » sans aucune vérification | 2j | 3 | 3 | 1,5 | ✅ **Corrigé** (vérifié dans le code le 2026-11-06) |
| TD-020 | Analyse IA d'un élève : un enseignant est limité à son école, pas à ses classes (les analyses de classe, elles, le sont) | 0,5j | 3 | 2 | 2,0 | ✅ **Corrigé** (vérifié dans le code le 2026-11-06) |
| TD-021 | Attestation de bonne conduite émise sans consulter les incidents ; signatures « autorisation parentale » et « contrat » sans modèle ni écran | 1j | 2 | 2 | 1,0 | ✅ **Corrigé 2026-12-13** — l'attestation consulte les incidents ; l'autorisation parentale se signe sur l'inscription à un événement, le contrat du personnel (texte libre) a son écran de rédaction et de signature |
| TD-022 | Rôle STAFF : les API élèves, annonces et IA le refusent ; son menu est réduit à accueil, vie scolaire, paramètres | 2j | 2 | 2 | 1,0 | ✅ **Corrigé** (vérifié dans le code le 2026-11-06) |
| TD-023 | Durée d'examen non contrôlée côté serveur sur le parcours de la page (session créée à la soumission, pas au démarrage) | 1j | 3 | 2 | 1,5 | ✅ **Corrigé** (vérifié dans le code le 2026-11-06) |
| TD-024 | Pages qui lancent leurs requêtes avant leur PageGuard (403 inutiles quand le rôle est refusé) ; motif « sous-identifiant qui remplace la contrainte » à relire route par route (corrigé dans le cahier de notes) | 3j | 2 | 2 | 0,7 | ✅ **Corrigé** (vérifié dans le code le 2026-11-06) |
| TD-026 | Routes d'API sans écran : modules de cours, import d'emplois du temps / aperçu / modèles d'import, sous-routes médicales | 3j | 2 | 2 | 1,3 | ✅ **Corrigé 2026-12-13** — éditeur de programme sur la fiche du cours ; import d'emploi du temps branché à l'écran d'import ; `import/preview` et `import/templates` retirés (la table `import_templates` reste, sans route) ; sous-routes médicales utilisées par l'onglet santé de l'élève |
| TD-027 | WhatsApp : « envoyé » = accepté par Meta ; ni remise ni lecture suivies (webhook de statuts non codé, `WHATSAPP_VERIFY_TOKEN` retiré de .env.example) | 1j | 2 | 1 | 2,0 | ✅ Résolu le 2026-11-14 : statuts reçus par `/api/whatsapp/webhook` (signés Meta), suivis dans `communication_logs`, SMS de secours sur échec |
| TD-028 | Tables `benchmark_snapshots` / `benchmark_snapshot_indicators` conservées sans usage (module retiré le 2026-11-06) | 0,5j | 1 | 1 | 2,0 | ✅ **Corrigé 2026-12-13** — supprimées par migration avec `subject_group_analyses` et `voice_campaign_translations` (projet jamais déployé, aucune donnée réelle) |
| TD-029 | Push web : réglage par appareil seulement (tout ou rien), pas de choix par type de notification | 1j | 2 | 1 | 2,0 | ✅ **Corrigé 2026-12-13** — thèmes × canaux (`CommunicationPreference.mutedTopics`), les messages de sécurité ne sont jamais coupés |
| TD-030 | Icônes d'installation en SVG seulement (`manifest.json`, `apple-touch-icon.svg`) : iOS exige un PNG pour l'icône d'écran d'accueil — or le push sur iPhone passe par l'application installée | 0,5j | 3 | 2 | 6,0 | ✅ **Corrigé 2026-11-06** (PNG 192/512/maskable + apple-touch-icon.png, tirés du logo) |
| TD-031 | **Adresse électronique obligatoire pour chaque élève** (`User.email` unique, inscription et import) : la plupart des collégiens n'en ont pas, et en inventer contredit « zéro donnée factice » (audit collège A-03) | 2j | 5 | 2 | 5,0 | 🔴 **Ouvert** — décision produit à prendre avant un pilote en collège (compte élève facultatif, ou identifiant sans e-mail) |
| TD-032 | `include: { user: true }` renvoyé au navigateur : la création d'un dossier d'orientation exposait l'empreinte du mot de passe et le secret 2FA de l'élève | 0,5j | 4 | 5 | 40,0 | ✅ **Corrigé 2026-12-15** (`USER_SECRETS_OMIT`, test d'intégration). Une exclusion globale (`omit` du client Prisma) serait plus sûre mais heurte le typage du client à contexte d'école : à reprendre |
| TD-033 | Écran Orientation : liste d'élèves limitée aux 100 premiers (`/api/students?limit=100`), sans pagination | 0,5j | 2 | 1 | 4,0 | 🟡 Ouvert |
| TD-034 | Pages et API dont la donnée suit l'école désignée par la requête (`canAccessSchool` sur un `schoolId` du corps) plutôt que l'école active : avec un cumul de rôles entre écoles, le rôle de direction pourrait s'exercer dans l'école où la personne n'est qu'enseignante. Corrigé pour `curriculum-config` ; le motif existe dans d'autres routes (≈ 99, antérieures) | 3j | 3 | 3 | 3,0 | 🟡 Ouvert — à balayer (comparer à `getActiveSchoolId` pour les écritures de direction) |

---

## TD-004 — Routes hors `createApiHandler` *(corrigé)*

Inventaire 2026-08-03 : **279 fichiers** `route.ts` appellent `createApiHandler` ;
**1** route restante avec `await auth()` direct (hors webhooks / auth publics légitimes).

Le mode maintenance est couvert par `createApiHandler` + filet Edge Redis
(`maintenance-edge` dans `proxy.ts`).

---

## TD-005 / TD-006 — Couverture *(en cours)*

`vitest.config.ts` inclut `src/app/api/**/*.ts` avec seuils remontés lot par
lot. Objectif : 40/30/40 API et 60/50/60 lib.

Progression 2026-08-16 : API **12→16 %** (lignes), branches 9→12, fonctions
12→16 — seuils portés à 16/12/16. +68 tests : announcements (GET/POST + [id]
PATCH/DELETE), events (GET/POST + [id] + participate), library books &
borrowings, attendance stats & justifications, audit-logs/export, alumni/[id],
benchmark/latest, plus wellbeing climate-report, telemetry UX et
error-message. 1 251 tests verts.

Bug corrigé au passage : le branche isZodError de `POST /api/announcements`
renvoyait `NextResponse.json({ status: 400 })` (statut dans le body, HTTP 200)
— corrigé en `{ error, details }, { status: 400 }`.

Prochain lot : routes à fort volume restantes (announcements/events OK ;
cagnottes, attendance/bulk, students, ai/*, analytics/*).

---

## TD-007 — `any` résiduels *(corrigé)*

Audit 2026-08-04 : **0** occurrence explicite dans `src/` et `tests/`
(`: any`, `as any`, `any[]`, `Promise<any>`, `Record<string, any>`, etc.).
La seule mention restante est un commentaire pédagogique dans
`error-message.ts`.

Règle ESLint `@typescript-eslint/no-explicit-any` passée en **`error`** pour
bloquer toute réintroduction en CI.

Note : les anciens décomptes (~200 / ~166) mélangeaient le mot anglais « any »
dans les commentaires avec les annotations TypeScript — d'où la surestimation.

---

## TD-008 — Duplication OTP *(corrigé)*

`/mfa-setup` importe `OtpInput` depuis `@/components/auth/OtpInput` (même composant
que `/mfa-verify`).

---

## TD-009 — Latence proxy *(corrigé)*

Causes : (1) `pageResponse` (CSP/nonce) appliqué aux réponses API authentifiées ;
(2) rate-limit Redis doublé (Edge + `createApiHandler`).

Correctifs : passthrough API sans CSP ; header `x-edupilot-edge-rl` pour sauter le
second rate-limit handler.

---

## TD-010 — Fake data communication / transport *(corrigé)*

- SMS : suppression des métriques inventées ; état vide honnête.
- WhatsApp : comparaison canal sans pourcentages inventés.
- Transport : carte GPS factice remplacée par empty state explicite.

---

## TD-011 — Persistance modèles SMS *(corrigé)*

API `GET/POST /api/communication/templates` + `PATCH …/[id]` avec seed automatique
des 12 modèles par école. UI `/dashboard/notifications/sms` branchée (load / save /
create). Tests unitaires + API dédiés.

---

## TD-012 / TD-013 — Interface : deux familles de primitives, deux jeux de jetons *(ouvert, assumé)*

Relevé complet et chiffré : [`docs/design/INVENTAIRE_UI.md`](docs/design/INVENTAIRE_UI.md).

- **31** composants `src/components/ui/` (shadcn : Radix + `class-variance-authority`,
  classes Tailwind, jetons HSL de `globals.css`), importés par **151** fichiers ;
- **17** composants `src/components/edu/` (maison : styles en ligne, jetons
  `--eduflow-*` de `edupilot-tokens.css`), importés par **124** fichiers ;
- **six** primitives — button, card, input, badge, avatar, progress — existent
  dans les deux, avec des variantes et des hauteurs différentes (40 px contre
  38 px pour le bouton courant) ;
- **315** jetons littéraux dans `edupilot-tokens.css` redisent la charte que
  `globals.css` déclare en HSL ;
- **113** couleurs hexadécimales et **140** classes Tailwind de couleur brute
  échappent aux jetons, surtout dans les graphiques Recharts (qui reçoivent des
  couleurs en propriété) et les écrans à code couleur métier.

Cette dette est **assumée telle quelle** : le design est gelé pendant la remise
à niveau (règle 9 de la mission). L'inventaire existe pour que la refonte parte
de l'état réel.

---

## TD-014 — Routes d'API sans test *(réduit le 2026-12-13)*

**92 des 288 routes** n'ont aucune ligne couverte par les tests unitaires
(mesure du 2026-09-18, `npm run test:coverage`). Le chiffre global de 71,2 %
vient des routes très testées ; il masque cette moitié d'angle mort.

Atténuations en place : les tests d'intégration sur PostgreSQL réel couvrent
transversalement l'isolation entre établissements (balayage des routes `[id]`),
les listes paginées, les limites de taille et les écritures sensibles ;
`createApiHandler` applique session, rôles, permissions, limites de débit,
taille de corps et maintenance à 355 routes sur 358, de sorte qu'une route non
testée hérite quand même des garanties.

Phase 05 (2026-12-13) : les **9 routes** qu'aucun test n'importait au 06/12 ont
désormais un fichier dédié (`tests/api/staff.test.ts`, `docs.test.ts`,
`gamification.test.ts`, `payments-initiate-batch.test.ts`,
`finance-reminders.test.ts`, `root-integrations-test-whatsapp.test.ts`, plus
`modules.test.ts` et `calendar-holidays.test.ts` déjà présents). Le stock des
92 routes mesuré par couverture reste la référence à réduire.

---

## TD-015 — Accueil publique lente sur mobile *(corrigé 2026-11-06)*

Mesure du 2026-09-18, machine au repos, build de production, Lighthouse 12
mobile (4G lente + CPU ÷4) : **perf 0,61**, LCP 5,4 s, TBT 686 ms, 531 Ko
transférés. L'audit mesurait 0,63 : **la page n'a pas progressé**, alors que le
tableau de bord est passé de 0,54 à 0,90.

Cause : 913 Ko de JavaScript, dont **116 Ko de framer-motion**. Contrairement au
tableau de bord — dont les animations, toutes des entrées simples, ont été
reprises en CSS avec 0,000 % de pixels différents — les sections de l'accueil
s'animent **au défilement** (`whileInView`, 5 composants). Les convertir demande
un observateur d'intersection et une vérification visuelle en défilement, que je
n'ai pas faite : le rapport coût/risque ne le justifiait pas pour une page
vitrine, face aux écrans de travail quotidiens.

Chemin si repris : hook de révélation partagé + `.edu-enter-up` déjà en place
dans `globals.css`, puis captures avant/après à plusieurs positions de
défilement (`scripts/quality/screenshots.mjs` ne capture aujourd'hui que l'état
initial).

---

## TD-016 — Deux systèmes de notification *(corrigé 2026-11-06)*

`sonner` (26 fichiers) et le toast Radix via `useToast` (35 fichiers)
coexistent, tous deux montés dans la mise en page racine. Les unifier changerait
l'apparence des notifications : interdit tant que le design est gelé (règle 9 de
la remise à niveau). Coût mesuré : ~38 Ko sur chaque page.

---

## TD-017 / TD-018 — Deux fonctions promises sans implémentation *(ouvert, décision produit)*

Relevés au nettoyage du 2026-09-18 (déclarations jamais lues).

- **Facturation en masse** (`/dashboard/finance/bulk-invoice`) : la page promet
  de « générer des frais pour une classe ou un niveau entier ». Or le modèle
  n'a pas de facture impayée : `Payment` exige un moyen de paiement, et ce
  qu'un élève doit découle implicitement de `Fee.classLevelCode`. La route
  `/api/payments/bulk-invoice` ne fait que lister des URL de factures pour des
  paiements existants. Le formulaire reçoit donc toujours « Données
  invalides ». À trancher : créer un modèle d'échéance/facture, ou retirer la
  page.

  **Corrigé le 2026-09-19** (décision : avis de paiement, sans nouveau
  modèle) : `POST /api/finance/payment-notices` calcule, pour un frais et un
  niveau, le reste à payer de chaque élève inscrit (montant du frais moins les
  paiements VERIFIED/RECONCILED ; les PENDING sont affichés à part, non
  déduits), et produit un PDF d'avis, une page par débiteur. Rien n'est écrit.
  La route morte `/api/payments/bulk-invoice` et les chiffres factices de la
  page sont supprimés. Si une vraie facturation (factures émises, numérotées,
  rattachées aux paiements) devient nécessaire, elle demandera un modèle
  `Invoice`.
- **Clôture d'année** : l'énum `AcademicYearStatus` prévoit `CLOSED` et
  `ARCHIVED`, mais rien ne les écrit. Le bouton « Clôturer l'année » de la page
  Promotion n'avait aucun gestionnaire, et un encart promettait notes figées et
  bulletins générés : retirés, le sélecteur d'année de destination manquant a
  été ajouté à leur place.

  **Corrigé le 2026-09-19** : `PATCH /api/academic-years/[id]/status`
  (`close` / `reopen`, audité ; réouverture réservée à SCHOOL_ADMIN /
  SUPER_ADMIN ; clôture refusée en 409 tant que des inscriptions sont actives,
  sauf confirmation). Une année `CLOSED` ou `ARCHIVED` refuse en 409
  (`ACADEMIC_YEAR_CLOSED`) toute écriture d'évaluation, de note et de présence
  (garde `src/lib/academic/year-lock.ts`, branchée sur les 5 routes d'écriture).
  Boutons Clôturer / Rouvrir sur la page Années académiques.


## TD-025 — Paiements en ligne sans issue définitive : aucune libération manuelle *(résolu pour l'essentiel le 2026-10-25 ; deux réserves ci-dessous)*

**Décision (2026-10-25) : rapprochement manuel prouvé, par l'école.** Le
comptable ou l'administration de l'école (pas le super-admin) déclenche
`POST /api/payments/<id>/verify-provider` depuis *Finance › Rapprochement*
(« Interroger le fournisseur »), avec un motif obligatoire. Le fournisseur est
interrogé sur le compte marchand de l'école du paiement
(`verifyPendingPayment`, mêmes règles que la réconciliation quotidienne) :
validé seulement si montant, devise, fournisseur et transaction correspondent ;
annulé seulement sur échec définitif ; sinon rien ne change et le montant reste
réservé. Note datée sur le paiement et entrée `PAYMENT_PROVIDER_VERIFY` au
journal d'audit à chaque essai. **Aucun bouton de libération sans preuve.**
Tests : `tests/integration-db/school-payment-accounts.test.ts` (bloc TD-025).

Réserves restantes :
- **Essai sans identifiant fournisseur** : rien n'est interrogeable ; le montant
  reste réservé (choix assumé : une absence d'information ne vaut jamais
  échec). Résolution par le support du fournisseur, hors application.
- **Codes d'erreur du fournisseur** garantissant qu'aucune transaction n'a été
  créée : à confirmer pendant la recette FedaPay sandbox (bloquée faute
  d'identifiants).

Historique de la dette :

Lot 3b (audit paiements du 2026-10-17). Un paiement en ligne dont le résultat
reste inconnu (fournisseur injoignable, réponse d'erreur à la création, essai
sans identifiant fournisseur) reste PENDING et garde son montant réservé : une
absence d'information ne vaut jamais échec, pour éviter un double encaissement.
Une alerte unique part au service financier après 48 h.

Il n'existe **aucun moyen pour un responsable de libérer une réservation** :
une famille peut rester bloquée sur ce montant (au guichet comme en ligne)
tant que le fournisseur ne donne pas de réponse définitive — par exemple après
un numéro de téléphone mal saisi refusé par MoMo.

À concevoir avant la production, sur décision métier :
- qui peut libérer (rôle), après quelle vérification (relevé du fournisseur) ;
- trace obligatoire (auteur, motif, date) et avertissement explicite sur le
  risque d'une confirmation tardive, qui resterait comptabilisée
  (`confirmOnlinePayment`, règle 5) ;
- confirmation, auprès de chaque fournisseur réel, des codes d'erreur qui
  garantissent qu'aucune transaction n'a été créée (aujourd'hui toute réponse
  HTTP d'erreur à la création est traitée comme un résultat inconnu,
  `src/lib/finance/providers/init-error.ts`).

---

## Règles

- Toute dette ajoutée est enregistrée ici, sans exception.
- Priorité > 4 : traitée dans les deux sprints suivants.
- **Jamais** de dette volontaire sur une fonctionnalité de sécurité.
- Revue mensuelle : retirer les lignes résolues, réévaluer les priorités.
