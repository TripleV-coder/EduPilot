# Phase 00 — Installation sur le nouvel ordinateur et état de départ

**But** : prouver que le projet tourne sur cette machine exactement comme sur l'ancienne, avant
toute modification.

## Étapes
1. Vérifier les outils : Node **22 ou 24** (`node -v`), npm, git, Docker (pour PostgreSQL 16),
   ffmpeg, Chromium de Playwright (`npx playwright install --with-deps chromium`). Ce qui manque
   va dans `actions_humaines` (pas d'installation système sans accord).
2. `npm ci`, puis `npx prisma generate`.
3. Vérifier `.env` / `.env.local` (copiés à la main depuis l'ancien PC, voir `REPRISE.md`) :
   les variables exigées par `src/lib/env.ts` sont présentes. Ne jamais afficher une valeur secrète.
4. Base **jetable** : `node scripts/quality/disposable-pg.mjs` (ou un conteneur PostgreSQL 16
   local), `npx prisma migrate deploy`, `node scripts/db/setup-app-role.mjs`, `npm run db:seed`.
5. Relancer et noter les chiffres : `npm run type-check`, `npm run lint`, `npx vitest run`,
   tests d'intégration sur base réelle (voir `docs/TESTING.md`), `npm run build`.
6. Comparer avec la référence : 4 893 tests unitaires verts (2026-12-07). Tout écart est un
   défaut de transfert à corriger **avant** la phase 01.

## Critères de sortie
- [ ] Les 5 contrôles de l'étape 5 sont verts, chiffres dans `preuves`.
- [ ] `npm run dev` répond 200 sur `/login`.

## Interdit
Modifier le code applicatif.
