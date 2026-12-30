# Kinetic — Guide de déploiement

Carnet d'entraînement, de nutrition et de récupération : un site (Vercel) et des applications Android et iPhone (Capacitor), à partir du même code. Alpine.js, Vite, monorepo pnpm ; base de données et comptes sur Supabase (optionnel).

## Architecture

```
kinetic/
├── apps/web/                        # Frontend Vite (build target Vercel)
│   ├── index.html
│   ├── src/
│   │   ├── main.ts                  # Entrée — orchestre stores + router
│   │   ├── router.ts                # SPA History API, pages bundlées
│   │   ├── deps.ts                  # Container DI (ports → impls)
│   │   ├── stores/                  # Alpine stores (auth, xp, vitalite, …)
│   │   ├── pages/                   # Templates HTML + composants Alpine
│   │   ├── lib/                     # perf, security, analytics, sync
│   │   └── styles.css               # Tailwind entrée
│   └── public/sw.js                 # Service Worker PWA
├── packages/
│   ├── core/                        # Domaine pur + ports + use-cases (0 dep externe)
│   └── adapter-web/                 # Impls : IdbStorage, Supabase, …
├── supabase/migrations/             # 001 → 014 (à appliquer dans l'ordre)
├── supabase/functions/              # Edge Functions (delete-account, report-error ; ai-coach et send-push ne servent plus)
├── tests/{domain,usecases,unit,integration,e2e}/
├── vercel.json                      # Config déploiement
└── package.json                     # Scripts racine (monorepo)
```

Le cœur (`packages/core`) est 100 % pur, sans dépendance, et couvert par la suite Vitest. Les adapters web gèrent le monde réel (IndexedDB, Supabase). L'app n'est qu'une couche UI Alpine par-dessus.

## Variables d'environnement

Copier `.env.example` → `apps/web/.env.local` (local) et configurer dans Vercel (production) :

```
VITE_SUPABASE_URL=https://xxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
# Facultatif, apps Android / iOS : relais de connexion par https://<site>/auth-callback?from=apk
VITE_PUBLIC_SITE_URL=https://kinetic.example.com
```

**Sans ces vars, Kinetic fonctionne en mode guest** (stockage IndexedDB local uniquement). C'est le fallback prévu — utile pour démos ou usage privé.

## Déploiement Vercel

### Réglages dashboard

| Paramètre             | Valeur                                                     |
| --------------------- | ---------------------------------------------------------- |
| Root Directory        | `/`                                                        |
| Framework Preset      | **Other**                                                  |
| Build Command         | _(vide — hérité de `vercel.json`)_                         |
| Output Directory      | _(vide — hérité de `vercel.json`)_                         |
| Install Command       | _(vide — hérité de `vercel.json`)_                         |
| Node.js Version       | **20.x**                                                   |
| Environment Variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (optionnels) |

### Ce que fait `vercel.json`

- `buildCommand: pnpm --filter @kinetic/web build` — monorepo-aware
- `outputDirectory: apps/web/dist`
- Entrées SPA : `scripts/spa-entrypoints.mjs` génère un `<route>.html` par route lue dans `router.ts` (servis via `cleanUrls`), et `partage.html` pour les liens envoyés. Une adresse inconnue ouvre l'app, qui affiche « Page introuvable » ; un fichier absent reste une erreur 404
- `apps/web/public/.well-known/assetlinks.json` : l'app Android que le site reconnaît, par sa signature (liens reçus ouverts par l'app, voir ANDROID.md)
- Cache immutable 1 an sur `/static/*`, `no-store` sur `/sw.js`
- Headers sécurité : CSP stricte, HSTS preload, frame-ancestors 'none', Permissions-Policy

### Commandes

```bash
pnpm install
pnpm build          # → apps/web/dist/
pnpm preview        # test local sur http://localhost:4173
pnpm test           # tests unitaires + intégration (Vitest)
pnpm e2e:full       # build E2E + Playwright (nécessite : pnpm exec playwright install)
```

## Déploiement Supabase

### 1. Projet

Créer un projet sur [supabase.com](https://supabase.com). Récupérer URL + anon key.

### 2. Migrations (ordre strict)

> Base déjà en production : suivre le guide pas-à-pas [`docs/ops/MISE-EN-PRODUCTION.md`](docs/ops/MISE-EN-PRODUCTION.md) (diagnostic, sauvegarde, migrations manquantes, contrôles, fonctions Edge).

Via CLI :

```bash
supabase link --project-ref <ref>
supabase db push
```

Ou via le **SQL Editor** du dashboard — coller dans l'ordre :

1. `supabase/migrations/001_initial.sql` — schéma initial
2. `supabase/migrations/002_optimizations.sql` — index, RLS stricte, quota 50 MB
3. `supabase/migrations/003_security_hardening.sql` — **obligatoire pour la prod**
4. `004_training_tables.sql` → `008_ai_coach_usage.sql` — tables d'entraînement, push, quota IA
5. `supabase/migrations/009_sync_entitlements_hardening.sql` — **obligatoire** : RPC `sync_pull` (delta sync sur horloge serveur), quota corrigé, table `entitlements`, quota IA atomique, `keep_alive`
6. `supabase/migrations/010_sync_reliability.sql` — **obligatoire** : synchronisation fiable (voir `docs/architecture/sync.md`)
7. `supabase/migrations/011_security_hardening.sql` — **obligatoire, après 010** : RLS partout, droits minimaux, quotas IA / rate limit pour les fonctions Edge (voir `docs/architecture/security.md`, section « Mise en production »)
8. `supabase/migrations/012_friends.sql` — **après 011** (non destructive, rejouable) : système d'amis (profils sociaux, amitiés, résumés partagés, réactions ; voir `docs/architecture/friends.md`). Sans elle, la page Amis affiche « Les amis ne sont pas encore disponibles sur ce serveur » et rien d'autre ne change. Si 011 est rejouée plus tard, **rejouer 012 ensuite** (011 remet à zéro les droits de tout `public`).
9. `supabase/migrations/013_friends_reactions.sql` — **après 012** (non destructive, rejouable) : réactions rapides 💪 🔥 👏 sur les séances des amis (RPC `react_with`, décompte par réaction). Sans elle, l'app garde le 💪 seul. Si 011 est rejouée, rejouer 012 puis 013.
10. `supabase/migrations/014_friends_photo.sql` — **après 013** (non destructive, rejouable) : photo de profil montrée aux amis, seulement si la personne le demande (RPC `set_social_photo`, `friend_photos`). Sans elle, la photo reste sur les appareils de la personne et l'interrupteur « Montrer à mes amis » n'apparaît pas. Si 011 ou 012 est rejouée, rejouer 012, 013 puis 014.

La migration 003 ferme 5 vulnérabilités :

- `SET search_path` sur toutes les `SECURITY DEFINER` (injection de schéma)
- Validation d'entrée dans `upsert_daily_log` (bornes XP/tasks/streak)
- Vues en `SECURITY INVOKER` explicite
- Rate limit 60/min/IP sur `vitals_metrics` (collecte abandonnée : table fermée aux clients par 011)
- `FORCE ROW LEVEL SECURITY` + permissions strictes (`daily_logs` append-only)

### 3. Auth

Dashboard Supabase → Authentication → Providers :

- **Email** (Magic Link) : activer, configurer le template email
- **Google OAuth** : créer OAuth client Google Cloud, ajouter Client ID + Secret
- **GitHub OAuth** : créer OAuth app GitHub, ajouter Client ID + Secret

Pour chaque provider, **Redirect URL** = `https://<votre-domaine-vercel>/auth-callback` (l'ancien `/auth/callback` reste servi pour compatibilité).

En dev, ajouter aussi `http://localhost:3000/auth-callback` dans les URLs autorisées (Authentication → URL Configuration).

#### Connexion GitHub / Google

Si « la connexion via GitHub ne marche pas », vérifier dans l'ordre :

**Côté GitHub** (Settings → Developer settings → OAuth Apps → l'app Kinetic) :

- **Authorization callback URL** = `https://<projet>.supabase.co/auth/v1/callback` (l'adresse de Supabase, PAS celle du site ni de l'app).
- Recopier le **Client ID** et générer un **Client Secret**.

**Côté Supabase** :

- _Authentication → Providers → GitHub_ : activé, avec le Client ID et le Client Secret de l'OAuth App (idem pour Google avec le client OAuth Google Cloud, dont l'URI de redirection autorisée est aussi `https://<projet>.supabase.co/auth/v1/callback`).
- _Authentication → URL Configuration → Site URL_ : `https://<site>` (domaine de production). Supabase y renvoie toute adresse de retour non autorisée — symptôme typique : on revient sur le site au lieu de l'app.
- _Authentication → URL Configuration → Redirect URLs_ :
  - `https://<site>/auth-callback` (web)
  - `https://<site>/auth-callback?from=apk` (app installée, quand `VITE_PUBLIC_SITE_URL` est défini au build ; ou `https://<site>/auth-callback**` pour couvrir les paramètres)
  - `com.lamajoker.kinetic://auth-callback` (app installée Android / iPhone, retour direct par lien profond)
  - en dev : `http://localhost:3000/auth-callback`

**Côté build des apps** (`.github/workflows/apps.yml`, `ios-test.yml`) : secret ou variable de dépôt `VITE_PUBLIC_SITE_URL` = `https://<site>` (facultatif). Absent, l'app demande à Supabase de revenir directement sur `com.lamajoker.kinetic://auth-callback` ; jamais sur `https://localhost` ou `capacitor://localhost` (adresses internes de l'app, refusées par Supabase).

**Messages d'erreur** : l'écran de retour (web) ou la notification (app) affiche « La connexion GitHub n'a pas abouti : … » avec la cause (fournisseur non activé, adresse de retour non autorisée, demande expirée, accès refusé…). Le journal _Profil → Diagnostic auth_ de l'app montre les étapes, codes et jetons masqués (`***`).

### 4. Edge Functions

```bash
# Pré-requis : migrations 010 et 011 appliquées (sinon 503 : limiteurs et quotas absents)
# Communes (delete-account, report-error, ai-coach) — OBLIGATOIRE : sans elle, 503 pour tous
supabase secrets set ALLOWED_ORIGINS=https://<votre-domaine-vercel>,capacitor://localhost,https://localhost
supabase secrets set RATE_LIMIT_SECRET=$(openssl rand -hex 32)
supabase functions deploy delete-account
supabase functions deploy report-error

# Coach IA (optionnel) — réservé aux comptes Pro par défaut
supabase functions deploy ai-coach
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
supabase secrets set ANTHROPIC_MODEL=claude-sonnet-5   # optionnel, liste blanche
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` sont injectés automatiquement par Supabase.
Toutes les variables, leurs valeurs par défaut et le comportement en échec fermé sont décrits dans
[docs/architecture/security.md](docs/architecture/security.md#fonctions-edge).

## Checklist pré-production

- [ ] Migrations 001 → 014 appliquées dans l'ordre (010, 011, 012, 013 puis 014), **avant** le déploiement des fonctions Edge : elles appellent `consume_rate_limit` / `consume_ai_quota` (créées par 011) et répondent 503 tant qu'elles manquent (échec fermé, suppression de compte comprise)
- [ ] Secret `ALLOWED_ORIGINS` défini (domaine Vercel, `capacitor://localhost`, `https://localhost`) et `RATE_LIMIT_SECRET`
- [ ] Variables `VITE_SUPABASE_*` configurées dans Vercel
- [ ] Redirect URL OAuth enregistrée côté Supabase pour chaque provider et chaque domaine (prod + preview)
- [ ] `pnpm build` local passe sans warning
- [ ] `pnpm test` vert
- [ ] Lighthouse Mobile : LCP < 2.5 s, CLS < 0.1, TBT < 200 ms
- [ ] PWA installable (manifest.json + SW servis correctement — vérifier dans Chrome DevTools → Application)
- [ ] HTTPS + HSTS actifs (Vercel gère automatiquement)
- [ ] CSP sans erreur dans la console (vérifier en prod, pas en dev où Vite injecte du HMR)

## Bugs connus / limites actuelles

- **Pas de push web** : le client n'inscrit plus d'abonnement (push web retiré) ; le handler `push` du SW reste inutilisé. Les rappels passent par les notifications locales de l'app Android.
- **Résolution de conflit Last-Write-Wins par clé** : deux appareils qui modifient _la même_ clé hors-ligne → la dernière écriture gagne. Les séances ont une clé chacune, donc l'ajout de séances en parallèle ne perd rien (voir ADR 0004).
- **Mode guest vs connecté** : changement de mode = rechargement de page requis (le singleton `getDeps()` se reset via `resetDeps()` au logout, mais la transition guest→connecté à chaud n'est pas gérée).
- **E2E en mode invité uniquement** : l'auth et la synchro Supabase ne sont pas encore couvertes de bout en bout (prochaine étape : `supabase start` en CI).

## Roadmap

Voir [ROADMAP.md](ROADMAP.md) : ce qui vient, puis ce que chaque version a livré.

## Dépannage

### Projet Supabase en pause (plan Free inactif)

Symptômes : connexion impossible, requêtes en **HTTP 540**, l'app retombe en mode invité (les données locales restent intactes).

1. Dashboard Supabase → sélectionner le projet → **Restore project**. Les données et la configuration reviennent en quelques minutes.
2. Si la restauration en un clic n'est plus proposée (pause trop ancienne) : télécharger la sauvegarde depuis _Project Overview_, créer un nouveau projet, restaurer la base, réappliquer les migrations manquantes (`supabase db push`), redéployer les Edge Functions, puis mettre à jour `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` dans Vercel **et** dans les secrets GitHub, et redéployer.
3. Reconfigurer _Authentication → URL Configuration_ (Site URL + Redirect URLs) sur le nouveau projet.
4. Pour éviter la prochaine pause : le workflow `.github/workflows/supabase-keep-alive.yml` appelle la RPC `keep_alive` chaque jour (déclenchable à la main via _Actions → Supabase keep-alive → Run workflow_). Un plan payant n'est jamais mis en pause.

### `No Output Directory named "dist" found`

Root Directory mal configuré sur Vercel. Doit être `/`, pas `apps/web`. Voir section Réglages dashboard.

### `Command "build" not found`

`package.json` racine sans script `build`. Restaurer :

```json
"scripts": { "build": "pnpm --filter @kinetic/web build" }
```

### `ERR_PNPM_OUTDATED_LOCKFILE` en local

Après modif des `package.json` :

```bash
rm pnpm-lock.yaml && pnpm install
```

(En CI on garde `--frozen-lockfile` : le lockfile à jour doit être commité.)

### Magic link Supabase ne fonctionne pas

Vérifier dans Supabase → Auth → URL Configuration que le domaine de déploiement est dans **Redirect URLs**. Le domaine preview Vercel change à chaque PR → ajouter `https://*.vercel.app` en wildcard si besoin.

### Service Worker cache une vieille version

DevTools → Application → Service Workers → **Unregister**, puis hard refresh. En prod, chaque build bump le `VERSION` en haut de `sw.js` et l'ancien cache est purgé au `activate`.
