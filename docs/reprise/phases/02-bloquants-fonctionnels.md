# Phase 02 — Les manques qui empêchent d'utiliser l'application

**But** : fermer les lignes 0a à 0g de `docs/PLAN_LANCEMENT_2026-12.md` §7. Chaque point a été
vérifié dans le code le 2026-12-07 ; relire le code avant de corriger.

| # | Manque constaté | Attendu |
|---|---|---|
| 0a | Une école ne quitte jamais l'essai : `subscriptionStatus` n'est écrit qu'à la création (`src/lib/schools/provisioning.ts`) ; `PATCH /api/root/schools` ne connaît que `planId`/`isActive` ; au 31e jour le personnel est bloqué (`subscriptionBlocksWrites`, `src/lib/billing/canonical-plans.ts`) | Console root, fiche école : **activer** (offre, fin de période), **prolonger l'essai**, **suspendre**, **réactiver**. SUPER_ADMIN seul, motif obligatoire, journal d'audit. Bandeau direction 7 jours avant la fin de l'essai. Tests unitaires + intégration |
| 0b | Aucun écran ne crée d'échéancier (`POST /api/payment-plans`, 2 à 12 tranches) | « Échelonner les frais » sur le dossier financier de l'élève (comptable, direction), aperçu des tranches, bourses respectées (décision 2026-11-24), tests |
| 0c | Cours en ligne : aucun `CourseEnrollment` n'est créé ; « terminer une leçon » répond 403 à tout élève | Inscription automatique des élèves actifs de la classe à la publication et des arrivants (au premier accès) ; test de bout en bout côté élève |
| 0d | Menu direction sans *Enseignants* ni *Classes* (`src/components/edu-shell/role-nav.ts`, absents de `src/lib/navigation/service-catalog.ts`) ; menu STAFF sans badges, transport, clubs, imports | Entrées ajoutées selon rôles et modules actifs ; test du menu |
| 0e | `dashboard/teachers/hr/page.tsx` : façade (« Module en préparation », « Calcul à brancher », paie « — », bouton désactivé en dur, noms de tables à l'écran) | Brancher sur `/api/staff/leaves` et `/api/staff/payroll`, ou retirer les cartes ; aucun texte de développeur à l'écran |
| 0f | Bourses : ni modification ni annulation à l'écran (API `PATCH`/`DELETE` existante) | Modifier / annuler avec recalcul de l'échéancier, alerte trop-perçu, motif, audit |
| 0g | Vacances de l'école en lecture seule (API `POST`/`PUT`/`DELETE` existante) | Créer, modifier, supprimer depuis le calendrier (direction) |

## Méthode
`superpowers:test-driven-development` : test d'abord, un commit par ligne, guide utilisateur mis à
jour dans le même commit (chapitres 03, 09, 10, 17).

## Critères de sortie
- [ ] 7 lignes faites, chacune avec son test vert cité dans `preuves`.
- [ ] Types, lint, unitaires, intégration verts.
- [ ] `grep -rnE "en préparation|à brancher|<code>" "src/app/(dashboard)"` : plus aucun texte de façade visible.

## Interdit
Inventer une règle de facturation (prix, pénalités, relances de l'abonnement) : la grille est
fixée (`DECISIONS.md` §6) ; tout le reste → `statut: "bloque"` + questions.
