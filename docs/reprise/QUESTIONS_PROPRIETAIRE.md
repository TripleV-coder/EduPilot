# Questions au propriétaire (relevées pendant la reprise du 2026-12-07)

> Règle (`docs/DECISIONS.md` §2, 2026-10-03) : une règle métier sensible n'est pas codée avant
> votre réponse. Répondez directement sous chaque question ; elles seront ensuite reportées dans
> `docs/DECISIONS.md`.

## Abonnement des écoles (suite de 0a)
1. Quand la **période payée** d'une école abonnée se termine, que se passe-t-il ?
   a) rien d'automatique : la console root affiche la date et vous agissez à la main (état actuel) ;
   b) l'école passe en « paiement en retard » et son personnel est bloqué après N jours de grâce
   (préciser N) ;
   c) autre.
2. La direction doit-elle voir un bandeau avant la **fin de la période payée**, comme pour l'essai
   (7 jours avant) ?

## Découpage « hybride » des périodes (phase 05)
3. Les écoles déjà réglées en « hybride » passent-elles en **trimestres** ou en **semestres** ?
   (Le choix sera retiré des écrans une fois cette conversion décidée.)

## Orientation après le BAC (phase 05)
4. Quels choix proposer après le BAC ? Par exemple : université publique (filière libre),
   BTS / école professionnelle, classes préparatoires, formation à l'étranger, entrée dans la vie
   active. Faut-il une liste fermée ou un texte libre ?

## Souveraineté et SUPER_ADMIN (phase 04)
5. Inventaire mesuré le 2026-12-07 : **224 exemptions** du SUPER_ADMIN dans **133 fichiers**, plus
   l'exemption générale de `canAccessSchool`. Confirmez l'ordre (argent → notes et bulletins →
   dossiers d'élèves et santé → reste) et le fait que la console root **ne lira plus** aucune donnée
   d'une école tant que le mode assistance audité (tranche C) n'existe pas.
