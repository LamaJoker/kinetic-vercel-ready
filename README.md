# ⚡ Kinetic — Performance OS

> Gamifie tes routines. Gagne des XP. Progresse chaque jour.

[![CI](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/ci.yml/badge.svg)](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/ci.yml)
[![CodeQL](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/codeql.yml/badge.svg)](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/codeql.yml)
[![Tests](https://img.shields.io/badge/tests-1274%20passing-brightgreen)](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/badge/coverage-98%25%20lines-brightgreen)](#-tests)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PWA](https://img.shields.io/badge/PWA-installable-5a0fc8?logo=pwa&logoColor=white)](#-pwa)
[![License](https://img.shields.io/badge/license-MIT-blue)](#-licence)

Application mobile PWA progressive pour la productivité et le fitness, construite avec Alpine.js, TypeScript et Supabase.

---

## Installer l'application

- **Android** : APK dans les [versions](https://github.com/LamaJoker/kinetic-vercel-ready/releases) ; voir [`ANDROID.md`](ANDROID.md) ; montre Garmin : [`docs/android.md`](docs/android.md).
- **iPhone** : `.ipa` dans les mêmes versions, à installer gratuitement avec AltStore ou SideStore ; voir [`docs/iphone.md`](docs/iphone.md).

## Santé et montres

- **Android** : Health Connect (pas, sommeil par phases, FC au repos, VFC, pesées, activités, calories).
- **iPhone** : Apple Santé par l'app Raccourcis, avec un compte Apple gratuit (v9.34) ; raccourcis décrits dans [`docs/raccourcis/`](docs/raccourcis/). L'accès HealthKit direct demande un compte développeur payant.
- **Garmin** (v9.35) : par Health Connect et par la clé API Personal Garmin (Body Battery, stress, VFC), sur iPhone et Android ; voir [`docs/android.md`](docs/android.md).

Les données arrivent dans Récupération, Séances, Pesées et la routine ; une saisie à la main n'est jamais remplacée.

## 👀 Aperçu

| Séance du jour                                                                                                                                                                             | Chargement de barre                                                                                                                                                          | Progression                                                                                                                                                                | Poids corporel                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://raw.githubusercontent.com/LamaJoker/kinetic-vercel-ready/ux-shots/f790951/demo/01-dashboard.png" width="200" alt="Tableau de bord : séance du jour et semaine en cours"> | <img src="https://raw.githubusercontent.com/LamaJoker/kinetic-vercel-ready/ux-shots/f790951/demo/12-plates.png" width="200" alt="Barre chargée aux couleurs de compétition"> | <img src="https://raw.githubusercontent.com/LamaJoker/kinetic-vercel-ready/ux-shots/f790951/demo/07-progression.png" width="200" alt="Courbe e1RM et bilan de la semaine"> | <img src="https://raw.githubusercontent.com/LamaJoker/kinetic-vercel-ready/ux-shots/f790951/demo/09-bodyweight.png" width="200" alt="Courbe de poids corporel"> |

**Essayer sans compte :** ouvre l'app, puis sur l'écran de démarrage choisis **Voir la démo**. Kinetic se remplit avec 8 semaines d'entraînement fictives (Push/Pull/Legs, pesées, mensurations). Tout s'efface depuis le profil.

**Étude de cas :** [comment la synchro hors-ligne a été rendue fiable](docs/case-study-sync.md).

**Android :** l'APK est publié dans les [Releases](https://github.com/LamaJoker/kinetic-vercel-ready/releases/latest).

Les captures sont régénérées automatiquement à chaque push sur une branche `ux/**` (workflow `ux-screenshots`).

## 🏗️ Architecture

```
kinetic/
├── apps/
│   └── web/                    # Application principale (Alpine.js + Vite)
│       ├── public/             # Assets statiques + SW + manifest
│       └── src/
│           ├── lib/            # Utilitaires (analytics, performance, security, sync)
│           ├── pages/          # Fragments HTML Alpine.js
│           ├── stores/         # Stores Alpine (xp, auth, offline)
│           ├── deps.ts         # Injection de dépendances
│           └── main.ts         # Point d'entrée
├── packages/
│   ├── core/                   # Domaine métier pur (logique + ports)
│   └── adapter-web/            # Implémentations (IDB, Supabase, outbox de synchro)
├── supabase/
│   └── migrations/             # SQL migrations versionnées
├── tests/
│   ├── unit/                   # Vitest — moteurs XP, streak, CRDT, sécurité
│   ├── integration/            # Vitest — HybridStorage
│   └── e2e/                    # Playwright — scénarios critiques
└── scripts/
    └── generate-icons.mjs      # Génération icônes PWA
```

### Stack technique

| Couche  | Choix                               | Raison                            |
| ------- | ----------------------------------- | --------------------------------- |
| UI      | Alpine.js 3                         | Léger, réactif, zéro build requis |
| Build   | Vite 5 + TypeScript 5.5             | ESM natif, HMR instantané         |
| Storage | IndexedDB (idb-keyval) + Supabase   | Offline-first + sync cloud        |
| Auth    | Supabase Auth (Google + Magic Link) | Clé en main, sécurisé             |
| Deploy  | Vercel (CDG1 — Paris)               | Edge network, CI intégrée         |
| Tests   | Vitest + Playwright                 | Rapides, fiables, E2E réel        |

---

## 🚀 Démarrage rapide

### Prérequis

- Node.js 20+
- pnpm 9+
- Compte Supabase (optionnel pour le dev)

### Installation

```bash
# 1. Cloner et installer
git clone https://github.com/LamaJoker/kinetic-vercel-ready.git
cd kinetic-vercel-ready
pnpm install

# 2. Configurer les variables d'environnement
cp .env.example apps/web/.env.local
# Éditer apps/web/.env.local avec tes clés Supabase

# 3. Lancer en développement
pnpm dev
# → http://localhost:3000
```

> **Mode sans backend** : sans variables Supabase, l'app fonctionne entièrement en mode "invité" avec stockage IDB local.

### Générer les icônes PWA

```bash
pnpm icons
# Produit apps/web/public/icons/*.png
```

---

## 🗄️ Base de données

### Configuration Supabase

1. Créer un projet sur [supabase.com](https://supabase.com)
2. Copier `URL` et `anon key` dans `.env.local`
3. Appliquer les migrations :

```bash
# Via Supabase CLI (applique 001 → 009 dans l'ordre)
supabase link --project-ref <ref>
supabase db push

# Ou manuellement via SQL Editor : coller chaque fichier de
# supabase/migrations/ dans l'ordre numérique (001 → 009).
```

### Activer Google OAuth

1. Supabase Dashboard → Authentication → Providers → Google
2. Créer un projet Google Cloud avec OAuth credentials
3. Ajouter `https://xxxx.supabase.co/auth/v1/callback` comme redirect URI

---

## 🧪 Tests

```bash
# Tests unitaires + intégration (avec coverage)
pnpm coverage

# Tests unitaires en watch mode
pnpm test:watch

# UI interactive Vitest
pnpm test:ui

# Tests E2E (lance le serveur automatiquement)
pnpm e2e

# E2E avec interface graphique
pnpm e2e:ui

# E2E en mode headed (voir le navigateur)
pnpm e2e:headed
```

### Couverture réelle (CI bloquant)

`1274 tests` répartis sur `85 fichiers` — couverture mesurée sur le domaine métier (`packages/*/src` + `apps/web/src`, hors UI/adapters couverts en E2E) :

| Métrique   | Seuil CI | Réel   |
| ---------- | -------- | ------ |
| Lines      | 70%      | 97.78% |
| Statements | 70%      | 97.78% |
| Functions  | 72%      | 97.57% |
| Branches   | 84%      | 91.26% |

> **Périmètre** : les pages Alpine (`apps/web/src/pages`), les adapters d'infrastructure (IndexedDB, Supabase) et le bootstrap (`main.ts`, `router.ts`) sont exclus de la couverture unitaire car testés via Playwright E2E. Le cœur métier (domaine, usecases, stores) atteint ~98%.

---

## 📦 Build & Déploiement

### Build local

```bash
pnpm build
pnpm preview  # Tester le build en local → http://localhost:4173
```

### Déploiement Vercel

```bash
# Première fois
vercel login
vercel link

# Configurer les variables d'env dans Vercel Dashboard
# Settings → Environment Variables :
# VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_PUBLIC_SITE_URL
# (aucune clé serveur : l'app Vercel est 100 % statique)

# Deploy production
vercel --prod
```

### Variables Vercel requises

Se référer à `.env.example` (unique source de vérité — copier vers `apps/web/.env.local`).

| Variable                 | Scope  | Description                                                                               |
| ------------------------ | ------ | ----------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`      | Client | URL projet Supabase                                                                       |
| `VITE_SUPABASE_ANON_KEY` | Client | Clé anonyme Supabase                                                                      |
| `VITE_PUBLIC_SITE_URL`   | Client | URL canonique, facultative (apps : relais OAuth ; sinon lien profond, voir DEPLOYMENT.md) |

> ⚠️ Ne mets **jamais** `SUPABASE_SERVICE_ROLE_KEY` dans Vercel : aucun code ne s'exécute côté serveur sur Vercel. Elle vit uniquement dans les secrets des Edge Functions Supabase (injectée automatiquement).

---

## ✅ CI/CD

Le pipeline GitHub Actions (`/.github/workflows/ci.yml`) exécute sur chaque push :

1. **Lint** — ESLint (dont interdiction des magic-strings `kinetic:`) + Prettier
2. **TypeScript** — `tsc --build` strict
3. **Audit dépendances** — `pnpm audit --prod` (informatif)
4. **Tests unitaires** — Vitest avec coverage (scope : `packages/*` + `apps/web/src/*`)
5. **Tests E2E** — Playwright sur Chrome mobile **et Safari/WebKit (iOS)**
6. **Build prod** — Vite build complet
7. **Lighthouse** _(PR uniquement)_ — Scores min : 85% perf, 90% a11y, 90% PWA

---

## 🔒 Sécurité

- **CSP** via `vercel.json` — `script-src 'self'` sans `unsafe-eval` grâce au build `@alpinejs/csp`
- **RLS** Supabase activée et forcée sur **toutes** les tables, droits minimaux, `anon` sans accès aux données (migration 011, testé par `pnpm test:sql` ; voir `docs/architecture/security.md`)
- **Quota** 20 000 clés / 50 MB par utilisateur (migration 009)
- **Plan Pro vérifié côté serveur** : table `entitlements` en lecture seule pour le client, revérifiée par l'Edge Function `ai-coach` (quota atomique 10 req/h)
- **Rate limiting** client-side (magic link : 3 / 5min) + quotas SQL atomiques pour les Edge Functions (`consume_ai_quota`, `consume_rate_limit`)
- **Sanitization** HTML-entity-encoding (whitelist) sur toutes les entrées utilisateur
- **HTTPS** forcé via HSTS (max-age: 2 ans)

---

## 📱 PWA

Kinetic est installable comme app native :

- **Android** : "Ajouter à l'écran d'accueil" dans Chrome
- **iOS** : Partager → "Sur l'écran d'accueil" dans Safari
- **Desktop** : Icône d'installation dans la barre d'adresse

Fonctionnalités offline :

- Lecture des données depuis IndexedDB
- Complétion de tâches sans connexion
- Synchronisation automatique au retour online

---

## 🗺️ Roadmap

Version actuelle : **9.35.0**. Détail dans [`ROADMAP.md`](ROADMAP.md).

- ✅ Entraînement : séances, montée en charge expliquée (v9.29), historique par séance d'origine (v9.30), muscles principal et secondaires (v9.31)
- ✅ Récupération : Mobilité avec routines guidées et schémas animés (v9.28, v9.32)
- ✅ Santé : Health Connect, Apple Santé via Raccourcis (v9.34), Garmin (v9.35)
- 📋 À venir : coach transversal (entraînement, poids, sommeil, FC, VFC, Body Battery, nutrition), qui distingue mesures, déclarations et interprétations, sans diagnostic

---

## 📄 Licence

MIT — © 2026 Kinetic
