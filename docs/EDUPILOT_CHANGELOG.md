# EduPilot — Reprise du 2026-12-07 au 2026-12-15 (phases 00 à 10)

Branche `feat/parcours-ux-mobile` ; PR #46 fusionnée le 2026-12-13 ; les commits suivants ne sont **pas poussés**.
Preuves phase par phase : `docs/reprise/etat/phase-NN.json` ; synthèse : `docs/reprise/RAPPORT_FINAL.md`.

## Fonctions
- Abonnement des écoles géré dans la console (activer, prolonger l'essai, suspendre) ; échéancier depuis la fiche élève ; cours ouverts à la classe dès leur publication ; bourses modifiables ; vacances gérées par l'école ; menus Enseignants, Classes, Imports.
- Bulletin sur le modèle de l'école : aucun texte ni aucune image du modèle n'est gardé sans l'accord de l'école.
- L'opérateur de la plateforme (SUPER_ADMIN) n'ouvre plus les données d'aucune école (SEC-04 tranche B).
- Orientation post-BAC, historique des réclamations, notifications par thème et par canal, archivage des événements et anciens élèves, modules de cours, import d'emploi du temps, liste des factures e-MECeF, autorisations parentales et contrats du personnel signés.
- Primaire et secondaire étanches, y compris entre un site principal et ses annexes.
- Environnement de démonstration jetable, contrôle des écrans et sept films de démonstration.

## Correctifs de la revue finale (2026-12-15)
- Historique des notes : pagination sur (date, id), plus aucune ligne sautée.
- Contrats : tout le personnel proposé (filtre serveur, toutes les pages) ; « Signé » exige la personne concernée ; RLS forcée sur `staff_contracts`.
- Opérateur : ses propres notifications et demandes RGPD ; accueil de la console sur les routes de la console.
- Signature tracée d'un parent visible seulement de lui et de la direction.
- Événements : vider la description ou le lieu les efface.
- Orientation : dossiers de nouveau enregistrables depuis l'écran ; Terminale à part ; analyse groupée réservée à la direction (elle était ouverte à tous les rôles) ; élève, année et niveau de l'école active exigés.
- Campagnes vocales : le texte diffusé dans la langue choisie est conservé.
- Bulletin : effacer une image ne retire plus une image gardée qui partage ses ressources.
- Sécurité : aucune réponse d'API n'emporte l'empreinte du mot de passe ni les secrets 2FA ; le programme ne s'écrit que dans l'école active.
- Outillage : scripts compilés en ES2020 (contrôle de types rouge sur une machine neuve).

---

# EduPilot — Modifications effectivement apportées (mission du 2026-11-24)

Branche `feat/parcours-ux-mobile`, **non commité** à la date de rédaction.

## Correctifs

### FIN-01 — Bourses justes partout (P0, finance)
- Nouveau `src/lib/finance/scholarships.ts` : source unique du dû après bourse (frais visés,
  bourse annuelle, enveloppe fixe unique, réduction en partant de la dernière échéance, trop-perçu
  signalé).
- `Scholarship.feeIds` (migration `20261124100000_scholarship_fee_targets`, rétrocompatible : vide =
  frais obligatoires).
- Dû sans échéancier corrigé dans `getFeeBalance` (guichet, paiement en ligne, parent),
  `computeStudentBalances`, `computeStudentFeeDues`, `computePlanlessExpected`.
- Avis de paiement : utilisaient le montant plein même avec un échéancier ; ils prennent désormais
  le total de l'échéancier ou le frais moins les bourses.
- Création d'échéancier : même règle que partout (plus de calcul local).
- Routes des bourses : création, modification et suppression **transactionnelles avec recalcul**
  des échéanciers ; frais visés vérifiés (même école) ; montant **ou** pourcentage (passer de l'un
  à l'autre efface l'autre) ; alerte « Trop-perçu à rembourser » à la direction et à la
  comptabilité.
- Dialogue « Nouvelle bourse » : choix des frais concernés, message de trop-perçu.
- Guide utilisateur `09-finance.md` §9.4, §9.6, §9.7 mis à jour.
- Tests : `tests/lib/finance/scholarships.test.ts` (13), `tests/integration-db/scholarships-due.test.ts`
  (10, dont la concurrence avec le guichet) ; test historique renommé.

### QA-01 — CI rouge depuis axe 4.14 (P0)
- `EduTopBar` : bouton de recherche sans `aria-label` (nom = texte visible, WCAG 2.5.3),
  `aria-haspopup="dialog"`. Test composant mis à jour (échec vérifié avant le correctif).

### OFF-02 — Page « Hors ligne » honnête (P1)
- Liste alignée sur la politique de cache réelle : aucune donnée scolaire n'est annoncée hors
  ligne.

### Chantier mobile (sessions du 2026-11-23 et 2026-11-24)
- Saisie de notes en 390 px : colonne « Élève » figée, « Évolution » masquée sous 640 px ;
  `--mobile-nav-h`, appel, bandeau cookies (voir mémoire du chantier).

## Documentation produite
`EDUPILOT_CURRENT_STATE`, `TECHNICAL_AUDIT`, `COMPETITIVE_INTELLIGENCE`, `COMPETITIVE_SCORECARD`,
`PRODUCT_STRATEGY`, `TARGET_ARCHITECTURE`, `FINANCIAL_RELIABILITY`, `SECURITY_AUDIT`, `ROADMAP`,
`TEST_STRATEGY`, ce journal.

## Non fait (volontairement)
- Rien n'est poussé ni déployé, aucune base réelle n'a été modifiée.
- `scholarshipSchema` de `lib/validations/finance.ts` (types `SPORTS`/`ACADEMIC` inexistants en
  base) : utilisé uniquement par des tests, laissé en l'état et signalé.
