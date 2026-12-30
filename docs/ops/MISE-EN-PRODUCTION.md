# Mise en production : ce que tu dois faire toi-même

Ces étapes touchent la base et le serveur de production : le code ne peut pas les faire à ta
place. Compte 20 minutes. Fais-les dans l'ordre et arrête-toi au premier résultat inattendu.

Tout se fait depuis le **dashboard Supabase** (https://supabase.com/dashboard → ton projet).
L'étape 5 se lance depuis GitHub (onglet Actions).

---

## Étape 1 : savoir où en est la base

_SQL Editor_ → **New query** → colle et lance (**Run**) :

```sql
select
  to_regclass('public.entitlements') is not null as "009_appliquee",
  to_regclass('public.sync_meta') is not null as "010_appliquee",
  to_regproc('public.consume_rate_limit') is not null as "011_appliquee",
  to_regclass('public.friendships') is not null as "012_appliquee",
  to_regprocedure('public.react_with(uuid, text)') is not null as "013_appliquee",
  to_regclass('public.social_photos') is not null as "014_appliquee",
  exists (select 1 from pg_extension where extname = 'pg_cron') as "pg_cron_active";
```

Note les `true` / `false`. Tu n'appliqueras que les migrations à `false`, **dans l'ordre**.

- Si `009_appliquee` est `false` : arrête-toi et envoie-moi le résultat. La base est plus ancienne
  que prévu ; je te donnerai la liste complète.
- Si tout est à `true` : passe directement à l'étape 5.

## Étape 2 : sauvegarde

_Database_ → **Backups** : vérifie qu'une sauvegarde de moins de 24 h existe. Sur le plan
gratuit, les sauvegardes quotidiennes ne sont pas téléchargeables : fais un export avant de
continuer avec `supabase db dump -f sauvegarde.sql` (CLI Supabase et Docker nécessaires, voir
l'étape 5 pour la CLI). Garde ce fichier hors du dépôt : il contient les données des comptes.

## Étape 3 : activer pg_cron (si `pg_cron_active` est `false`)

_Database_ → **Extensions** → cherche `pg_cron` → **Enable**. Il sert aux purges automatiques
(anciennes suppressions de synchro, compteurs de sécurité). À faire **avant** les migrations :
elles programment ces purges seulement si pg_cron est déjà là.

## Étape 4 : appliquer les migrations manquantes

Pour chaque migration à `false`, **une à la fois, dans cet ordre** : 010, puis 011, puis 012,
puis 013, puis 014.

1. Ouvre le fichier sur GitHub :
   - [`010_sync_reliability.sql`](../../supabase/migrations/010_sync_reliability.sql)
   - [`011_security_hardening.sql`](../../supabase/migrations/011_security_hardening.sql)
   - [`012_friends.sql`](../../supabase/migrations/012_friends.sql)
   - [`013_friends_reactions.sql`](../../supabase/migrations/013_friends_reactions.sql)
     (réactions 💪 🔥 👏 ; sans elle, l'app garde le 💪 seul)
   - [`014_friends_photo.sql`](../../supabase/migrations/014_friends_photo.sql)
     (montrer sa photo de profil à ses amis ; sans elle, ce choix n'apparaît pas dans l'app)
2. Bouton **Raw**, tout sélectionner, copier.
3. _SQL Editor_ → **New query** → coller → **Run**.
4. Attendu : « Success. No rows returned ». Des lignes `NOTICE` sont normales.
   **Un `ERROR` : stop**, ne lance pas la suivante, envoie-moi le message.

Remarques :

- 011 refuse de s'exécuter si 010 manque : c'est voulu.
- Si tu rejoues 011 un jour, rejoue 012, 013 puis 014 juste après (011 remet les droits à zéro).
- Ces migrations ne suppriment aucune donnée d'utilisateur.

### Contrôles après les migrations

Lance ces deux requêtes. **Les deux doivent répondre « No rows returned ».**

```sql
-- Contraintes non validées (des lignes anciennes ne respectent pas une règle)
select conrelid::regclass as table_concernee, conname
from pg_constraint
where not convalidated and connamespace = 'public'::regnamespace;
```

```sql
-- Tables sans protection par utilisateur (RLS)
select relname from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;
```

Si l'une renvoie des lignes, envoie-les-moi avant d'aller plus loin. Les tables des schémas
internes de Supabase (`realtime`, `auth`, `storage`…) ne sont pas concernées : la première
requête ne regarde que le schéma `public`.

Puis, si pg_cron est actif :

```sql
select jobname, schedule from cron.job;
```

Attendu : `kinetic-purge-sync-tombstones` et `kinetic-purge-security-counters`.

Si `cron.job` n'existe pas (« relation "cron.job" does not exist »), pg_cron n'était pas actif
au moment des migrations : active-le (étape 3), puis programme les deux purges à la main.
Relancer ces lignes ne crée pas de doublon :

```sql
select cron.schedule('kinetic-purge-sync-tombstones', '17 3 * * 0',
                     'select public.purge_sync_tombstones()');
select cron.schedule('kinetic-purge-security-counters', '23 4 * * *',
                     'select public.purge_security_counters()');
```

## Étape 5 : redéployer les fonctions serveur (obligatoire depuis la v9.50.0)

La suppression de compte exige maintenant une connexion récente (moins de 10 minutes). La
fonction serveur `delete-account` doit être redéployée pour que la règle s'applique.

Tout se fait depuis GitHub, sans terminal.

**A. Créer un jeton Supabase (une seule fois).** Sur https://supabase.com/dashboard/account/tokens
→ **Generate new token** → nom `github-kinetic` → copie le jeton (il commence par `sbp_`).
Il n'est affiché qu'une fois.

**B. Le donner à GitHub (une seule fois).** Dépôt `kinetic-vercel-ready` sur GitHub →
**Settings** → **Secrets and variables** → **Actions** → **New repository secret**, deux fois :

| Name                    | Secret                                                                         |
| ----------------------- | ------------------------------------------------------------------------------ |
| `SUPABASE_ACCESS_TOKEN` | le jeton `sbp_…` de l'étape A                                                  |
| `SUPABASE_PROJECT_REF`  | l'identifiant du projet : le morceau après `/project/` dans l'URL du dashboard |

**C. Lancer le déploiement.** Onglet **Actions** → à gauche **Fonctions Supabase** → bouton
**Run workflow** à droite. « Adresse du site web » : l'adresse de ton site (ex.
`https://kinetic.vercel.app`, sans `/` à la fin), ou **vide** s'il n'y a pas de site web →
**Run workflow**.

Le workflow crée `RATE_LIMIT_SECRET` s'il manque (valeur aléatoire, jamais affichée), crée
`ALLOWED_ORIGINS` s'il manque (applis Android et iPhone, plus le site saisi ; une valeur
existante n'est jamais modifiée), puis déploie `delete-account` et `report-error`.

Site web ajouté plus tard : dans Supabase, **Edge Functions** → **Secrets**, modifie
`ALLOWED_ORIGINS` en ajoutant `https://<ton-site>,` au début.

**D. Résultat.** Après 1 à 2 minutes, une coche verte et « Fonctions déployées » dans le
résumé. Une croix rouge : ouvre la tâche, copie le message en rouge et envoie-le-moi.

Tu peux aussi le faire en terminal avec la CLI Supabase (`supabase login`, puis
`supabase functions deploy delete-account --use-api --remote=<ref>` et pareil pour
`report-error`).

Ne colle jamais la valeur d'un secret dans une discussion ou un fichier du dépôt.

## Étape 6 : vérifier dans l'app

1. Ouvre Kinetic, connecte-toi avec un **compte de test** (pas ton compte principal).
2. _Profil_ → _Supprimer mon compte_ juste après la connexion : la suppression doit aboutir.
3. Avec un compte connecté depuis plus de 10 minutes : l'app doit proposer
   **« Me reconnecter »** au lieu de supprimer.
4. Page _Amis_ : plus de message « pas encore disponibles sur ce serveur » (si 012 appliquée).

## Étape 7 : code de connexion dans le mail (iPhone, site sur l'écran d'accueil)

Depuis la v9.72.0, l'écran « Lien envoyé ! » propose aussi d'entrer **le code du mail**.
Sur iPhone, quand Kinetic est ajouté à l'écran d'accueil, le lien du mail s'ouvre dans
Safari, qui ne partage pas sa session avec l'app installée : le code règle ce cas.
Supabase envoie déjà un code avec chaque lien, mais le modèle de mail par défaut ne
l'affiche pas :

1. **Authentication** → **Emails** → **Templates** → **Magic Link**.
2. Ajoute une ligne au message, par exemple :
   `<p>Ou entre ce code dans Kinetic : <strong>{{ .Token }}</strong></p>`
3. Fais de même dans **Confirm signup** (premier compte : c'est ce mail-là qui part).
4. Enregistre. Rien d'autre : le lien continue de marcher comme avant.

## Étape 8 (facultative) : limiter les comptes jetables, sans toucher au code

Il n'y a pas de CAPTCHA à l'inscription. Ces réglages Supabase freinent les comptes
jetables sans rien changer à l'app :

1. **Authentication** → **Sign In / Providers** → **Email** : vérifie que **Confirm email**
   est activé. Un compte n'existe qu'après le clic sur le lien reçu.
2. **Authentication** → **Rate Limits** : baisse **Rate limit for sending emails** (par
   exemple 10 par heure) et **Rate limit for sign ups and sign ins** (par exemple 30 par
   5 minutes et par adresse IP). Les bêta-testeurs ne s'en apercevront pas.
3. Rien d'autre à faire : le coût IA reste plafonné par `daily_global_unpaid` (voir
   `docs/architecture/security.md`).

**CAPTCHA (plus tard, si des comptes jetables apparaissent malgré tout).** Il faut :

- créer un widget **Cloudflare Turnstile** (gratuit) et récupérer sa **Site key** et sa
  **Secret key** ;
- dans Supabase, **Authentication** → **Attack Protection** → **Enable Captcha protection**,
  fournisseur Turnstile, y coller la **Secret key** (jamais dans le dépôt) ;
- me donner la **Site key** (publique). Je l'ajouterai à l'app avec le widget et
  l'autorisation de `challenges.cloudflare.com` dans la politique de sécurité des pages
  (CSP). N'active pas la protection dans Supabase avant cette version de l'app : les
  connexions par lien magique seraient refusées.

## Site web (facultatif)

Pour un site gratuit (iPhone sans AltStore) : [`SITE-WEB.md`](SITE-WEB.md).

## En cas de problème

Envoie-moi :

- le résultat de l'étape 1 ;
- le message d'erreur exact (copie le texte, pas une capture si possible) ;
- l'étape où tu t'es arrêté.

Ne relance pas une migration qui a échoué avant qu'on ait regardé ensemble.
