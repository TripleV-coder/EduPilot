# Phase 04 — SEC-04 tranche B : le SUPER_ADMIN n'entre plus dans les données d'une école

**But** : invariant n° 1 de `docs/DECISIONS.md` (« SUPER_ADMIN compris »). Feuille de route :
129 exemptions dans 82 fichiers (`role === "SUPER_ADMIN"` / `!== "SUPER_ADMIN" &&` devant un
contrôle d'école).

## Étapes
1. Inventaire exact : `grep -rnE 'role\s*(!==|===)\s*"SUPER_ADMIN"' src` ; classer chaque
   occurrence : (a) exemption d'un contrôle d'école → à retirer ; (b) fonction de plateforme
   légitime (console root, plans, maintenance) → à garder et commenter.
2. Ordre : argent (paiements, frais, bourses, comptabilité, paie) → notes et bulletins →
   dossiers d'élèves et santé → le reste.
3. Étendre `tests/**/tenant-isolation-sweep.test.ts` : le SUPER_ADMIN reçoit un refus sur les
   données d'une école.
4. Ne pas construire le mode assistance (tranche C) ici : le lister dans `reste`.

## Critères de sortie
- [ ] Plus aucune occurrence de type (a) ; chaque type (b) commenté.
- [ ] Balayage d'isolation vert avec le SUPER_ADMIN ; console root toujours fonctionnelle (E2E).
