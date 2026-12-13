<div align="center">
  <img src="public/logo.png" alt="EduPilot Logo" width="200"/>
  <h1>🎓 EduPilot - The Ultimate SaaS for Academic Excellence</h1>
  <p><em>World-Class School Management System • "Academic Luxe" Design • Fully GDPR Compliant</em></p>

  [![Next.js](https://img.shields.io/badge/Next.js-16.1-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
  [![Prisma](https://img.shields.io/badge/Prisma-6.19-2D3748?style=for-the-badge&logo=prisma)](https://www.prisma.io/)
  [![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-38B2AC?style=for-the-badge&logo=tailwind-css)](https://tailwindcss.com/)
  [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?style=for-the-badge&logo=postgresql)](https://www.postgresql.org/)
</div>

<br />

## 🌟 Introduction

**EduPilot** n'est pas qu'un simple logiciel de gestion scolaire. C'est un véritable écosystème SaaS (Software as a Service) pensé pour propulser les établissements éducatifs vers l'excellence. Conçu avec l'esthétique **"Academic Luxe"** (tons sombres profonds, accents dorés, interfaces épurées "Glassmorphism"), EduPilot offre une expérience utilisateur premium, digne des plus prestigieuses institutions.

Le système est **multi-tenant** (gestion native de plusieurs écoles indépendantes), hautement sécurisé (MFA, RBAC granulaire), conçu pour la souveraineté des données (droits d'accès, d'effacement et de portabilité intégrés ; démarches auprès de l'APDP du Bénin à accomplir par chaque école, voir `docs/conformite/`), et embarque des fonctionnalités d'intelligence artificielle avancées.

---

## 🏗 Architecture & Stack Technique Haute Performance

EduPilot est construit sur les standards les plus récents et exigeants de l'industrie :

- **Framework Core :** Next.js 16 (App Router, Server Actions, Middleware Edge)
- **Langage :** TypeScript (End-to-end type safety)
- **Base de données relationnelle :** PostgreSQL managée via **Prisma ORM**
- **Mise en cache & Rate Limiting :** cache mémoire borné + état partagé dans PostgreSQL (aucun Redis)
- **Styling & UI :** Tailwind CSS + Radix UI (animations en CSS, aucune bibliothèque d'animation)
- **Validation & Sécurité :** Zod (Validation stricte des schémas), NextAuth.js v5 (Authentification & Sessions)
- **Infrastructure :** Docker / Docker-compose / Déploiement PM2
- **Testing :** Vitest (Unit) & Playwright (E2E)

---

## 👥 Un Écosystème Multi-Profils (RBAC)

EduPilot connecte tous les acteurs de la vie éducative avec des tableaux de bord et des fonctionnalités adaptés sur mesure.

### 1. 🌐 Super Admin (Master Control)
Le *Dieu* du système. Il pilote le SaaS dans son intégralité.
* **Master Dashboard :** Statistiques globales, MRR (Revenus globaux), Croissance utilisateurs.
* **Onboarding d'écoles :** Création et configuration instantanée de nouveaux établissements clients.
* **Surveillance Système :** Logs d'audit universels, intégrité du cache, rétention de données automatisée.

### 2. 🏛️ School Admin & Director (Gestion d'Établissement)
Les pilotes de la scolarité pour leur établissement spécifique.
* **Configurations Académiques :** Années scolaires, trimestres, matières, barèmes.
* **Ressources Humaines & Finance :** Affectation des professeurs, suivi des paiements (facturation, échéanciers, portefeuilles), alertes d'impayés.
* **Scolarité :** Gestion des exclusions, changements de classe, diplomation, passage d'année.

### 3. 👨‍🏫 Professeurs / Enseignants
La salle de classe numérique au creux des mains.
* **LMS (Learning Management System) Complet :** Création de leçons interactives, upload de ressources, gestion des devoirs.
* **Cahier de Textes & Notes :** Saisie ultra-rapide des notes, calculs de moyennes automatiques, validation des livrets scolaires.
* **Assiduité & Comportement :** Appel numérique quotidien, signalement d'incidents, attribution de bons points (Gamification/Achievements).
* **Communication :** Messagerie directe avec les parents et les élèves.

### 4. 👨‍🎓 Étudiants / Élèves
L'expérience académique augmentée.
* **Dashboard Premium :** Vue d'ensemble sur l'emploi du temps, les devoirs à venir, le classement et les performances.
* **Learning Hub :** Accès aux cours en ligne, passage d'examens dématérialisés avec timer et auto-correction.
* **Tickets Cantine & Emprunts :** Suivi des QR Codes de restauration et de la bibliothèque.
* **Assistant IA 100 % local :** questions en français sur les données de l'établissement (élèves à risque, prévisions, orientation, appel, emploi du temps, devoirs, paiements), sans modèle externe ni clé à configurer.

### 5. 👨‍👩‍👧‍👦 Parents
Implication totale sans friction.
* **Portail Famille :** Visualisation des enfants multiples sous le même compte.
* **Suivi en temps réel :** Notifications push (ou SMS/Email via webhooks) pour les absences, les sanctions ou les excellentes notes.
* **Espace Financier :** Consultation des échéances, paiement en ligne, reçus de scolarité.

---

## 🚀 Modules Clés & Fonctionnalités Détaillées

### 📚 Pédagogie & Évaluations
- **Système de Notation Dynamique :** Support de multiples types d'évaluations (Contrôles continus, partiels, examens blancs) avec coefficients personnalisables.
- **Génération de Bulletins :** Génération PDF ultra-rapide des livrets scolaires avec graphiques d'évolution, appréciations, et signatures électroniques.
- **LMS Intégré :** Cours structurés en chapitres, devoirs remis en ligne avec feedbacks interactifs.

### 💰 Finance & Comptabilité
- **Flexibilité de Paiement :** Scolarité forfaitaire ou plans de versements (Installments).
- **Trésorerie :** Gestion des paiements en espèces (cash-desk) et paiements électroniques via Webhooks de passerelles de paiement.
- **Rapports Financiers :** Export Excel de la balance, suivi des relances, gestion des bourses (Scholarships).

### 🏥 Santé & Sécurité (Health/Discipline)
- **Dossiers Médicaux :** Suivi des allergies, groupes sanguins, contacts d'urgence, et journal des vaccinations.
- **Discipline :** Enregistrement des incidents de comportement, conseils de discipline, rappels à l'ordre, et sanctions hiérarchisées.

### 🔒 Protection des données et sécurité
Les outils de conformité sont dans l'application ; les démarches légales (déclaration APDP, contrats de sous-traitance) restent à accomplir par chaque école.
- **Portabilité (Art 15 & 20) :** Extraction "One-Click" d'absolument TOUTES les données d'un utilisateur au format JSON.
- **Droit à l'Oubli (Art 17) :** Module d'anonymisation interactif de la base de données (hashing réversible, destruction des traces, maintien de l'intégrité comptable).
- **Politiques de Rétention :** Jobs de nettoyage stricts (ex: suppression des logs serveur ou des brouillons de messages après *X* années).
- **Surveillance :** Rate Limiting au niveau Endpoint (état partagé PostgreSQL), protections CSRF, et Content-Security-Policy strictes via le Edge Middleware. Les actions sensibles sont tracées dans le journal d'audit.

---

## 🛠 Guide de Déploiement Rapide (Getting Started)

L'environnement de développement a été pensé pour être lancé en un minimum de frictions.

### 1. Prérequis
- Node.js `24.x` (LTS, comme `.nvmrc` et l'image Docker)
- PostgreSQL `15+`
- Docker (recommandé : l'image de production fait tout le reste)

### 2. Installation Locale

#### Option A : Avec Docker (Recommandé)

```bash
# Cloner le dépôt
git clone https://github.com/votre-org/edupilot.git
cd edupilot

# Configurer l'environnement
cp .env.example .env
# Éditer .env avec vos valeurs

# Démarrer avec Docker Compose (les migrations sont appliquées au démarrage)
docker compose up -d
```

L'entrypoint de l'image lance `prisma migrate deploy` puis le serveur : une
base vide devient une base à jour sans intervention. **Aucun seed** : la
première personne se crée depuis l'interface (§ *Démarrage à vide*).

#### Option B : Installation manuelle

```bash
# Cloner et installer les dépendances
git clone https://github.com/votre-org/edupilot.git
cd edupilot
npm install

# Configurer l'environnement
cp .env.example .env
# Éditer .env (DATABASE_URL, NEXTAUTH_SECRET, etc.)

# Générer le client Prisma et appliquer les migrations
npx prisma generate
npx prisma migrate deploy
```

`prisma db push` ne convient qu'à un essai jetable : il ne laisse aucune trace
dans `_prisma_migrations`, et la base ne peut plus être mise à jour ensuite.
Pour reprendre une base déjà créée ainsi, voir [docs/MIGRATIONS.md](docs/MIGRATIONS.md).

### 3. Démarrage à vide (installation réelle)

Une installation destinée à de vraies personnes part d'une **base vide**, sans
seed et sans SQL à la main. Tout se fait depuis l'interface :

1. `prisma migrate deploy` (ou `docker compose up -d`, qui le fait) ;
2. ouvrir `/setup` → création du **premier super-administrateur** ;
3. établissement, année scolaire, périodes, niveaux, classes, matières ;
4. comptes (un par un ou par import CSV/Excel) ;
5. première saisie de notes, puis consultation par un parent.

Tout compte créé par un tiers reçoit un mot de passe provisoire **unique**,
à changer à la première connexion.

### 3 bis. Jeu de démonstration (développement uniquement)

```bash
npm run db:seed   # 3 écoles, ~2 700 comptes, ~130 000 notes
```

Le seed **refuse de s'exécuter** sur une base qui ne porte pas le marqueur
`edupilot:disposable` (`scripts/lib/disposable-guard.mjs`). C'est un
garde-fou vérifié par le script, pas une convention : les comptes de
démonstration et leur mot de passe unique ne peuvent pas apparaître sur une
base réelle. Pour marquer une base jetable : `node scripts/db/mark-disposable.mjs`.

### 4. Lancement du Serveur de Développement

```bash
npm run dev
# L'application sera disponible sur http://localhost:3000
```

### 5. Scripts disponibles

```bash
npm run dev              # Développement avec hot-reload
npm run build            # Build de production
npm run start            # Démarrage production (avec les préchargements requis)
npm run test             # Tests unitaires et d'API (Prisma mocké)
npm run test:integration # Tests sur un VRAI PostgreSQL jetable (isolation, listes, volume)
npm run test:e2e         # Tests E2E Playwright
npm run lint             # Vérification ESLint
npm run type-check       # Vérification TypeScript
npm run db:studio        # Interface Prisma Studio
npm run docs:openapi     # Régénère docs/openapi.json depuis le code et les schémas Zod
npm run cron:automation  # Déclenche les relances (voir docs/EXPLOITATION.md)
npm run cron:retention   # Déclenche la purge de conservation (--dry pour un aperçu)
```

> `npm run start` charge deux préchargements Node indispensables :
> l'adresse client de confiance (sans elle, les limites de débit ne
> distinguent plus les clients) et l'arrêt propre sur SIGTERM. En production,
> le serveur **refuse de démarrer** sans le premier.

---

## 🚢 Déploiement Production

EduPilot est optimisé pour la production avec plusieurs options de déploiement.

### Option 1 : Docker (Recommandé)

```bash
# Build et déploiement avec Docker Compose
docker-compose -f docker-compose.yml up -d --build

# Vérifier les logs
docker-compose logs -f app

# Santé de l'application (route publique, sans session)
curl https://votre-domaine.com/api/health
```

### Option 2 : PM2

```bash
# Type check et validation
npm run type-check
npx prisma validate

# Build Next.js
npm run build

# Démarrer avec PM2
pm2 start ecosystem.config.js --env production

# Monitoring
pm2 monit
```

### Option 3 : Plateformes Cloud

- **Vercel** : Push sur GitHub et connecter le repository
- **Railway** : `railway up`
- **AWS/Azure/GCP** : Voir [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

### CI/CD

Pipeline GitHub Actions configuré pour :
- ✅ Lint & Type check automatique
- ✅ Tests unitaires et E2E
- ✅ Build de production
- ✅ Security audit
- ✅ Déploiement automatique

Voir [.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml)

---

## 📚 Documentation

Documentation complète disponible dans le dossier `/docs` :

- 📖 **[Spécification OpenAPI](docs/openapi.json)** — générée depuis le code et
  les schémas Zod (`npm run docs:openapi`), servie par `/api/docs`. 287 chemins.
- 🔧 **[Exploitation](docs/EXPLOITATION.md)** — variables de production, démarrage,
  migrations, sauvegarde et restauration, tâches planifiées, rotation des secrets,
  conduite à tenir si la base tombe.
- 🗄️ **[Migrations](docs/MIGRATIONS.md)** — procédure, et reprise d'une base créée par `db push`.
- 🚀 **[Deployment Guide](docs/DEPLOYMENT.md)** — Docker, PM2, cloud.
- 🏗️ **[Architecture](docs/ARCHITECTURE.md)** — stack technique, modèle de données.
- 👥 **[Contributing Guide](docs/CONTRIBUTING.md)** — comment contribuer au projet.
- 📐 **[Inventaire de l'interface](docs/design/INVENTAIRE_UI.md)** — état des pages,
  composants et jetons (constat, avant refonte).
- 🧾 **[Dette technique](TECH_DEBT.md)** — ce qui est connu, mesuré et assumé.

### Ressources supplémentaires

- **Prisma Studio** : `npm run db:studio` - Interface graphique pour la base de données
- **Type Documentation** : Types TypeScript auto-générés dans `/src/types`
- **Component Library** : Composants UI réutilisables dans `/src/components/ui`

---

## 🧪 Tests & Qualité

### Tests Unitaires (Vitest)

```bash
# Lancer les tests
npm run test

# Tests en mode watch
npm run test:watch

# Coverage report
npm run test:coverage
```

### Tests E2E (Playwright)

```bash
# Lancer les tests E2E
npm run test:e2e

# Mode UI interactif
npm run test:e2e -- --ui

# Tests sur différents navigateurs
npm run test:e2e -- --project=firefox
```

### Qualité du Code

```bash
# Linting
npm run lint

# Type checking
npm run type-check

# Vérification complète (avant commit)
npm run lint && npm run type-check && npm run test
```

---

## ⚡ Performance & Optimisation

EduPilot est optimisé pour des performances maximales :

### Métriques de performance

Cibles produit (à re-mesurer sur chaque environnement de prod) :

- ⚡ **TTFB** : cible < 200 ms (dépend de l’hébergeur / cold start)
- 🎨 **FCP** : cible < 1,8 s
- 🖼️ **LCP** : cible < 2,5 s
- ⚙️ **TTI** : cible < 3,8 s

Mesures de référence déjà observées en labo (build prod, dashboards seedés,
Playwright + Performance API, 2026-06) : LCP dashboards ~116–160 ms, CLS 0,
JS gzip dashboards ~345–459 Ko. Ces chiffres ne sont **pas** des garanties SLA.

### Optimisations implémentées

- ✅ **Server-Side Rendering** avec React Server Components
- ✅ **Cache mémoire borné** (LRU, taux de succès mesuré)
- ✅ **Image optimization** avec next/image
- ✅ **Code splitting** automatique
- ✅ **Lazy loading** des composants
- ✅ **Database indexing** stratégique
- ✅ **Compression** gzip/brotli
- ✅ **CDN-ready** pour les assets statiques

### Monitoring

- 📊 **Journal des erreurs** : erreurs serveur et navigateur, alertes instantanées aux super-administrateurs
- 📈 **Performance Metrics** : API intégrée de monitoring
- 🔍 **Logs structurés** : journal interne (`src/lib/utils/logger.ts`), erreurs conservées en base
- ⚠️ **Alertes** : Email & Slack webhooks

---

## 🔒 Sécurité

EduPilot prend la sécurité très au sérieux :

### Fonctionnalités de sécurité

- 🔐 **Authentification** NextAuth.js avec sessions sécurisées
- 🛡️ **2FA** : Two-Factor Authentication (TOTP)
- 👮 **RBAC** : Role-Based Access Control granulaire
- 🚦 **Rate Limiting** : Protection contre les abus
- 🔒 **CSP** : Content Security Policy stricte
- 🌐 **HTTPS** : Obligatoire en production
- 📝 **Audit Logs** : Traçabilité complète des actions
- 🛡️ **Données personnelles** : export, effacement, portabilité intégrés ; démarches APDP à accomplir par l'école

### Security Headers

```
X-Frame-Options: SAMEORIGIN
X-Content-Type-Options: nosniff
X-XSS-Protection: 1; mode=block
Strict-Transport-Security: max-age=63072000
Content-Security-Policy: (configured)
```

### Audit de sécurité

```bash
# Audit npm packages
npm audit
```

---

## 🎨 Philosophie de Design : "Academic Luxe"

Fini les interfaces ternes des ERP scolaires des années 2000. L'UI d'EduPilot a été craftée avec amour :
- **Dark Mode Natif :** Fond d'écran minéral et composantes `Glassmorphism` superposées.
- **Couleurs :** Accents Or/Ambre (`amber-500` / `yellow-600`) évoquant le prestige académique, contrastant avec des bleus pétrole et ardoise (`slate-900`, `zinc-950`).
- **Composants Radix :** Boutons réactifs, modals fluides, et squelettes de chargement (skeletons) pour ne jamais frustrer l'œil.

---

<p align="center">
  <i>EduPilot — Parce que l'éducation d'excellence nécessite des outils d'excellence.</i><br/>
  Propulsé avec ❤️ par votre équipe d'Agents AI & Ingénieurs.
</p>
