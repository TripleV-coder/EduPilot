# Reprendre EduPilot sur un autre ordinateur

> Préparé le 2026-12-07. Ce guide fait passer le projet sur un nouveau PC, puis laisse Claude
> Code finir le travail **phase par phase**, tester, filmer les démonstrations et préparer les
> documents pour les cadres de l'éducation.

## 1. Sur l'ancien PC (10 minutes)

```bash
bash scripts/reprise/preparer-transfert.sh --avec-secrets
```

Le dossier `transfert/` contient tout l'historique git (y compris ce qui n'est pas poussé), vos
fichiers `.env`, la mémoire de l'assistant et `docs/presentation/` (confidentiel, volontairement hors de git : il ne voyage que par ce dossier). **Copiez-le sur une clé USB**, jamais sur un
service en ligne : il contient vos secrets. Effacez `transfert/secrets/` après usage.

## 2. Sur le nouveau PC

Prérequis : **Linux** (ou Windows avec **WSL2** + Ubuntu 24.04), Node 22 ou 24, Docker,
ffmpeg, Xvfb, et Claude Code (`npm i -g @anthropic-ai/claude-code`, puis `claude` pour se connecter).

```bash
git clone /media/<clé>/transfert/edupilot.bundle edupilot-master
cd edupilot-master
bash scripts/reprise/installer.sh /media/<clé>/transfert
```

## 3. Lancer la finalisation

**Avec vous devant l'écran (conseillé)** : ouvrez `claude` dans le dossier et tapez :

```
/reprise
```

Claude prend la première phase non terminée et enchaîne. Pour une phase précise : `/phase 03`.

**Sans surveillance** (la nuit, par exemple) :

```bash
bash scripts/reprise/orchestrer.sh
```

L'orchestrateur ouvre une session neuve par phase, avec des permissions limitées
(`scripts/reprise/claude-settings.json` : ni push, ni GitHub, ni SSH, ni sudo). Après chaque
phase, il **revérifie lui-même** types, lint et tests. Il s'arrête à la première phase bloquée
et vous dit pourquoi. Journaux : `docs/reprise/logs/`.

## 4. Les phases

| # | Phase | Résultat |
|---|---|---|
| 00 | Installation et état de départ | mêmes chiffres que l'ancien PC |
| 01 | CI GitHub au vert (côté code) | erreur #418 corrigée, chaque job rejoué en local |
| 02 | Manques bloquants | abonnement, échéancier, cours en ligne, menus, page RH, bourses, vacances |
| 03 | Bulletin : rien gardé sans accord | textes **et** images, modèles vierges compris |
| 04 | Souveraineté : SUPER_ADMIN | plus d'exemption aux contrôles d'école |
| 05 | Manques secondaires | post-BAC, réclamations, notifications par type, etc. |
| 06 | Recette complète | 9 rôles, ordinateur et téléphone, performance |
| 07 | Environnement de démonstration | « École de démonstration EduPilot », base jetable |
| 08 | Vidéos | films fluides 1080p60 (voir `docs/reprise/SPEC_VIDEOS.md`) |
| 09 | Documents de présentation | dossier, diapositives, grille d'avis, fiche, déroulé, FAQ |
| 10 | Revue finale | rapport noté sur 100 + liste de vos actions |

État de chaque phase : `docs/reprise/etat/phase-NN.json`.

## 5. Ce qui reste à vous (Claude ne le fera jamais seul)

- **Pousser** la branche et mettre à jour la PR #46 (titre `feat: …`, label `size/exception`).
- Le serveur, le domaine, les secrets GitHub et le premier déploiement : `docs/PLAN_LANCEMENT_2026-12.md` jours 0 et 3.
- Les comptes FedaPay de test, le modèle WhatsApp chez Meta, la déclaration APDP, les écoles pilotes.
- Organiser la séance avec les cadres : `docs/presentation/` (phase 09 prépare tout).

## 6. En cas de souci

- Une phase `bloque` : lire `reste` dans son fichier d'état, répondre aux questions dans une
  session `claude`, puis relancer `bash scripts/reprise/orchestrer.sh NN`.
- Les vidéos saccadent : vérifier que la capture se fait par écran (Xvfb + ffmpeg), pas par
  l'enregistreur de Playwright (`SPEC_VIDEOS.md` §2).
