# Checklist de mise en production — EduPilot

> Réécrite le 2026-12-06 d'après l'état réel du dépôt (l'ancienne version datait
> de mars 2025 : variables d'environnement supprimées depuis, `yarn` au lieu de
> `npm`). Procédure détaillée : `DEPLOIEMENT_VPS.md` ; exploitation courante :
> `EXPLOITATION.md` et `RUNBOOK.md`.

## 1. Configuration (trois variables seulement)

Le `.env` ne contient que :

| Variable | Valeur |
|---|---|
| `DATABASE_URL` | PostgreSQL de production, **rôle applicatif `edupilot_app`** (ni superutilisateur ni BYPASSRLS : `deploy/contabo/app-role.sql`) |
| `NEXTAUTH_SECRET` | `openssl rand -base64 32`, jamais celui de développement |
| `NEXTAUTH_URL` | URL publique en HTTPS |

Tout le reste se règle dans la **console root** (ADR-0013) : e-mail (SMTP), WhatsApp (API Meta), SMS de secours, paiements. Les paiements se configurent **par école** (compte FedaPay de chaque école, ADR-0011).

## 2. Vérifications avant déploiement

```bash
npm ci
npm run type-check
npm run lint
npm test
npm run test:integration
npm run test:e2e
npm run build
npm audit --omit=dev
```

- [ ] Toutes les commandes ci-dessus passent sur le commit déployé.
- [ ] Image Docker construite et démarrée (`deploy/contabo/docker-compose.prod.yml`).
- [ ] Migrations appliquées sur une **copie** des données de production avant la vraie base (`npx prisma migrate deploy`). La migration des numéros de reçu (`20261203100000_receipt_numbers`) numérote tous les paiements validés existants : mesurer sa durée sur la copie.
- [ ] Le démarrage refuse un rôle de base qui contourne la RLS (contrôle intégré) : vérifier les journaux.

## 3. Avant d'ouvrir à une école

- [ ] Sauvegarde automatique **copiée hors du serveur** et **restauration testée** (`RUNBOOK.md`).
- [ ] E-mail réel configuré, e-mail d'essai reçu.
- [ ] Modèle WhatsApp approuvé par Meta ; SMS de secours testé.
- [ ] Notifications testées sur Android et iPhone (PWA installée).
- [ ] Compte FedaPay de l'école en mode réel ; recette sandbox des scénarios de paiement faite (`EDUPILOT_FINANCIAL_RELIABILITY.md`).
- [ ] **Facture normalisée** : l'école privée émet la facture normalisée de la DGI (e-MECeF) pour chaque paiement de scolarité ; tant que le raccordement EduPilot n'est pas activé avec son jeton, elle l'émet avec son propre outil (`conformite/TEXTES_BENIN_2026-12-06.md` §1.1).
- [ ] Taux de paie et seuils d'exclusion **confirmés** par l'école ou son comptable.
- [ ] Démarches APDP de l'école : déclaration, contrats de sous-traitance, champs « À COMPLÉTER » (RCCM, IFU) du dossier `conformite/APDP_DOSSIER.md`.
- [ ] Test de charge sur les pages connectées.

## 4. Après le déploiement

- [ ] Livraison continue : une exécution verte jusqu'au déploiement (secrets du dépôt configurés).
- [ ] Journal d'erreurs interne consulté (console root) les premiers jours.
- [ ] Mesure mobile en 4G lente (objectif : affichage principal en moins de 2,5 s).
