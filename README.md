# ⚡ Kinetic

> Ton carnet d'entraînement, ta nutrition et ta récupération, réunis dans un seul coach prudent.

[![CI](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/ci.yml/badge.svg)](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/ci.yml)
[![CodeQL](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/codeql.yml/badge.svg)](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/codeql.yml)
[![Tests](https://img.shields.io/badge/tests-6737%20passing-brightgreen)](https://github.com/LamaJoker/kinetic-vercel-ready/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/badge/coverage-88%25%20lines-brightgreen)](#-tests)
[![Version](https://img.shields.io/badge/version-10.23.0-ff7a59)](https://github.com/LamaJoker/kinetic-vercel-ready/releases/latest)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/license-MIT-blue)](#-licence)

Application mobile en français pour **Android et iPhone** (Capacitor), aussi utilisable dans le
navigateur : séances et progression de charge, nutrition, poids et mensurations, récupération
avec les données de la montre, et un coach qui croise le tout sans jamais poser de diagnostic.
Construite avec Alpine.js, TypeScript, Vite et Supabase ; tout fonctionne hors ligne.

## 🆕 Nouveau dans la 10.23

**S'entraîner fait avancer « Série en cours »** : une journée compte dès qu'il y a une séance, une routine
de mobilité ou une tâche cochée ; avant, seules les tâches comptaient. Tes jours passés sont recomptés
d'après ton historique, et ton record ne baisse jamais.

**La routine suit ton journal** : « Atteindre ton objectif de protéines » se coche toute seule quand les
repas du jour y arrivent, et se décoche si l'aliment est retiré. La tâche de l'eau affiche ton objectif à
toi, le même sur l'accueil et en Nutrition.

**Le nouvel an sans page vide** : Progression garde le bilan de l'année écoulée jusqu'à ta première séance.

**La même écriture partout** : « 1er janvier », « 2 450 kcal », et les XP annoncés avec leur bonus.

**Nutrition sur petit écran** : les anneaux restent à côté des calories, et la carte ne bouge plus pendant
que le chiffre défile.

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Série&nbsp;en&nbsp;cours&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Protéines&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Routine&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Nouvel&nbsp;an&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.23-serie.jpg" width="183" alt="Accueil après une séance : « Série en cours · 5 jours », « Dernière séance · Tirage B, aujourd’hui »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.23-proteines.jpg" width="183" alt="Nutrition : l’aliment qui atteint l’objectif, « +60 XP — Atteindre ton objectif de protéines »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.23-routine.jpg" width="183" alt="Récupération : « Atteindre ton objectif de protéines » cochée, « Boire 2,75 L d’eau »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.23-nouvel-an.jpg" width="183" alt="Accueil le 1er janvier : « Vendredi 1er janvier », « Ton année 2026 en mouvement »"></td>
  </tr>
</table>

Les versions précédentes, en images : [`ROADMAP.md`](ROADMAP.md#en-images).

## Installer l'application

- **Android** : APK dans les [versions](https://github.com/LamaJoker/kinetic-vercel-ready/releases) ; voir [`ANDROID.md`](ANDROID.md) ; montre Garmin : [`docs/android.md`](docs/android.md).
- **iPhone** : `.ipa` dans les mêmes versions, à installer gratuitement avec AltStore ou SideStore ; voir [`docs/iphone.md`](docs/iphone.md).

## Santé et montres

- **Android** : Health Connect (pas, sommeil par phases, FC au repos, VFC, pesées, activités, calories).
- **iPhone** : Apple Santé par l'app Raccourcis, avec un compte Apple gratuit (v9.34) ; raccourcis décrits dans [`docs/raccourcis/`](docs/raccourcis/). L'accès HealthKit direct demande un compte développeur payant.
- **Garmin** (v9.35) : par Health Connect et par la clé API Personal Garmin (Body Battery, stress, VFC), sur iPhone et Android ; voir [`docs/android.md`](docs/android.md).

Les données arrivent dans Récupération, Séances, Pesées et la routine ; une saisie à la main n'est jamais remplacée.

## 👀 Aperçu

_Captures de la 10.23 en mode démo (données fictives, thème sombre)._

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Accueil&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Séances&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Nutrition&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;Coach&nbsp;:&nbsp;lecture&nbsp;croisée&nbsp;</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/01-accueil.jpg" width="183" alt="Accueil : séance du jour et conseil du coach"></td>
    <td align="center"><img src="docs/screenshots/02-seances.jpg" width="183" alt="Séances : séance du jour, muscles travaillés, reprendre, modèles"></td>
    <td align="center"><img src="docs/screenshots/03-nutrition.jpg" width="183" alt="Nutrition : anneaux calories et macros, ajouter un repas"></td>
    <td align="center"><img src="docs/screenshots/04-lecture-croisee.jpg" width="183" alt="Récupération : forme sur 30 jours et lecture croisée du coach"></td>
  </tr>
</table>

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Progression&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Poids&nbsp;corporel&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Fil&nbsp;des&nbsp;amis&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Exercices&nbsp;en&nbsp;3D&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/05-progression.jpg" width="183" alt="Courbe e1RM par type de séance"></td>
    <td align="center"><img src="docs/screenshots/06-corps.jpg" width="183" alt="Poids actuel, tendance et objectif"></td>
    <td align="center"><img src="docs/screenshots/07-amis.jpg" width="183" alt="Amis : records et séances des amis"></td>
    <td align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/roadmap/10.8-exercice.jpg"><img src="docs/screenshots/roadmap/10.8-exercice.webp" width="183" alt="Fiche du squat : le mannequin fait le geste, muscles en couleur"></picture></td>
  </tr>
</table>

## ✨ Fonctionnalités

- **Séances** : modèles, séance libre ou générée par paires (un exercice en étirement, un en
  contraction), programmes connus suivis avec leurs charges, échauffement ciblé, minuteur de repos,
  mode salle ; les 244 exercices montrés par un mannequin 3D animé, à tourner du doigt, muscles
  travaillés en couleur ; montée en charge expliquée (« Pourquoi ce poids »), « Préc. » et « Dernière
  fois » tirés de la dernière séance du **même modèle**, records (l'égaler n'en est pas un),
  plateaux détectés.
- **Coach transversal** (v9.36) : croise charges, sommeil, FC au repos, VFC, ressenti et contexte
  (nutrition, poids). Il ne propose d'adapter la séance (charges gardées, RPE −1, une série de moins,
  −10 %) que si plusieurs signaux convergent, ou si tu as déclaré une forme basse. « Pourquoi ? »
  distingue **mesure**, **déclaration** et **interprétation**, avec la source et la fiabilité ; jamais
  de diagnostic.
- **Nutrition** : onglet dédié, anneaux calories et macros, journal par repas avec une image par
  aliment, repas écrit en une phrase, aliments et plats courants en français, scanner de code-barres
  (Open Food Facts), historique.
- **Corps** : poids et tendance, mensurations (où passer le mètre, montré en 3D), photos de
  progression.
- **Récupération** : routine du jour (eau, sommeil, pas et protéines se cochent d'après tes saisies et ta
  montre), série de jours, mobilité guidée et montrée en 3D, forme sur 30 jours (« Estimation
  Kinetic »), valeurs de la montre avec leur référence sur 4 semaines.
- **Amis** : invitation par code ou QR, fil des séances et des records de tes amis, 💪 ; séance ou
  profil envoyés par un lien ; rien n'est partagé par défaut.
- **Lisible partout** : thème sombre ou clair, texte agrandi du téléphone suivi sur toutes les pages.
- **Hors ligne et synchronisation** entre appareils (optionnelle, avec un compte).

**Essayer sans compte :** ouvre l'app, puis en haut de l'écran de démarrage choisis **Voir la démo** (proposée tant que l'app est vide). Kinetic se remplit avec 8 semaines d'entraînement fictives (poussée, tirage, jambes ; pesées, mensurations). Tout s'efface depuis le profil, et rien n'en reste.

**Étude de cas :** [comment la synchro hors-ligne a été rendue fiable](docs/case-study-sync.md).

**Android :** l'APK est publié dans les [Releases](https://github.com/LamaJoker/kinetic-vercel-ready/releases/latest).

Les captures du README sont dans [`docs/screenshots/`](docs/screenshots/) (mode démo).

## 🏗️ Architecture

```
kinetic/
├── apps/
│   └── web/                    # Application (Alpine.js + Vite)
│       ├── android/, ios/      # Projets Capacitor : APK et IPA
│       ├── public/             # Fichiers statiques, service worker, manifest
│       └── src/
│           ├── components/     # Morceaux de pages et leur logique
│           ├── lib/            # Partage, santé, sauvegardes, dessins, taille du texte…
│           ├── pages/          # Fragments HTML Alpine.js
│           ├── stores/         # Stores Alpine (auth, synchro, nutrition, vitalité, xp…)
│           ├── deps.ts         # Injection de dépendances
│           └── main.ts         # Point d'entrée
├── packages/
│   ├── core/                   # Domaine métier pur (logique + ports)
│   └── adapter-web/            # Implémentations (IDB, Supabase, outbox de synchro)
├── supabase/
│   ├── functions/              # Edge Functions (suppression de compte, rapports d'erreur)
│   └── migrations/             # SQL migrations versionnées
├── tests/
│   ├── unit/, domain/          # Vitest — règles métier, interface, garde-fous
│   ├── integration/            # Vitest — stockage, synchro, reprise d'une séance
│   ├── sql/                    # Postgres — migrations, droits, quotas
│   ├── e2e/                    # Playwright — parcours sur trois navigateurs
│   └── android/, ios/          # Émulateur Android, simulateur iPhone
└── scripts/                    # Contrôle du poids, dessins générés, publication
```

### Stack technique

| Couche  | Choix                               | Raison                                              |
| ------- | ----------------------------------- | --------------------------------------------------- |
| UI      | Alpine.js 3 (build CSP) + Tailwind  | Léger, réactif, CSP stricte sans `unsafe-eval`      |
| Build   | Vite + TypeScript strict            | ESM natif, lots chargés à la demande                |
| Mobile  | Capacitor 8 (Android, iPhone)       | Une seule base de code, APK et IPA à chaque version |
| Storage | IndexedDB (idb-keyval) + Supabase   | Offline-first + sync cloud                          |
| Auth    | Supabase Auth (Google + Magic Link) | Clé en main, sécurisé                               |
| Deploy  | Vercel (CDG1 — Paris)               | Edge network, CI intégrée                           |
| Tests   | Vitest + Playwright                 | Rapides, fiables, E2E réel                          |

---

## 🚀 Démarrage rapide

### Prérequis

- Node.js 24 (ou 22.22.1 et plus)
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

---

## 🗄️ Base de données

### Configuration Supabase

1. Créer un projet sur [supabase.com](https://supabase.com)
2. Copier `URL` et `anon key` dans `.env.local`
3. Appliquer les migrations :

```bash
# Via Supabase CLI (applique 001 → 014 dans l'ordre)
supabase link --project-ref <ref>
supabase db push

# Ou manuellement via SQL Editor : coller chaque fichier de
# supabase/migrations/ dans l'ordre numérique (001 → 014).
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

# Migrations et droits de la base (Postgres 16 installé)
pnpm test:sql
```

### Couverture réelle (CI bloquant)

`6737 tests` répartis sur `466 fichiers` (décembre 2026, v10.23.0) — couverture mesurée sur `packages/*/src` et `apps/web/src` (hors pages et adapters couverts en E2E) :

| Métrique   | Seuil CI | Réel   |
| ---------- | -------- | ------ |
| Lines      | 86%      | 88.22% |
| Statements | 85%      | 87.37% |
| Functions  | 88%      | 88.95% |
| Branches   | 84%      | 85.33% |

Depuis la 10.21, Vitest 5 compte plus finement : mêmes tests, même code, chiffres plus bas (la 10.20
affichait 91,63 % des lignes) ; voir [`docs/architecture/code-quality.md`](docs/architecture/code-quality.md).

Seuils plus stricts sur le domaine pur (`packages/core/src`) : 98 % des lignes et des fonctions. 532
scénarios Playwright, joués sur trois navigateurs, et à chaque version des tests sur émulateur Android
et simulateur iPhone.

> **Périmètre** : les pages Alpine (`apps/web/src/pages`), les adapters d'infrastructure (IndexedDB, Supabase) et le bootstrap (`main.ts`, `router.ts`) sont exclus de la couverture unitaire car testés via Playwright E2E.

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

GitHub Actions (`.github/workflows/ci.yml`), à chaque envoi sur `main` et à chaque pull request :

1. **Lint** — ESLint (dont interdiction des magic-strings `kinetic:`) + Prettier
2. **TypeScript** — `tsc --build` strict, tests compris
3. **Tests unitaires** — Vitest avec coverage (scope : `packages/*` + `apps/web/src/*`)
4. **Tests SQL** — migrations, droits et quotas sur Postgres 16
5. **Tests E2E** — Playwright sur Chrome mobile, **Safari/WebKit (iOS)** et Chrome de bureau
6. **Build prod** — Vite build complet, poids des fichiers limité (`scripts/check-bundle-size.mjs`)
7. **Lighthouse** — Notes minimales : 85 en performance et référencement, 90 en accessibilité et bonnes pratiques (`.lighthouserc.json`)

À côté : dépendances contrôlées chaque jour (`security.yml`, une faille critique bloque), CodeQL,
essais sur émulateur Android et simulateur iPhone. `apps.yml` fabrique l'APK signé et l'IPA, et ne
publie la version que si la CI du même commit est verte.

---

## 🔒 Sécurité

- **CSP** via `vercel.json` — `script-src 'self'` sans `unsafe-eval` grâce au build `@alpinejs/csp`
- **RLS** Supabase activée et forcée sur **toutes** les tables, droits minimaux, `anon` sans accès aux données (migration 011, testé par `pnpm test:sql` ; voir `docs/architecture/security.md`)
- **Quota** 20 000 clés / 50 MB par utilisateur (migration 009)
- **Données santé** : la clé Garmin reste sur l'appareil ; l'offre Pro et le coach IA ont été retirés du client (tout est gratuit), leurs fonctions serveur ne sont plus appelées
- **Rate limiting** client-side (magic link : 3 / 5min) + quotas SQL atomiques pour les Edge Functions (`consume_ai_quota`, `consume_rate_limit`)
- **Saisies** nettoyées et bornées, toujours affichées comme du texte (`x-text`), jamais comme du HTML
- **HTTPS** forcé via HSTS (max-age: 2 ans)

---

## 📱 PWA

Kinetic est installable comme app native :

- **Android** : "Ajouter à l'écran d'accueil" dans Chrome
- **iOS** : Partager → "Sur l'écran d'accueil" dans Safari
- **Desktop** : Icône d'installation dans la barre d'adresse

Fonctionnalités offline :

- Lecture des données depuis IndexedDB
- Séances, repas, pesées et forme du jour saisis sans connexion
- Synchronisation automatique au retour online

---

## 🗺️ Roadmap

Version actuelle : **10.23.0**. Détail et nouveautés en images dans [`ROADMAP.md`](ROADMAP.md).

- ✅ Entraînement : montée en charge expliquée (v9.29), historique par séance d'origine (v9.30), muscles principal et secondaires (v9.31), retours bêta (v9.35.1–9.35.2)
- ✅ Récupération : mobilité guidée, gestes montrés en 3D (v9.28, v10.9)
- ✅ Santé : Health Connect, Apple Santé via Raccourcis (v9.34), Garmin (v9.35)
- ✅ Coach transversal : mesures, déclarations et interprétations, sans diagnostic (v9.36)
- ✅ Nutrition dans la barre du bas et fil des amis enrichi (v9.37)
- ✅ Exercices en 3D : un mannequin animé montre chaque geste (v10.8), voir [`docs/mannequin-3d.md`](docs/mannequin-3d.md)
- ✅ Séances par paires : pour chaque muscle, un exercice en étirement et un en contraction (v10.12), voir [`docs/etirement-contraction.md`](docs/etirement-contraction.md)
- ✅ Programme publié suivi : sa séance du jour, avec ses charges série par série (v10.15), arrêté quand on veut (v10.15.2)
- ✅ Séance ou profil partagés par un lien, sans serveur : on voit la séance, puis on l'ajoute à ses modèles (v10.15.1) ; un lien reçu se colle aussi dans l'app (v10.15.2), et s'ouvre directement dans l'app Android (v10.15.3)
- ✅ Premiers jours : un exemple sur les pages encore vides, et l'historique de Strong ou Hevy importé sur place (v10.16)
- ✅ Succès et défis dessinés : les mêmes images sur tous les téléphones, badges verrouillés lisibles (v10.17)
- ✅ Taille du texte du téléphone suivie sur Android comme sur iPhone, widget compris, sans rien couper (v10.18)
- ✅ Nutrition en images : un dessin par famille d'aliments et par repas, les mêmes sur tous les téléphones (v10.19)
- ✅ Photo de profil, montrée aux amis seulement si on le demande ; derniers emojis dessinés par l'app (v10.20)
- ✅ Un seul logo, corail partout, widget Android compris ; moteur des apps, compte et outils à jour (v10.21)
- ✅ Kinetic en français partout, sans toucher aux séances déjà enregistrées ni aux noms choisis (v10.22)
- ✅ Série de jours nourrie aussi par les séances et la mobilité, tâche « protéines » cochée toute seule, objectif d'eau personnel (v10.23)
- 📋 À venir : relecture de la mobilité par un kinésithérapeute ; liste complète dans [`ROADMAP.md`](ROADMAP.md#à-venir)

---

## 📄 Licence

MIT — © 2026 Kinetic
