# Mise en production : ce que tu dois faire toi-même

Ces étapes touchent la base et le serveur de production : le code ne peut pas les faire à ta
place. Compte 20 minutes. Fais-les dans l'ordre et arrête-toi au premier résultat inattendu.

Tout se fait depuis le **dashboard Supabase** (https://supabase.com/dashboard → ton projet).
Seule l'étape 5 demande un terminal avec la CLI Supabase.

---

## Étape 1 : savoir où en est la base

_SQL Editor_ → **New query** → colle et lance (**Run**) :

```sql
select
  to_regclass('public.entitlements') is not null as "009_appliquee",
  to_regclass('public.sync_meta') is not null as "010_appliquee",
  to_regproc('public.consume_rate_limit') is not null as "011_appliquee",
  to_regclass('public.friendships') is not null as "012_appliquee",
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

Pour chaque migration à `false`, **une à la fois, dans cet ordre** : 010, puis 011, puis 012.

1. Ouvre le fichier sur GitHub :
   - [`010_sync_reliability.sql`](../../supabase/migrations/010_sync_reliability.sql)
   - [`011_security_hardening.sql`](../../supabase/migrations/011_security_hardening.sql)
   - [`012_friends.sql`](../../supabase/migrations/012_friends.sql)
2. Bouton **Raw**, tout sélectionner, copier.
3. _SQL Editor_ → **New query** → coller → **Run**.
4. Attendu : « Success. No rows returned ». Des lignes `NOTICE` sont normales.
   **Un `ERROR` : stop**, ne lance pas la suivante, envoie-moi le message.

Remarques :

- 011 refuse de s'exécuter si 010 manque : c'est voulu.
- Si tu rejoues 011 un jour, rejoue 012 juste après (011 remet les droits à zéro).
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

Dans un terminal, à la racine du dépôt (une seule fois : `npm i -g supabase` puis
`supabase login`) :

```bash
supabase link --project-ref <ref-du-projet>   # la ref est dans l'URL du dashboard
supabase secrets list                          # ALLOWED_ORIGINS et RATE_LIMIT_SECRET doivent y être
```

S'il manque l'un des deux (remplace `<ton-site>` par ton domaine Vercel) :

```bash
supabase secrets set ALLOWED_ORIGINS=https://<ton-site>,capacitor://localhost,https://localhost
supabase secrets set RATE_LIMIT_SECRET=$(openssl rand -hex 32)
```

Puis :

```bash
supabase functions deploy delete-account
supabase functions deploy report-error
```

Ne colle jamais la valeur d'un secret dans une discussion ou un fichier du dépôt.

## Étape 6 : vérifier dans l'app

1. Ouvre Kinetic, connecte-toi avec un **compte de test** (pas ton compte principal).
2. _Profil_ → _Supprimer mon compte_ juste après la connexion : la suppression doit aboutir.
3. Avec un compte connecté depuis plus de 10 minutes : l'app doit proposer
   **« Me reconnecter »** au lieu de supprimer.
4. Page _Amis_ : plus de message « pas encore disponibles sur ce serveur » (si 012 appliquée).

## Étape 7 (facultative) : limiter les comptes jetables, sans toucher au code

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

## En cas de problème

Envoie-moi :

- le résultat de l'étape 1 ;
- le message d'erreur exact (copie le texte, pas une capture si possible) ;
- l'étape où tu t'es arrêté.

Ne relance pas une migration qui a échoué avant qu'on ait regardé ensemble.
