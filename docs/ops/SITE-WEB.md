# Site web gratuit (Vercel) : Kinetic sur iPhone sans AltStore

Le site sert la même app que l'APK et l'IPA. Sur iPhone, Safari → **Partager** → **Sur
l'écran d'accueil** l'installe comme une app : plus de réinstallation tous les 7 jours,
mises à jour automatiques, hors ligne, mêmes données (même compte).

Limites : pas d'accès à Santé (Apple Health) ; rappels seulement à partir d'iOS 16.4,
après ajout à l'écran d'accueil.

Coût : **0 €**. Offre Vercel « Hobby » (usage personnel, non commercial). Compte environ
15 minutes. Tout se fait dans le navigateur.

---

## Étape 1 : créer le site sur Vercel

1. https://vercel.com/signup → **Hobby** → **Continue with GitHub** (compte propriétaire
   du dépôt).
2. **Add New…** → **Project** → à côté de `kinetic-vercel-ready`, **Import**. Si le dépôt
   n'apparaît pas : **Configure GitHub App** et autorise-le.
3. Ne change **rien** dans « Build and Output Settings » : `vercel.json` à la racine du
   dépôt fournit déjà la commande, le dossier, les en-têtes de sécurité et les routes.
   « Root Directory » reste `./`.
4. **Environment Variables**, ajoute ces deux lignes (valeurs dans Supabase →
   **Project Settings** → **API**) :

   | Key                      | Value                                                 |
   | ------------------------ | ----------------------------------------------------- |
   | `VITE_SUPABASE_URL`      | « Project URL » (`https://<ref>.supabase.co`)         |
   | `VITE_SUPABASE_ANON_KEY` | la clé **anon / public** (jamais la clé service_role) |

   La clé anon est faite pour être dans l'app : elle ne donne accès qu'à ce que les
   règles de la base autorisent (RLS).

5. **Deploy**. Après 2 à 4 minutes : « Congratulations ». Note l'adresse affichée, par
   exemple `https://kinetic-xxxx.vercel.app` (sans `/` à la fin). Dans **Settings** →
   **Domains**, tu peux la renommer (ex. `kinetic-lamajoker.vercel.app`) : fais-le
   **maintenant**, avant les étapes suivantes.

Ensuite, chaque version poussée sur `main` met le site à jour toute seule.

## Étape 2 : autoriser le site dans Supabase (connexion)

Supabase → **Authentication** → **URL Configuration** :

- **Site URL** : l'adresse du site (ex. `https://kinetic-xxxx.vercel.app`).
- **Redirect URLs** → **Add URL** : `https://kinetic-xxxx.vercel.app/**`. Garde les
  lignes déjà présentes (notamment `com.lamajoker.kinetic://…` pour les applis).

Sans cette étape, le lien de connexion reçu par e-mail ramènerait au mauvais endroit.

## Étape 3 : autoriser le site pour les fonctions serveur

GitHub → onglet **Actions** → **Fonctions Supabase** → **Run workflow** → « Adresse du
site web » : l'adresse du site → **Run workflow**.

Attendu, dans le journal : `ALLOWED_ORIGINS : https://kinetic-xxxx.vercel.app,capacitor://localhost,https://localhost`
puis les deux fonctions déployées (coche verte).

## Étape 4 (conseillée) : liens d'invitation vers le site

GitHub → **Settings** → **Secrets and variables** → **Actions** → onglet **Variables** →
**New repository variable** :

- Name : `VITE_PUBLIC_SITE_URL`
- Value : l'adresse du site

À partir de la version suivante, les liens d'invitation « Amis » s'ouvrent sur le site
(un ami sans l'app peut s'inscrire), et la connexion Google des applis passe par
`<site>/auth-callback` (l'étape 2 l'autorise déjà).

Sur Android, l'app installée ouvre elle-même ces liens et les séances partagées. L'adresse du
site est écrite dans l'app pour cela : si tu en changes, voir « Links opened by the app » dans
[`ANDROID.md`](../../ANDROID.md).

## Étape 5 : installer sur iPhone

1. Ouvre l'adresse du site dans **Safari** (pas Chrome).
2. **Partager** (carré avec une flèche) → **Sur l'écran d'accueil** → **Ajouter**.
3. Ouvre Kinetic depuis l'écran d'accueil, **connecte-toi avec le même compte** : les
   séances reviennent par la synchronisation.

Avant de supprimer l'app AltStore : _Profil_ → _Sauvegarde_ → exporte une sauvegarde,
par sécurité.

## En cas de problème

- Échec du déploiement Vercel : copie les dernières lignes rouges du journal (« Build
  Logs ») et envoie-les.
- Le site s'ouvre mais « hors ligne » / pas de connexion : vérifie les deux variables de
  l'étape 1, puis **Deployments** → `…` → **Redeploy** (elles ne s'appliquent qu'au
  déploiement suivant).
- Le lien de connexion par e-mail ouvre une page d'erreur : étape 2.
