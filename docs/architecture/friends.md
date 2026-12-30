# Amis — interface serveur

> Statut : **référence** du système d'amis : interface SQL livrée par
> `supabase/migrations/012_friends.sql` (à appliquer **après** 011), `013_friends_reactions.sql`
> (réactions rapides) et `014_friends_photo.sql` (photos de profil, § 5 bis), et intégration dans
> l'app (§ 7).
> Tests : `pnpm test:sql` (`tests/sql/97_friends_attacks.sql`, `98_friends.sql`, `98_friends_photos.sql`,
> `99_friends_concurrency.sh`, liste blanche mise à jour dans `91_security_catalog.sql`). Sécurité : `security.md` (S12–S15).

## 1. Principes

- **Compte connecté obligatoire** : toutes les RPC exigent `auth.uid()` (`42501` sinon) et
  sont refusées à `anon`. En invité, l'app affiche un écran qui l'explique et n'appelle rien.
- **Rien n'est partagé par défaut** : `visibility = 'none'` à la création du profil social.
  Trois niveaux : `none` (rien), `stats` (mes stats), `sessions` (mes stats et mes séances).
- **Seul un RÉSUMÉ publié par l'app** est stocké : `shared_stats` (≤ 8 Ko) et
  `shared_sessions` (≤ 4 Ko chacune, 30 au plus). Le schéma est **fermé** : toute clé hors
  liste blanche (à tous les niveaux) est refusée, ce qui interdit d'y glisser poids corporel,
  mensurations, photos de progrès, nutrition ou notes. `user_storage` n'est jamais lu.
- **Photo de profil** (014) : une petite image, envoyée **seulement si la personne active
  « Montrer à mes amis »**, vue par ses amis acceptés, effacée du serveur dès qu'elle la cache ou
  la retire (§ 5 bis).
- **Un non-ami ne lit rien** : aucune policy ne donne accès aux lignes d'autrui ; les lectures
  croisées passent par `friend_profile` / `friends_feed` / `react`, qui vérifient l'amitié
  **acceptée** et la visibilité.
- **Pas de recherche** : on ajoute un ami par son **code d'invitation** (8 caractères,
  alphabet `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, ni 0/O ni 1/I/L ; ~39 bits). Le pseudo n'est
  **pas unique** (une unicité permettrait de tester l'existence d'un pseudo).
- **Effacement** : baisser la visibilité efface ce qui n'est plus partagé ; retirer un ami
  efface les réactions croisées ; `delete_social_profile()` ou la suppression du compte
  efface tout (cascades `auth.users → social_profiles → …`).

## 2. Schéma

| Table               | Colonnes                                                                                                                                                | Accès direct `authenticated` |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `social_profiles`   | `user_id` (pk → `auth.users`), `handle`, `avatar_emoji`, `avatar_color` (`#rrggbb`), `visibility`, `invite_code` (unique), `created_at`, `updated_at`   | SELECT de **sa** ligne       |
| `friendships`       | `user_a < user_b` (pk, paire non ordonnée → `social_profiles`), `status` `pending`/`accepted`, `requested_by`, `created_at`, `accepted_at`              | aucun                        |
| `shared_stats`      | `user_id` (pk), `payload` (≤ 8 Ko), `updated_at`                                                                                                        | SELECT de **sa** ligne       |
| `shared_sessions`   | `id` uuid (pk), `user_id`, `session_id` (unique par utilisateur, `^[A-Za-z0-9_.:-]{1,64}$`), `started_at` (tiré du payload), `payload` (≤ 4 Ko), dates  | SELECT de **ses** lignes     |
| `session_reactions` | `session_ref` (→ `shared_sessions`, cascade), `user_id`, `emoji` ∈ `💪` `🔥` `👏` (013 ; `💪` seul avant), `created_at` ; pk (`session_ref`, `user_id`) | aucun                        |

`social_photos` (014) : `user_id` (pk → `social_profiles`, cascade), `photo` (JPEG en `data:`, 60 000
caractères au plus, `null` = retirée), `updated_at` (date du changement sur l'appareil) ; accès
direct : aucun.

Aucune écriture directe : tout passe par les RPC (RLS activée et forcée, aucun droit `anon`).

## 3. Payloads publiés (écrits par le client, validés par le serveur)

Les clés absentes de ces listes sont **refusées** (`22023`, motif dans `details`). Les textes
sont refusés s'ils contiennent un caractère de contrôle ou un caractère invisible/bidi.

### `SharedStats` (≤ 8 Ko)

```ts
interface SharedStats {
  streak: number; // entier 0–100000 (série de jours)
  sessionsThisMonth: number; // entier 0–1000
  tonnageThisMonth: number; // kg, 0–1e8
  month: string; // « AAAA-MM » : mois auquel se rapportent les deux champs ci-dessus
  recentRecords: SharedRecord[]; // ≤ 5
  updatedAt: string; // ISO 8601 avec fuseau (ex. new Date().toISOString())
}
interface SharedRecord {
  exercise: string; // nom affiché, 1–60 caractères
  date: string; // « AAAA-MM-JJ »
  weightKg?: number; // 0–2000
  reps?: number; // entier 0–1000
  e1rmKg?: number; // 0–3000
  durationSec?: number; // entier 0–86400
  distanceM?: number; // 0–1e6
}
```

### `SharedSession` (≤ 4 Ko)

```ts
interface SharedSession {
  name: string; // 1–80
  templateName?: string | null; // 1–80
  startedAt: string; // ISO 8601 avec fuseau ; ≥ 2000-01-01 et ≤ maintenant + 1 jour
  durationMin: number; // entier 0–1440
  setCount?: number; // entier 0–500
  tonnageKg?: number; // 0–1e6
  topExercises: SharedExercise[]; // ≤ 5
}
interface SharedExercise {
  name: string; // 1–60
  sets: number; // entier 0–100
  best?: SharedSet | null; // meilleure série
}
interface SharedSet {
  weightKg?: number; // 0–2000
  reps?: number; // entier 0–1000
  durationSec?: number; // entier 0–86400
  distanceM?: number; // 0–1e6
}
```

`session_id` = `WorkoutSession.id` local (republier le même id met à jour la ligne et
**conserve** ses réactions).

## 4. RPC

Toutes : `SECURITY DEFINER`, `search_path = ''`, `EXECUTE` pour `authenticated` seulement,
retour `jsonb`. Appel : `supabase.rpc('<nom>', { p_… })`. Les champs serveur sont en
`snake_case` ; les payloads publiés sont renvoyés tels quels (`camelCase`).

Types de retour communs :

```ts
interface SocialProfile {
  user_id: string;
  handle: string;
  avatar_emoji: string;
  avatar_color: string;
  photo_at?: string | null; // 014 : date de sa photo, null = pas de photo montrée ; absent = serveur sans 014
}
interface MyProfile extends SocialProfile {
  visibility: 'none' | 'stats' | 'sessions';
  invite_code: string;
}
interface SharedSessionView {
  id: string; // uuid de la ligne (pour react)
  session_id: string;
  started_at: string;
  session: SharedSession;
  reactions: number;
  reacted_by_me: boolean;
}
```

| RPC (paramètres exacts)                                                                        | Retour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Erreurs                                                |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `ensure_social_profile(p_handle text, p_avatar_emoji text = null, p_avatar_color text = null)` | `MyProfile`. Crée le profil (visibilité `none`, code neuf) ou met à jour pseudo / avatar (`null` = inchangé). Pseudo normalisé (espaces), 2–24 caractères, sans `<`, `>`, `&`, `"`, `\` ni accent grave, sans double espace. Emoji : 1–16 caractères non ASCII, sans caractère invisible ni directionnel (seuls ZWJ et sélecteurs de variante des emoji composés).                                                                                                                            | `22023`                                                |
| `set_social_visibility(p_visibility text)`                                                     | `{ visibility }`. Quitter `sessions` **efface** les séances publiées (et réactions) ; passer à `none` efface aussi les stats. Republier après être remonté.                                                                                                                                                                                                                                                                                                                                   | `22023`, `KF005`                                       |
| `regenerate_invite_code()`                                                                     | `{ invite_code }` — l'ancien code cesse de fonctionner ; demandes déjà envoyées conservées. 10 / heure.                                                                                                                                                                                                                                                                                                                                                                                       | `KF005`, `KF008`                                       |
| `delete_social_profile()`                                                                      | `{ deleted: boolean }` — « quitter les amis » : tout est effacé (amitiés, demandes, stats, séances, réactions).                                                                                                                                                                                                                                                                                                                                                                               | —                                                      |
| `send_friend_request(p_code text)`                                                             | `{ status }` + `SocialProfile` de la cible si le code est valide. `status` : `pending` (envoyée), `accepted` (l'autre m'avait déjà invité), `already_requested`, `already_friends`, `self`, `unknown_code` (seul champ). Le code est normalisé (majuscules, espaces et tirets retirés). 20 tentatives / heure, **codes inconnus compris**, et au plus 30 codes **inconnus** par jour (UTC) et par compte (vérifié avant la recherche : pas d'oracle ; un bon code ne consomme pas ce budget). | `22023` (null ou > 64 car.), `KF005`, `KF007`, `KF008` |
| `respond_friend_request(p_from uuid, p_accept boolean)`                                        | `{ status: 'accepted' \| 'declined', user_id }` — seulement une demande **reçue** en attente.                                                                                                                                                                                                                                                                                                                                                                                                 | `22023`, `KF007`, `KF009`                              |
| `remove_friend(p_other uuid)`                                                                  | `{ removed: boolean }` — retire un ami, **annule** une demande envoyée ou **refuse** une demande reçue ; efface les réactions croisées. Idempotent.                                                                                                                                                                                                                                                                                                                                           | `22023`                                                |
| `publish_shared_stats(p_payload jsonb)`                                                        | `{ updated_at }` — remplace les stats publiées. Visibilité `stats` ou `sessions`.                                                                                                                                                                                                                                                                                                                                                                                                             | `22023`, `KF005`, `KF006`                              |
| `publish_shared_session(p_session_id text, p_payload jsonb)`                                   | `{ id: uuid, kept: true }` ou `{ id: null, kept: false }` (séance plus ancienne que les 30 conservées). Upsert ; purge au-delà de 30 (par `startedAt`). Visibilité `sessions`.                                                                                                                                                                                                                                                                                                                | `22023`, `KF005`, `KF006`                              |
| `unpublish_shared_session(p_session_id text)`                                                  | `{ removed: boolean }` (séance supprimée localement, par ex.). Idempotent.                                                                                                                                                                                                                                                                                                                                                                                                                    | `22023`                                                |
| `list_friends()`                                                                               | `{ me: MyProfile \| null, friends: (SocialProfile & { visibility, since })[], incoming: (SocialProfile & { requested_at })[], outgoing: (SocialProfile & { requested_at })[] }` — amis triés par pseudo, demandes par date desc. ; `incoming` : les 100 plus récentes au plus (réponse bornée en cas d'inondation).                                                                                                                                                                           | —                                                      |
| `friend_profile(p_user uuid)`                                                                  | `SocialProfile & { visibility, since, stats: (SharedStats & { updated_at }) \| null, sessions: SharedSessionView[] }` — `stats` si visibilité ≥ `stats` ; `sessions` : 10 dernières si visibilité = `sessions`, sinon `[]`.                                                                                                                                                                                                                                                                   | `42501` si non ami (ou inexistant : même réponse)      |
| `friends_feed(p_before timestamptz = null, p_before_id uuid = null, p_limit int = 20)`         | `{ items: (SocialProfile & SharedSessionView)[], next: { before, before_id } \| null }` — séances des amis en visibilité `sessions`, `started_at` desc. Page suivante : repasser `next`. `p_limit` 1–50.                                                                                                                                                                                                                                                                                      | `22023`                                                |
| `react(p_session uuid, p_on boolean)`                                                          | `{ reactions: number, reacted_by_me: boolean }` — 💪 posé / retiré (idempotent). Seulement sur la séance **visible** d'un **ami** (pas la sienne).                                                                                                                                                                                                                                                                                                                                            | `22023`, `42501` (non visible : même réponse)          |
| `react_with(p_session uuid, p_emoji text)` (013)                                               | `{ reactions, reacted_by_me, my_reaction, reaction_counts }` — pose, change (une réaction par personne et par séance) ou retire (`p_emoji` null) sa réaction 💪 🔥 👏. Mêmes règles d'accès que `react`. Les séances lues (`friends_feed`, `friend_profile`) portent aussi `reaction_counts` (`{ "💪": 2 }`) et `my_reaction` ; leur absence indique un serveur sans 013 : l'app garde le 💪 seul.                                                                                            | `22023` (emoji hors liste), `42501`                    |
| `set_social_photo(p_photo text, p_at timestamptz)` (014)                                       | `{ photo_at }` — montre, change (`p_photo`) ou retire (`null`) SA photo. `p_at` : date du changement sur l'appareil ; plus ancienne que celle du serveur, sans effet ; dans le futur (téléphone déréglé), ramenée à maintenant. Les deux `null` : ligne effacée, quelle que soit la date. 30 / heure.                                                                                                                                                                                         | `22023`, `KF005`, `KF008`                              |
| `friend_photos(p_users uuid[])` (014)                                                          | `{ "<uuid>": "data:image/jpeg;base64,…" }` — photos de soi et de ses amis acceptés, 1 à 20 comptes par appel ; un compte sans photo, ou qui n'est pas un ami, est absent.                                                                                                                                                                                                                                                                                                                     | `22023`                                                |

### Codes d'erreur (`error.code` de supabase-js)

| Code    | Sens                                                                | Message UI suggéré                                              |
| ------- | ------------------------------------------------------------------- | --------------------------------------------------------------- |
| `42501` | non connecté, ou cible inaccessible (non ami, séance non visible)   | « Ce profil n'est pas accessible. »                             |
| `22023` | paramètre ou payload invalide (`details` = motif, pour le débogage) | « Données invalides. » (bug client : ne pas afficher `details`) |
| `KF005` | profil social absent : appeler `ensure_social_profile` d'abord      | — (le client crée le profil avant)                              |
| `KF006` | publication refusée par la visibilité actuelle                      | — (ne pas publier ; resynchroniser la visibilité)               |
| `KF007` | limite atteinte : 300 amis, ou 50 demandes envoyées en attente      | « Limite d'amis atteinte. »                                     |
| `KF008` | trop de tentatives (`details` = `retry_after_seconds=N`)            | « Trop de tentatives, réessayez dans N min. »                   |
| `KF009` | demande introuvable (déjà traitée ou annulée)                       | « Cette demande n'existe plus. »                                |

Issues de `send_friend_request` à afficher (pas des erreurs) : `unknown_code` « Code
inconnu », `self` « C'est votre propre code », `already_friends` « Vous êtes déjà amis »,
`already_requested` « Demande déjà envoyée ». Elles ne sont pas levées en exception pour que
la tentative **reste comptée** dans le rate limit (une exception annulerait l'incrément et
permettrait de deviner des codes).

## 5. Intégration client (recommandations)

- **Lien d'invitation** : `https://<app>/amis?invite=XXXXXXXX` (l'app lit aussi `?code=`) (routes par chemin,
  `?query` ignorée par `src/router.ts` pour la résolution) ; le client extrait le code et
  appelle `send_friend_request` après confirmation (connexion requise : sinon mémoriser le
  code et le proposer après connexion).
  Le QR encode ce lien. Le code peut être affiché `XXXX-XXXX` (le tiret est accepté).
- **Publication** : après chaque séance terminée (si visibilité = `sessions`) →
  `publish_shared_session(session.id, résumé)` ; après une séance ou au passage sur la page
  Amis (au plus une fois par jour, ou si les valeurs changent) → `publish_shared_stats`.
  Au passage de `none` → `stats`/`sessions`, publier les stats (et les 30 dernières séances au
  besoin). Suppression locale d'une séance → `unpublish_shared_session`.
- Le résumé est construit **par une fonction pure** (packages/core) qui ne lit que
  `WorkoutSession` (nom, modèle, dates, séries : charge / répétitions / durée / distance) :
  jamais notes, ressenti, poids corporel ni nutrition. `durationMin = round((endedAt −
startedAt) / 60 000)` borné à 1440.
- Affichage : toujours `x-text` (jamais `x-html`) pour pseudo, noms de séances et
  d'exercices.
- Hors ligne : les RPC échouent ; ne rien mettre en file (la publication suivante remplace).

## 5 bis. Photo de profil (10.20, migration 014)

La photo est choisie et cadrée dans Profil ; elle reste sur l'appareil et dans les données du compte
(`STORAGE_KEYS.AVATAR` : `{ src, at, shared }`, JPEG de 256 points, 40 000 caractères au plus, sans
les informations de prise de vue). La montrer aux amis est un **second** choix, éteint au départ.

- **Qui décide** : l'appareil. `shared` et `src` disent ce que les amis doivent voir ; `at` date le
  dernier changement (toujours après le précédent, même si l'heure du téléphone a reculé). Le serveur
  suit (`lib/friends/photo.ts`) : `alignPhoto` compare son `photo_at` au profil lu, et n'envoie que
  s'il est différent **et** que ce changement ne lui a pas déjà été dit (`told`) : un appareil en
  retard n'écrase donc jamais le choix fait sur un autre.
- **Hors ligne** : `photo.pending` est noté, pose `FRIENDS_ACTIVE`, et l'envoi repart au retour du
  réseau ou au démarrage suivant, sans rouvrir la page (`auto-publish.ts`).
- **Retirer la photo** remet `shared` à faux : la prochaine n'est montrée que si on le redemande.
  Même chose en quittant les amis ou en créant un nouveau profil d'ami (`forgetPhotoConsent`).
- **« Supprimer toutes mes données »** efface d'abord ce que voient les amis (`eraseShared` :
  visibilité `none`, puis photo effacée avec sa date) ; hors ligne, `erase` est noté et repris de la
  même façon. Le pseudo et la liste d'amis restent, comme le compte.
- **Celles des amis** : lues par lots de 20 (60 au plus par écran), seulement si `photo_at` a changé,
  gardées en mémoire tant que l'app est ouverte, jamais écrites sur l'appareil. L'app n'affiche qu'un
  JPEG en `data:` de 1024 points au plus de côté (lu dans son en-tête) ; sinon, l'emoji.
- **Sans la migration 014** : `photo_at` absent, l'interrupteur n'apparaît pas, rien d'autre ne change.

## 6. Exploitation

- Rejouer 011 **après** 012 retire les droits accordés par 012, 013 et 014 (011 remet les droits de
  tout `public` à zéro) ; rejouer 012 retire `photo_at` : rejouer alors 012, 013 puis 014.
  `test-sql.sh` rejoue 010 → 014 dans l'ordre.
- Les compteurs de rate limit (`rate_limits`, scopes `social_friend_request`, `social_invite_code`
  et `social_photo`) sont purgés par `purge_security_counters()` (011).
- Rien à purger périodiquement : le nombre de lignes par compte est borné (1 profil, 1 stats,
  1 photo, 30 séances, 300 amis + 50 demandes envoyées, réactions bornées par les séances visibles).

## 7. Intégration dans l'app

### Fichiers

| Rôle                                    | Fichier                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| Résumés publiés (pur), codes, pseudo    | `packages/core/src/domain/social-share.domain.ts`                                |
| Encodeur QR maison (octets, niveau M)   | `packages/core/src/domain/qr.domain.ts`                                          |
| Appels RPC typés, erreurs en français   | `packages/adapter-web/src/supabase/FriendsRemote.ts`                             |
| Client du compte connecté, lien du site | `apps/web/src/lib/friends/client.ts`                                             |
| État local par compte                   | `apps/web/src/lib/friends/state.ts`                                              |
| Publication (quoi, quand, reprise)      | `apps/web/src/lib/friends/publish.ts`, `auto-publish.ts`                         |
| Textes de confidentialité, réglage      | `apps/web/src/lib/friends/actions.ts`                                            |
| Photo de profil, la mienne et les leurs | `apps/web/src/lib/friends/photo.ts` (§ 5 bis)                                    |
| Emojis dessinés (avatars, réactions)    | `apps/web/src/lib/emoji-directive.ts`, `lib/emoji/`                              |
| Partage du lien                         | `apps/web/src/lib/share-out.ts` (aussi séances et profil)                        |
| Fil : séances + records, carte accueil  | `apps/web/src/lib/friends/feed.ts`, `feed-card.ts` (v9.37.0)                     |
| Pages                                   | `pages/friends.{html,page.ts}` (`/amis`), `pages/friend.{html,page.ts}` (`/ami`) |
| Profil › Amis et partage                | `components/friends-sharing.ts` (section de `pages/profile.html`)                |

Tout ce code est dans **un seul lot à la demande** (`lib-friends`, `FRIENDS_MODULES` dans
`apps/web/vite.config.ts`) : le JS de démarrage n'en contient que le relais d'événements
de `main.ts` et les routes (+0,5 KiB gzip). Aucun de ces modules n'importe statiquement le
routeur (test `page-friends.test.ts`).

### Parcours

1. **Accès** : Profil › « Amis et partage » (lien vers `/amis`, confidentialité, code),
   carte « Fil des amis » de l'accueil (« Tout voir ») ou lien d'invitation. Pas de nouvel
   onglet.
2. **Sans compte** (invité, déconnecté, Supabase non configuré) : écran « Un compte est
   nécessaire » avec « Se connecter » ; **aucun appel**. Un code reçu par lien est gardé
   7 jours (`FRIENDS_PENDING_INVITE`) ; après la connexion (`auth-callback`, retour OAuth
   de l'app dans `lib/mobile.ts`), l'app ouvre `/amis`, qui propose d'envoyer la demande.
3. **Premier passage** : pseudo (proposé depuis le prénom du profil), avatar emoji +
   couleur, confidentialité **« Rien » par défaut**, avec ce que chaque niveau montre et ce
   qui n'est jamais partagé. `ensure_social_profile`, puis `set_social_visibility` si un
   niveau de partage est choisi.
4. **Page Amis** : invitation reçue (confirmation), mon profil et mon réglage, demandes
   reçues (Accepter / Refuser), amis (vers `/ami?id=`), demandes envoyées (Annuler), fil
   `friends_feed` avec 💪 (optimiste, annulé si le serveur refuse) et « Voir plus ».
   Depuis la v9.37.0, le fil mêle aussi les **records récents** des amis qui partagent leurs
   stats (`SharedStats.recentRecords`, lus par `friend_profile`, au plus 12 amis, en
   parallèle, un échec ignoré) : « Paul : record au squat 120 kg × 5 ». Tri par date
   (record daté à midi, la séance d'abord le même instant), sans doublon (séance par `id`,
   record par ami + exercice + date + série) ; tant que « Voir plus » reste possible, un
   record plus ancien que la dernière séance chargée attend (`mergeFeed`). Aucun RPC ni
   payload nouveau. Sans compte ou sans ami (v10.16) : un exemple encadré, défi de la semaine et
   fil, aux noms et aux chiffres inventés (`showExample`), à la place du fil vide.
   **Accueil** : carte « Fil des amis » (3 derniers éléments, « Tout voir »), module chargé
   à la demande seulement avec un compte connecté (pas invité, session valide) et le réseau
   (`friendsCardWanted`) ; masquée sans un mot sans profil social, sans ami, fil vide ou
   erreur. Lecture gardée 60 s (revenir sur l'accueil ne relance pas les appels).
5. **Inviter** : code `XXXX-XXXX`, QR du lien (web si un site public est connu :
   `VITE_PUBLIC_SITE_URL` ou origine HTTPS publique ; sinon lien de l'app), Partager
   (feuille native, Web Share, sinon copie), Copier le code, saisie du code d'un ami.
6. **Lien profond** `com.lamajoker.kinetic://amis?invite=CODE` (`lib/deep-link.ts`) :
   ouvre `/amis?invite=CODE`, seul un code au bon format est transmis. Sur Android, l'app
   installée ouvre aussi le lien du site (`https://<site>/amis?invite=CODE`, depuis la 10.15.3 :
   `ANDROID.md`, « Links opened by the app »).
7. **Profil d'un ami** : série, séances et tonnage du mois (avec le mois concerné),
   records récents, 10 dernières séances avec 💪 ; « Ne partage rien » s'il est à « Rien » ;
   non-ami ou inconnu : « Ce profil n'est pas accessible » ; « Retirer de mes amis » avec
   confirmation.
8. **Profil › Amis et partage** : réglage modifiable à tout moment (baisser efface du
   serveur, monter republie tout), « Montrer ma photo de profil » (si on en a une), nouveau
   code (confirmation : l'ancien cesse de marcher), « Quitter les amis »
   (`delete_social_profile`, tout est effacé).

### Publication automatique

- `main.ts` relaie `EVENT_SESSION_SAVED`, `EVENT_SESSION_DELETED` (nouveau, émis par
  Séances › Supprimer), `online` et le démarrage (6 s après le premier écran) vers
  `lib/friends/auto-publish.ts`, **seulement si** `FRIENDS_ACTIVE` contient un compte
  (posé quand la visibilité ≠ « Rien », ou qu'un effacement ou un changement de photo attend le
  réseau). Sans lui, rien n'est chargé ni appelé.
- Le module vérifie que la session active est ce compte (jamais en invité, ni pour un
  autre compte), regroupe les événements (1,5 s : un import en lot = une publication) et
  n'exécute qu'une publication à la fois.
- `« Mes stats »` : `publish_shared_stats` si les stats ont changé (empreinte sans la date)
  ou au plus une fois par jour. `« Séances »` : en plus, `publish_shared_session` pour les
  séances enregistrées / modifiées **parmi les 30 plus récentes**, et
  `unpublish_shared_session` pour les séances supprimées. Au passage à un niveau supérieur :
  stats et 30 dernières séances republiées.
- **Hors-ligne** : les envois restent notés dans l'état local (`pendingPublish`,
  `pendingUnpublish`, 30 au plus) et partent au retour du réseau ou au démarrage suivant ;
  l'app n'est jamais bloquée. `KF006` (réglage baissé ailleurs) : visibilité relue ;
  `KF005` : état local effacé ; résumé refusé (`22023`) : abandonné, signalé en journal.
- Contenu : uniquement `buildSharedStats` / `buildSharedSession` (core, testés) : nom,
  modèle, date, durée, nombre de séries, tonnage, 5 exercices principaux avec leur
  meilleure série ; série de jours, séances et tonnage du mois, 5 records. Jamais : notes
  de séries, RPE, calories, poids corporel, mensurations, photos de progrès, nutrition.

### Limites connues

- L'état local (visibilité connue) est par appareil : un réglage fait sur un autre appareil
  est relu à la prochaine visite de la page Amis ou du Profil (ou par `KF006`).
- `database.types.ts` est complété à la main pour les 16 RPC (non régénéré).
- Un appareil resté hors ligne montre l'ancienne photo d'un ami jusqu'à la prochaine ouverture de
  l'app avec du réseau.
- E2E : deux builds. `dist` (sans Supabase) teste le mode invité
  (`tests/e2e/friends.spec.ts`). `dist-e2e-friends` (`pnpm build:e2e:friends`, lancé par
  `pnpm build:e2e`, `apps/web/.env.e2e-friends`) vise une adresse Supabase FACTICE que
  Playwright intercepte : `tests/e2e/friends-connected.spec.ts` rejoue les parcours connectés
  (premier réglage, invitation, demande, fil et 💪, photos, profil d'un ami, retrait, confidentialité,
  invitation par lien, hors-ligne, Profil, publication au démarrage, clavier, axe clair/sombre)
  sur un faux serveur en mémoire (`tests/e2e/support/fake-supabase.ts`), avec la CSP de
  `vercel.json`. Pas de vraie connexion OAuth/lien magique : la session est posée sur
  l'appareil.

## 8. Revue « attaquant » (tests `97_friends_attacks.sql` et `98_friends_photos.sql`)

Avec un compte gratuit, la clé anon et son propre JWT, il est vérifié qu'on ne peut pas :
lire le profil, la photo de profil, les stats, les séances ou les réactions d'un non-ami (ni
par RPC, ni en accès direct, ni pendant une demande en attente) ; distinguer un compte réel d'un uuid
inventé (`friend_profile`, `respond_friend_request` : même code, même message) ; accepter
sa propre demande à la place de la cible ou celle d'un tiers ; forger une amitié, une
réaction ou une séance par écriture directe ; publier un champ sensible (notes, RPE, poids
corporel, photo de progrès) ou un texte énorme ; garder un accès après un retrait d'ami ou un passage
à « Rien ». Le HTML d'un nom de séance reste du texte (affiché en `x-text`, jamais
`x-html`).

Corrigé lors de cette revue :

- **Force brute multi-comptes** : la limite de 20 essais / heure était par compte ; avec
  beaucoup de comptes, 480 codes / jour / compte. Ajout d'un budget de 30 codes
  **inconnus** / jour / compte (vérifié avant la recherche, consommé seulement par un
  échec). Entropie : 31⁸ ≈ 8,5·10¹¹ (~39 bits) ; un code trouvé ne donne qu'une demande
  en attente (pseudo et avatar de la cible), jamais ses données.
- **Avatar invisible / directionnel** : U+200B/C/E/F et U+2060–206F étaient admis dans
  l'emoji d'avatar ; ils sont refusés (ZWJ et VS16 restent admis).
- **Inondation de demandes reçues** : `list_friends.incoming` est borné aux 100 plus
  récentes.

Risques résiduels assumés : un compte qui connaît le code peut renvoyer une demande après
un refus (parade : « Nouveau code ») ; quelqu'un qui a reçu le code apprend l'identifiant
(uuid) du compte, qui ne donne accès à rien ; la création massive de comptes relève des
réglages d'authentification Supabase (confirmation d'e-mail, captcha).
