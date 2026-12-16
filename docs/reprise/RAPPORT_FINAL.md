# Rapport final de la reprise — EduPilot

> Établi le **2026-12-15**, à la fin de la phase 10, sur un ordinateur neuf (le projet y a été copié
> depuis la clé de transfert). Branche `feat/parcours-ux-mobile` ; la PR #46 a été fusionnée le
> 2026-12-13 ; les **commits suivants ne sont pas poussés**. Chaque chiffre ci-dessous a été relancé
> sur cette machine pendant la phase 10, sauf mention contraire.

## 1. En une phrase

Le produit est complet et vérifié en laboratoire (calculs exacts, cloisonnement des écoles,
recette par rôle, démonstration filmée), mais il n'a **jamais été déployé ni utilisé par une
école** : la suite dépend désormais d'actions humaines (pousser, serveur, recette des intégrations
réelles, APDP, école pilote).

## 2. Ce qui a été fait (preuves)

| Phase | Résultat | Preuve |
|---|---|---|
| 00 Installation | Mêmes chiffres que l'ancien PC ; un défaut de transfert trouvé ici (contrôle de types des scripts rouge, masqué ailleurs par un cache) et corrigé | `phase-00.json`, commit `cfbf2169` |
| 01 CI côté code | Erreur React #418 corrigée et protégée par un test | `phase-01.json` |
| 02 Manques bloquants | 0a à 0g livrés | `phase-02.json` |
| 03 Bulletin | Rien n'est gardé du modèle sans l'accord de l'école (textes et images) | `phase-03.json` |
| 04 Souveraineté | Le SUPER_ADMIN n'ouvre aucune donnée d'école (224 exemptions → 0) | `phase-04.json` |
| 05 Manques secondaires | Post-BAC, historique, notifications par thème, signatures, e-MECeF (écran) | `phase-05.json` |
| 06 Recette | 9 rôles, 1440 et 390 px, LCP < 1,3 s en 4G lente simulée, sécurité runtime 12/12 | `phase-06.json`, `recette-06.md` |
| 07 Démonstration | Base jetable reconstruite en 59 s ici, 212 bulletins recalculés, 0 écart | `phase-07.json`, `phase-09.json` |
| 08 Vidéos | 7 films 1080p60, sous-titrés | `phase-08.json` |
| 09 Présentation | Dossier 1.1, 27 diapositives, fiche, grille, déroulé, questions, kit ; 7 PDF relus | `phase-09.json` (documents hors git) |
| 10 Revue finale | Revue de code (high) : **12** défauts confirmés et corrigés ; revue de sécurité : **2** défauts antérieurs corrigés (dont l'empreinte du mot de passe renvoyée par une route) | commits `9dc59ce3` → `6d980f4d` |

### Contrôles relancés le 2026-12-15 (après les corrections)

| Contrôle | Commande | Résultat |
|---|---|---|
| Types | `npm run type-check` (code + scripts) | 0 erreur |
| Lint | `npm run lint` | 0 erreur |
| Unitaires | `npx vitest run` | **473 fichiers, 4 947 tests verts** |
| Intégration (PostgreSQL neuf) | `npm run test:integration` | **123 fichiers, 1 171 tests verts** |
| Build de production | `npm run build` | 0 erreur ; contrôle des secrets de l'artefact : aucun secret |
| E2E complet (build de production final, base de recette seedée, rôle applicatif sous RLS) | `npx playwright test` | **96 passés, 15 ignorés, 0 échec** (relancé après les derniers correctifs) |
| E2E démarrage à vide (base neuve, aucun seed) | `npx playwright test -c playwright.fresh.config.ts` | **2 passés** (installation complète jusqu'à la consultation par un parent, puis 157 pages × 3 rôles, 0 anomalie, 9,2 min) |
| Dépendances de production | `npm audit --omit=dev` | 0 vulnérabilité |
| Parcours du kit de démonstration | script Chromium sur la démo | 6 étapes sur 6 (bulletin signé et PDF, reçu `2026-2027/000212`, refus de l'opérateur…) |

## 3. Ce qui reste

**Code** (voir `TECH_DEBT.md`) :
- **TD-031 — élève sans adresse électronique** : bloquant pour un collège ; décision produit attendue.
- **TD-034** — écritures de direction à borner à l'école active dans les autres routes (le motif a été corrigé pour le programme).
- **SEC-04 tranche C** — mode assistance tracé de l'opérateur, avant qu'un second opérateur existe.
- TD-033 (liste de 100 élèves dans l'écran Orientation), export PDF du contrat signé, journal comptable absent de la démonstration.

**Jamais prouvé en réel** : FedaPay (même en mode test), WhatsApp, SMS, courrier électronique, déploiement (CD jamais verte), restauration d'une sauvegarde en production, performances sur de vrais téléphones et en 2G, Safari iOS.

## 4. Note sur 100

Chaque dimension est notée sur 10, sans arrondi favorable.

| Dimension | Note | Pourquoi |
|---|---:|---|
| Fonctions | 8 | Couverture très large du besoin d'une école béninoise ; manquent l'élève sans e-mail et les échanges de fichiers EducMaster |
| Calculs | 9 | Moteur unique, banc de précision, 212 bulletins recalculés sans écart ; règles encore à valider par les autorités pédagogiques |
| Sécurité | 7 | RLS, verrou de la plateforme, deux revues ; mais un défaut sérieux et ancien (empreinte du mot de passe dans une réponse) n'a été trouvé qu'en revue finale, et le motif TD-034 reste à balayer |
| Fiabilité financière | 7 | Conception solide (verrous, reçus numérotés, extournes, paiement jamais validé à la main) ; aucun paiement réel ni test du prestataire |
| Tests | 8 | ≈ 6 100 tests automatisés, E2E sur version de production ; couverture `src/lib` ≈ 55 % |
| CI/CD | 3 | CD jamais verte ; CI GitHub non revérifiée depuis la fusion de la PR #46 ; 42 commits non poussés |
| Interface | 7 | Balayages 200 pages et 9 rôles sans anomalie, accessibilité corrigée ; Safari iOS non testé, quelques écrans encore denses |
| Performance | 6 | Mesures en simulation seulement |
| Conformité | 4 | Déclaration APDP non déposée, hébergement non choisi, e-MECeF non recetté, taux de paie à valider |
| Terrain | 1 | Aucune école, aucun usage |
| **Total** | **60 / 100** | Prêt pour un pilote **après** les actions 1 à 6 ci-dessous ; pas avant |

## 5. Actions humaines, dans l'ordre

1. **Pousser** la branche `feat/parcours-ux-mobile` (42 commits) et ouvrir la PR (titre `feat: …`, label `size/exception` si le garde-fou de taille se déclenche) ; vérifier que la CI GitHub est verte. *Claude ne pousse jamais.*
2. **Répondre** aux 5 questions de `docs/reprise/QUESTIONS_PROPRIETAIRE.md` et **trancher TD-031** (élève sans adresse électronique).
3. **Serveur** (plan de lancement, J3) : domaine, secrets GitHub, première exécution CD verte, restauration d'une sauvegarde.
4. **Recette des intégrations** (J4) : clés FedaPay de test de l'école de démonstration (puis refilmer F0, F3, F4), modèle WhatsApp approuvé par Meta, prestataire SMS, courrier électronique.
5. **Conformité** : choisir l'hébergement, déposer la déclaration APDP, demander l'accès e-MECeF à la DGI, faire valider les taux de paie par un comptable.
6. **Séance avec les cadres** : regarder les 7 films et relire les PDF de `docs/presentation/`, désigner l'appui technique, l'animateur et le preneur de notes, imprimer fiche et grilles.
7. **École pilote** (J7) : obtenir le gabarit EducMaster, passer l'école en abonnement actif (l'essai de 30 jours bloque ensuite le personnel), activer les modules utiles, déposer son bulletin.
8. Avant tout second opérateur : **SEC-04 tranche C**.
