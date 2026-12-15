# Registre des décisions du propriétaire

> Décisions prises par le propriétaire du produit au fil des sessions de travail, jusqu'ici
> conservées seulement dans la mémoire de l'assistant. Copiées ici le 2026-11-24 pour que
> l'équipe et tout agent les trouvent dans le dépôt.
>
> Règle : une décision listée ici **ne se rediscute pas** sans l'accord du propriétaire. Quand une
> décision a un document plus détaillé (ADR, guide, spécification), ce registre y renvoie. Les
> décisions **encore ouvertes** sont regroupées au §9.

## 1. Invariants (non négociables)

| Date | Décision | Pourquoi | Où c'est appliqué |
|---|---|---|---|
| 2026-10-17 | **Souveraineté de chaque école.** Aucune donnée ni aucun flux financier ne se mélange entre écoles, **SUPER_ADMIN compris**. Tout accès entre écoles légitime est explicite, autorisé et tracé. Contrôles côté serveur, doublés en base (transactions, triggers, RLS) quand c'est nécessaire | Plateforme multi-écoles : chaque école reste maîtresse de ses données et de son argent | `createApiHandler`, RLS (ADR-0010), garde-fous en base des paiements et échéanciers, balayage `tenant-isolation-sweep.test.ts`. Ne jamais écrire `role !== "SUPER_ADMIN" && …` devant un contrôle d'intégrité entre écoles |
| 2026-10-18 | **Compte marchand par école.** Les frais d'une école arrivent sur **son** compte FedaPay, jamais sur un compte global ; les clés d'une école ne sont jamais accessibles à une autre ; un webhook vérifie le compte et l'école attendus | Idem, et responsabilité juridique des fonds | ADR-0011, `SchoolPaymentAccount` |
| 2026-01 → | **Zéro donnée factice.** Vraies données, vrais libellés en français, vraies API, aucun texte de remplissage ni « TODO ». Si une API manque, on la construit | Qualité de production, pas de nettoyage après coup | Tout le frontend ; les façades trompeuses ont été retirées (lots du 2026-11-05) |

## 2. Façon de travailler

| Date | Décision |
|---|---|
| 2026-10-02 | **Documentation pour les utilisateurs** dans `docs/guide-utilisateur/`, en langage courant, sans terme technique (ni code, ni nom de route ou de table), avec un statut ✅ en place / 🔧 en cours. Toute règle nouvelle ou corrigée y est reportée dans le même lot |
| 2026-10-03 | **Avant de trancher une règle métier sensible** : poser d'abord une liste de questions précises, groupées, et ne rien coder avant les réponses. Une fois les réponses données, les appliquer sans redemander |
| 2026-11-24 | Sur une mission en plusieurs phases, **enchaîner sans attendre d'accord**. S'arrêter seulement pour une action irréversible ou extérieure : pousser, déployer, toucher la production ou une base réelle |
| 2026-11-05 | **Git** : un commit par lot thématique, poussé en fin de travail. **Suppressions prudentes** : désactiver ou archiver plutôt qu'effacer |
| 2026-10 | **Dire l'état réel, sans arrangement** : ne jamais modifier un test pour masquer un défaut. Seuls les sélecteurs faux se corrigent dans un test |
| 2026-11-07 | **Retirer les dépendances évitables** si ce n'est pas au prix de l'efficacité : Redis, bcryptjs, nanoid, react-to-print, otplib et le SDK FedaPay ont été remplacés. `dompurify` est gardé, car le nettoyeur maison serait trop faible |

## 3. Interface

| Date | Décision | Détail |
|---|---|---|
| 2026-09-25 | **Direction visuelle « colorée et vivante, priorité à la vue d'ensemble »**, inspirée de **Google Classroom** et Notion/Linear. Les pistes néo-brutaliste et « Data Humanism » ont été rejetées (« fait trop IA, pas edtech ») | `docs/design/directions/direction-approved.md`, `DESIGN.md` |
| 2026-09-25 | Les captures de `docs/design/directions/live/` sont la **référence trait pour trait**, sur **toutes** les pages : bandeaux de classe colorés, listes « Personnes » (avatar coloré, nom, détail, menu ⋮), blocs « Vue d'ensemble » à pastilles, actions secondaires dans un menu ⋮. Ne jamais retirer ce dossier | Réutiliser `edu-homes/home-kit.tsx` |
| 2026-11-05 | Texte d'au moins **12 px** partout (hors PDF) ; **sonner** seul pour les notifications à l'écran ; **framer-motion retiré** (animations en CSS) | — |
| 2026-06 | Animations : classes Tailwind `animate-spin` / `animate-bounce`, ou les keyframes EduFlow (`eduflowSpin`). Jamais `animation: "spin …"` en ligne, qui n'anime rien | `src/styles/edupilot-tokens.css` |

## 4. Structure scolaire

| Date | Décision |
|---|---|
| 2026-09-25 | **Primaire et secondaire sont deux sous-secteurs étanches**, jamais mélangés : matières, évaluations, notation, périodes, bulletins, tableaux de bord. Le secondaire = premier cycle (6e–3e) + second cycle (2nde–Tle, matières propres à chaque série). Système béninois d'abord |
| 2026-09-25 | Architecture visée : organisation → site → espace. Un espace = une école d'un seul sous-secteur. **Seul le chef d'organisation (`NETWORK_ADMIN`) voit plusieurs sites** ; enseignants et parents multi-sites ne voient que leurs classes ou leurs enfants. Pas de rôle « coordonnateur de réseau » |
| 2026-09-25 | **Primaire : une simple note sur 20 par matière** (la grille APC reste sur la copie) ; coefficients à 1 par défaut, modifiables |
| 2026-06-15 | **Cycles offerts réglables par école** (primaire, collège, lycée), avec une navigation et des contrôles serveur qui masquent les cycles non offerts (`src/lib/benin/levels.ts`) |
| 2026-12-15 | **Chacun dans son couloir** : primaire et secondaire sont deux modèles différents qui ne se croisent jamais, même entre un site principal et son annexe. La direction (SCHOOL_ADMIN, DIRECTOR) d'un site principal ne voit que ses annexes du **même** sous-secteur ; seul le `NETWORK_ADMIN` voit toutes les écoles du réseau (`sameSubSector`, `school-access.ts`, comparaison des sites) |
| 2026-07-02 | **Rôles** : `NETWORK_ADMIN` = SCHOOL_ADMIN de plusieurs écoles, jamais de portée globale (`roleSatisfies` aux points de contrôle). SUPER_ADMIN est à terme réduit au rôle d'opérateur de la plateforme (tranche B), avec un mode assistance audité (tranche C) |
| 2026-11-30 | **NETWORK_ADMIN peut encaisser** dans les écoles de **son réseau** (héritage SCHOOL_ADMIN + `canAccessSchool`). Chaque encaissement est audité (`CASH_COLLECTION`, drapeau `networkCollection`). Jamais hors réseau |
| 2026-10-24 | **Cumul de rôles** : remplacé le 2026-11-30 par le cumul borné par école (voir §6) |
| 2026-07-21 | Après une promotion, l'inscription de départ passe au statut **`COMPLETED`** : un élève n'a jamais deux inscriptions actives |

## 5. Notes et moyennes

| Date | Décision |
|---|---|
| 2026-10-01 | **Moteur de moyennes unique** (`src/lib/academic/average-engine.ts`) : formule officielle béninoise (MI + D1 + D2) ÷ 3, calcul exact, **arrondi unique au centième**. Rang, mention et décision se fondent sur la moyenne **affichée** |
| 2026-10-01 | Absence non justifiée = **0** ; note manquante = « **à justifier** » (jamais un 0 silencieux) ; moyenne annuelle = (S1 + S2) ÷ 2 ou (T1 + T2 + T3) ÷ 3 |
| 2026-10-02 | **Règles configurables par école** : formule (y compris formule libre, par école et par enseignant pour sa matière), décisions du conseil, passage, orientation. Choix encadrés, défauts officiels du Bénin, figés au conseil, changements tracés. Les compétences ne comptent pas dans la moyenne |
| 2026-10-03 | **Tout seuil ou délai** (risque, alertes, relances…) est réglable par l'école (`school-parameters.ts`). Le risque officiel est unique (`assessRisk`) |

## 6. Argent

| Date | Décision |
|---|---|
| 2026-10-14 | **Paiement en ligne** : un essai reste réservé tant que son issue n'est pas établie ; 24 h déclenchent l'interrogation du fournisseur, pas une expiration ; en cas de doute, réconciliation obligatoire ; ne jamais confondre expiration et échec ; une confirmation tardive authentique est acceptée ; pas de blocage indéfini des familles. Détail : `EDUPILOT_FINANCIAL_RELIABILITY.md` |
| 2026-11-02 | **Remboursement = écriture d'extourne** (ligne négative liée au paiement), plafonnée au montant payé. L'argent d'un paiement en ligne est rendu depuis l'espace FedaPay de l'école, puis tracé dans EduPilot |
| 2026-09-19 | **Avis de paiement** sans modèle de facture : calculés à la demande (TD-017). **Clôture d'année** : une année clôturée refuse les écritures de notes, d'évaluations et de présences (TD-018) |
| 2026-11-24 | **Bourses** : 1) les frais visés sont choisis **par l'école**, bourse par bourse (par défaut, tous les frais obligatoires) ; 2) une bourse vaut pour **l'année entière**, sans prorata ; 3) sur un échéancier en cours, la réduction s'applique **en partant de la dernière échéance** ; 4) un trop-perçu est **remboursé**, après une alerte à la comptabilité. Détail : `EDUPILOT_FINANCIAL_RELIABILITY.md` §3 |
| 2026-11-24 | **Un paiement en ligne n'est jamais validé à la main** ; aucun paiement ne revient « en attente ». L'annulation manuelle reste possible, et une confirmation tardive authentique revalide alors le paiement |
| 2026-07-04 | Le **versement d'une paie** ne génère pas d'écriture de règlement comptable (hors périmètre) |
| 2026-11-24 | **La scolarité relève du service de comptabilité** : chaque encaissement de frais est passé automatiquement au journal (comptes SYSCOHADA par défaut 70100, 57100, 52100, 52200) |
| 2026-11-30 | **Reçu vérifiable** : QR signé, page publique sans donnée personnelle. **Paiement groupé** : plusieurs enfants de la **même** école, un Mobile Money, répartition serveur sous un verrou par élève et par frais ; le montant reçu doit égaler la somme. Deux écoles ne sont jamais dans le même paiement |
| 2026-11-30 | **Cumul de rôles borné** (SEC-02) : avec `schoolIdsByRole`, tous les rôles assignés comptent, chacun seulement dans les écoles qu'il ouvre. Sans carte (session ancienne), rôle principal seul. Pas d'union globale de permissions hors école |
| 2026-11-30 | **Grille publique** : Essentiel 250 000 F/an (≤200 élèves), Fiabilité 400 000 F/an (≤500, mis en avant), Groupe sur devis. **Essai 30 jours** à la création (`trialEndsAt`). Jamais de commission sur les fonds de scolarité. Ne pas s'aligner sur 500 F/élève |
| 2026-06-28 | **Paiements MoMo et FedaPay** branchés en réel ; **lien parent–enfant vérifié** par un code à usage unique (14 jours par défaut, réglable) ; **Alumni** et **contrôle d'accès** (points de scan, badges) en modèles réels |

## 7. Communication, IA, données

| Date | Décision | Référence |
|---|---|---|
| 2026-11-07 | **IA 100 % locale** : aucun modèle externe, ni n8n ni Ollama hébergé par le propriétaire. Les services gratuits externes (Groq) sont écartés faute d'autorisation de transfert hors du Bénin (APDP, art. 391 du Code du numérique) | ADR-0012 |
| 2026-11-14 | **WhatsApp (API Meta) en canal principal**, SMS en secours | ADR-0014 |
| 2026-10 | **Annonces** : notifications dans l'application seulement, aucune promesse d'e-mail | — |
| 2026-11-05 | **Parents** : notifications web (push) et « rester connecté » 30 jours (24 h d'inactivité, jamais pour SUPER_ADMIN). **Portefeuille** = comptes déclarés + soldes des paiements validés. **Benchmark national** retiré | — |
| 2026-07-04 | **Vitrine publique** sans formulaire de contact (liens e-mail et téléphone directs). **Signature électronique** en session, sans OTP pour les parents non connectés | — |
| 2026-11-07 | `.env` réduit au strict minimum ; les intégrations (e-mail, paiements, WhatsApp) se règlent dans la console root ; état partagé dans PostgreSQL (pas de Redis) | ADR-0013 |
| 2026-10 | Coût bcrypt **12** : choix de sécurité assumé malgré le coût CPU à la connexion | — |

## 8. Périmètre écarté

| Date | Écarté | Pourquoi |
|---|---|---|
| 2026-07-04 | Multi-pays et multi-devises (différé) ; job board ; application mobile native (la PWA suffit) | Faible valeur pour une école béninoise aujourd'hui |
| 2026-11-24 | Concurrencer EducMaster | On s'y **raccorde** (matricule EducMaster, exports au gabarit officiel), on ne le remplace pas |
| 2026-11-24 | S'aligner sur 500 F par élève et par an | Positionnement sur la fiabilité et le résultat (`EDUPILOT_PRODUCT_STRATEGY.md`) |

## 9. Décisions encore ouvertes (à trancher par le propriétaire)

- **Gabarit EducMaster** officiel (INT-01b) : à obtenir d'une école pilote ou du MESTFP.
- **Accès e-MECeF de la DGI** (jeton et documentation développeur) : nécessaire à la recette de la facture normalisée.
- **Confirmation par un comptable** des taux de paie préremplis (base ITS, plafond CNSS, ORTB) et par l'établissement des seuils d'exclusion (6,50 / 7,50).
- Mise à jour du 2026-12-06 : les fonctions décidées le 2026-12-03 (§9ter) ne sont plus toutes « fermées » ; leur avancement est suivi dans `EDUPILOT_ROADMAP.md`.

## 9bis. Tranché le 2026-11-30 (alignement Bénin)

| Décision | Règle | Où |
|---|---|---|
| **STAFF** | Vie scolaire : présences, incidents, cantine, etc. **ACCOUNTANT** = finance seule, **pas** d'incidents (GET `/api/incidents` borné) | Matrice RBAC + `incidents/route.ts` |
| **Parent multi-écoles** | Une session, plusieurs enfants : finance déjà multi-école ; bulletins via `canAccessSchool` (écoles des enfants), pas seulement l'école active | `bulletins/route.ts`, `school-access.ts` |
| **Connexion** | E-mail + mot de passe (+ TOTP). Le téléphone sert aux **SMS / MoMo / codes parent**, pas au login V1 | `auth/config.ts`, notifications SMS |
| **Transferts entre sites** | `POST /api/students/[id]/transfer` : ACTIVE → TRANSFERRED, nouvelle inscription, fiche basculée | `lib/students/transfer.ts` |
| **CM2 → 6ᵉ** | Chaîne officielle `nextBeninGrade` si la séquence Prisma ne trouve pas le niveau suivant dans la même école ; sinon diplôme primaire + transfert réseau | `lib/benin/levels.ts`, `promotion.ts` |
| **DS1 / DS2** | Types `DS1`/`DS2` (catégorie DEVOIR) ; formule matière inchangée (MI + D1 + D2) ÷ 3 ; moyenne annuelle = (S1+S2)/2 ou (T1+T2+T3)/3 — **pas** (S1+2·S2)/3 | `average-engine.ts`, seed |
| **Appel par créneau** | Défaut **ON** (matin / après-midi) — régime discontinu primaire | `attendanceBySlot=1`, bulk + UI |
| **Bulletin si impayé** | Défaut **OFF** (notes MESTFP 2017/2025) ; opt-in commercial `holdBulletinIfUnpaid=1`. Retenir = ne pas **remettre à la famille** (parent, élève) ; direction et enseignants le voient toujours. Frais obligatoires seulement. Même règle sur toutes les routes de bulletin | `lib/finance/bulletin-hold.ts` |
| **Choix d'échéance parent** | Défaut **OFF** (chronologique) ; opt-in `parentMayPickInstallment` | initiate + pay + espace parent |
| **Essai 30 j** | Écritures **du personnel** bloquées si essai échu / PAST_DUE / CANCELED (`SUBSCRIPTION_BLOCKED`), après les contrôles d'accès. Jamais bloqués : parents et élèves (un parent paie l'école, pas la plateforme), compte et droits (mot de passe, 2FA, RGPD, notifications). Base injoignable → écriture autorisée (contrôle commercial) | `createApiHandler` |
| **Rôle exercé** | Avec plusieurs rôles, la route voit le rôle accordé **dans l'école active** (DIRECTOR à A + TEACHER à B → TEACHER à B), de préférence celui qui ouvre la route | `actingRoleAtSchool`, `createApiHandler` |
| **UI transfert** | Bouton *Transférer* sur fiche élève ; même `organizationId` obligatoire ; fiche **et** compte basculés ; refus tant qu'un paiement en ligne vers l'école d'origine est en attente | `student-transfer-dialog.tsx`, `transfer.ts` |
| **Grille publique** | Créée seulement si la table est vide ; jamais d'écriture par-dessus un prix réglé dans la console root | `ensureCanonicalPlans`, `public/plans` |
| **Types DS à la création** | DS1 / DS2 / COMP / IE créés au provisioning d'une école | `provisioning.ts` |

## 9ter. Tranché le 2026-12-03 (bouclage des fonctions partielles)

| Décision | Règle |
|---|---|
| **Signature des bulletins** | Le chef d'établissement dépose une fois l'image de sa signature et le cachet de l'école. Après validation du conseil de classe, il clique « Signer les bulletins de la classe » : chaque bulletin est scellé (empreinte du contenu) et porte un code QR vérifiable publiquement, sans donnée personnelle |
| **Signataires** | Le chef d'établissement, ou le censeur / directeur des études **par délégation explicite**, tracée (qui, quand, pour quelle période) |
| **Modèle de bulletin** | ~~Trois modèles + réglages~~ — **remplacé le 2026-12-07**, voir §9quinquies |
| **Numérotation des reçus** | Par école et par année scolaire, attribuée à la validation du paiement : `2026-2027/000123`. Remboursements dans une série à part : `AV-2026-2027/000004`. Jamais réutilisée ni modifiée |
| **Paie** | Calcul automatique (CNSS salarié et employeur, risques professionnels, VPS, ITS par tranches, redevance ORTB) avec **taux configurés par l'établissement** ; valeurs officielles béninoises préremplies |
| **Assistant** | Moteur local déterministe couvrant les questions courantes de chaque rôle + brouillons d'appréciations ; aucun service externe |
| **Application** | Connexion par numéro de téléphone (code SMS) en plus de l'e-mail ; installation sur téléphone (PWA, pas d'application native : décision 2026-07-04) ; consultation hors connexion étendue |

## 9quater. Tranché le 2026-12-06 (bouclage)

| Décision | Règle |
|---|---|
| **Dossier médical** | L'élève lit le sien ; le parent **lit et complète** celui de ses enfants (création, contacts d'urgence). Vaccinations et allergies restent saisies par le personnel de santé et la direction. Accès borné à ses propres enfants et tracé |
| **Échéances fiscales** | Réglables **par école** (libellé, jour, mois ou mensuel) ; aucune échéance affichée par défaut |
| **Paie : valeurs préremplies** | Valeurs béninoises en vigueur, toutes modifiables : ITS par tranches (CGI art. 125), CNSS, **VPS 2 % pour l'enseignement privé** (4 % sinon), ORTB 1 000 F en mars et 3 000 F en juin. Points à confirmer : `docs/conformite/TEXTES_BENIN_2026-12-06.md` §2 |
| **Connexion par téléphone** | Parents et élèves : code SMS de 6 chiffres, valable 10 min, 5 essais, en plus de l'e-mail. Le personnel garde mot de passe + 2FA, jamais le code seul |
| **Hors-ligne étendu** | Emploi du temps, notes, devoirs, solde et historique des paiements, derniers bulletins. **Jamais le médical.** Effacé à la déconnexion et après 7 jours sans connexion |
| **Délégation de signature** | Accordée pour **une période scolaire** précise, révocable à tout moment par le chef d'établissement, tracée |
| **Seuil d'exclusion** | Seuil bas réglable par école et par cycle (défauts à confirmer : 6,50 collège, 7,50 lycée, arrêté 012/MESTFP du 7 février 2020). Sous ce seuil, le conseil voit « exclusion proposée » ; la décision reste humaine |
| **Gratuité des filles (public)** | Pas maintenant : les clients visés sont des écoles privées |
| **Facture normalisée (e-MECeF)** | Raccordement codé d'après le manuel public de la DGI, jeton par école (comme FedaPay), **désactivé tant qu'aucun jeton n'est saisi** ; recette réelle à l'obtention de l'accès DGI |
| **Base de l'ITS** | Brut arrondi au millier inférieur par défaut, avec un réglage « déduire la CNSS salariale » ; à confirmer par un comptable |

## 9quinquies. Tranché le 2026-12-07 (bulletin = modèle de l'école)

| Décision | Règle |
|---|---|
| **Modèle de l'école** | Chaque école dépose **son bulletin habituel vierge (PDF)**. Une seule fois, on y **place** chaque information (élève, classe, ligne de chaque matière, colonnes, moyennes, signature) en cliquant sur l'aperçu. Ensuite, **tous** les bulletins de l'école sont produits sur ce modèle |
| **Contenu d'une ligne de matière** | Coefficient, moyenne des interrogations (MI), devoir 1, devoir 2, moyenne de la matière. Rien d'autre |
| **Bas du bulletin** | Moyenne générale, **rang dans la classe** (avec l'effectif), **moyenne annuelle** sur le dernier bulletin de l'année, **signature, cachet et QR** de vérification |
| **Hors du bulletin** | Absences, retards, incidents, décision du conseil, appréciations, moyennes de la classe, plus faible et plus forte moyenne, période précédente |
| **Un modèle par cycle et par niveau** | Primaire, **premier cycle du secondaire (collège, 6e–3e)** et **second cycle (lycée, 2nde–Tle)** ont chacun leur bulletin ; **chaque niveau** (6e, 5e…, et au lycée chaque série) peut avoir le sien. Un modèle est rattaché à un cycle et aux niveaux (et séries) qu'il couvre ; il ne sert **jamais** à une classe d'un autre cycle (étanchéité primaire / collège / lycée). L'écran indique les classes qui n'ont pas encore de modèle |
| **École sans modèle** | Un bulletin standard simple, avec exactement le contenu ci-dessus, en attendant son modèle |
| **Lecture du modèle** | L'école dépose un bulletin vierge OU déjà rempli (PDF, image ou scan). L'application reconnaît seule les intitulés (Coef, MI, Devoir 1/2, Moyenne, Moyenne générale, Rang, Effectif, Moyenne annuelle, Nom, Classe, Période, zone de signature) et les matières (abréviations comprises). Lecture 100 % locale (ADR-0012) |
| **Zéro erreur** | Rien n'est deviné en silence : aucun bulletin n'est produit tant que le modèle n'est pas **prouvé** — soit chaque nombre d'un bulletin d'exemple déjà rempli concorde avec le calcul de l'application, soit chaque case a été confirmée sur l'aperçu. Avant chaque impression : refus expliqué si une matière, une case ou une note manque, ou si un texte ne tient pas |
| **Rendu fidèle** | Le PDF de l'école est le **fond** du bulletin, tel quel : logo, « République du Bénin », ministère, nom de l'école, traits du tableau sont conservés à l'identique. Les anciennes valeurs d'un bulletin déjà rempli sont **effacées avant** l'écriture, uniquement à l'intérieur des cases de valeurs (jamais les bordures, intitulés ou en-têtes). Valeurs centrées dans leur case, réduites si besoin, virgule française |
| **Un format par niveau** | Primaire, premier cycle (collège) et second cycle (lycée) ont chacun leur format, et chaque niveau peut avoir le sien. Un modèle est rattaché à des niveaux (ou à tout un cycle, ou à une série du lycée) ; le plus précis l'emporte (série > niveau > cycle) ; jamais un même modèle pour le primaire et le secondaire. L'écran montre, niveau par niveau, le modèle utilisé ou le bulletin standard |
| **Bulletin d'exemple rempli** | Sur un bulletin rempli, rien ne distingue avec certitude une donnée de l'élève d'exemple d'un texte de l'école (téléphone, date…). Les textes hors des cases non reconnus comme texte du modèle sont donc **présentés à l'école** (« garder » / « effacer ») : ceux qui contiennent un chiffre, une date, un nom ou qui suivent un intitulé hors bulletin (naissance, parent, téléphone, mention, absences…) sont pré-cochés « effacer ». Aucun bulletin ne sort tant que cette étape n'est pas validée. Un bulletin vierge n'a pas cette étape |
| **Rien gardé sans accord** (2026-12-08) | Pour TOUT modèle, vierge ou rempli : seuls les intitulés reconnus avec certitude et les noms de matières exacts sont gardés d'office. Tout autre texte et **toute image** sont présentés une fois à l'école (« garder » / « effacer »), pré-cochés « effacer » s'ils ressemblent à une donnée d'élève (chiffre, date, nom, photo d'identité…). « Effacer » retire réellement l'élément du fichier. Des dessins dans les cases font refuser le modèle. Le traitement des fichiers déposés est borné et isolé : un fichier piégé ne doit jamais faire tomber le serveur |

