-- ============================================================================
-- Migration 012 : amis (invitation par code, profil d'ami, fil, réactions 💪)
-- ============================================================================
-- Référence : docs/architecture/friends.md (interface client, payloads, erreurs) et
-- docs/architecture/security.md. À appliquer APRÈS 011.
--
--  1. tables          social_profiles, friendships, shared_stats, shared_sessions,
--                     session_reactions (RLS activée ET forcée, aucun droit anon)
--  2. validation      fonctions internes social_* (non exécutables par les clients) :
--                     pseudo, avatar, schéma STRICT des résumés publiés
--  3. RPC client      ensure_social_profile, set_social_visibility, regenerate_invite_code,
--                     delete_social_profile, send_friend_request, respond_friend_request,
--                     remove_friend, publish_shared_stats, publish_shared_session,
--                     unpublish_shared_session, list_friends, friend_profile,
--                     friends_feed, react
--  4. droits          liste blanche explicite (011 a fermé les droits par défaut)
--
-- CONFIDENTIALITÉ : rien n'est partagé par défaut (visibility = 'none'). Seuls des
-- RÉSUMÉS publiés par l'app, au schéma fermé (clés en liste blanche, tailles bornées),
-- sont stockés ici ; jamais user_storage, poids corporel, mensurations, photos,
-- nutrition ni notes. Un non-ami ne lit rien : aucune policy ne donne accès aux lignes
-- d'autrui, toute lecture croisée passe par une RPC qui vérifie l'amitié acceptée.
-- Toutes les données sociales dépendent de social_profiles (ON DELETE CASCADE), qui
-- dépend de auth.users : supprimer son compte ou son profil social efface tout.
--
-- NON DESTRUCTIVE : ne touche à aucun objet existant.
-- IDEMPOTENTE : CREATE … IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS ;
-- rejouée par scripts/test-sql.sh. NB : rejouer 011 APRÈS 012 retire les droits
-- accordés ici (011 §4a/§5j remet tout à zéro) : rejouer alors 012.
-- ============================================================================


-- ─── 0. Pré-requis ──────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_roles
    where rolname = current_user and (rolsuper or rolbypassrls)
  ) then
    raise exception 'Migration 012 : le rôle % doit avoir BYPASSRLS (ou être superuser)', current_user;
  end if;
  if to_regprocedure('public.consume_rate_limit(text, text, integer, integer)') is null then
    raise exception 'Migration 012 : appliquer d''abord la migration 011';
  end if;
end
$$;


-- ─── 1. Tables ──────────────────────────────────────────────────────────────

-- 1a. Profil social : pseudo + avatar (emoji + couleur, jamais d'URL), visibilité,
-- code d'invitation. Le pseudo n'est PAS unique : il n'y a pas de recherche, l'ami
-- est désigné par son code ; l'unicité créerait un oracle d'existence des pseudos.
create table if not exists public.social_profiles (
  user_id      uuid        primary key references auth.users (id) on delete cascade,
  handle       text        not null,
  avatar_emoji text        not null default '💪',
  avatar_color text        not null default '#6366f1',
  visibility   text        not null default 'none',
  invite_code  text        not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint social_profiles_visibility check (visibility in ('none', 'stats', 'sessions')),
  constraint social_profiles_invite_code check (invite_code ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  constraint social_profiles_invite_code_key unique (invite_code),
  constraint social_profiles_handle_len check (char_length(handle) between 2 and 24 and octet_length(handle) <= 96),
  constraint social_profiles_avatar_color check (avatar_color ~ '^#[0-9a-f]{6}$'),
  constraint social_profiles_avatar_emoji_len check (char_length(avatar_emoji) between 1 and 16
                                                     and octet_length(avatar_emoji) <= 64)
);

-- 1b. Amitiés : une ligne par paire NON ORDONNÉE (user_a < user_b), demande puis
-- acceptation. Refus / retrait = suppression de la ligne.
create table if not exists public.friendships (
  user_a       uuid        not null references public.social_profiles (user_id) on delete cascade,
  user_b       uuid        not null references public.social_profiles (user_id) on delete cascade,
  status       text        not null default 'pending',
  requested_by uuid        not null,
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  primary key (user_a, user_b),
  constraint friendships_ordered check (user_a < user_b),
  constraint friendships_status check (status in ('pending', 'accepted')),
  constraint friendships_requested_by check (requested_by in (user_a, user_b)),
  constraint friendships_accepted_at check ((status = 'accepted') = (accepted_at is not null))
);
create index if not exists idx_friendships_user_b on public.friendships (user_b);

-- 1c. Statistiques publiées (une ligne par utilisateur).
create table if not exists public.shared_stats (
  user_id    uuid        primary key references public.social_profiles (user_id) on delete cascade,
  payload    jsonb       not null,
  updated_at timestamptz not null default now(),
  constraint shared_stats_payload_size check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 8192)
);

-- 1d. Séances publiées (résumés ; au plus 30 par utilisateur, purge dans la RPC).
create table if not exists public.shared_sessions (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references public.social_profiles (user_id) on delete cascade,
  session_id text        not null,
  started_at timestamptz not null,
  payload    jsonb       not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shared_sessions_user_session_key unique (user_id, session_id),
  constraint shared_sessions_session_id check (session_id ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  constraint shared_sessions_payload_size check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 4096)
);
create index if not exists idx_shared_sessions_user_started
  on public.shared_sessions (user_id, started_at desc, id desc);

-- 1e. Réactions (💪 seulement, une par personne et par séance).
create table if not exists public.session_reactions (
  session_ref uuid        not null references public.shared_sessions (id) on delete cascade,
  user_id     uuid        not null references public.social_profiles (user_id) on delete cascade,
  emoji       text        not null default '💪',
  created_at  timestamptz not null default now(),
  primary key (session_ref, user_id),
  constraint session_reactions_emoji check (emoji = '💪')
);
create index if not exists idx_session_reactions_user on public.session_reactions (user_id);

-- 1f. RLS activée et forcée ; seule la lecture de SES propres lignes est permise en
-- accès direct (profil social, stats et séances publiées). friendships et
-- session_reactions : aucune policy (RPC seulement).
alter table public.social_profiles   enable row level security;
alter table public.social_profiles   force  row level security;
alter table public.friendships       enable row level security;
alter table public.friendships       force  row level security;
alter table public.shared_stats      enable row level security;
alter table public.shared_stats      force  row level security;
alter table public.shared_sessions   enable row level security;
alter table public.shared_sessions   force  row level security;
alter table public.session_reactions enable row level security;
alter table public.session_reactions force  row level security;

drop policy if exists social_profiles_select_own on public.social_profiles;
create policy social_profiles_select_own on public.social_profiles
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists shared_stats_select_own on public.shared_stats;
create policy shared_stats_select_own on public.shared_stats
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists shared_sessions_select_own on public.shared_sessions;
create policy shared_sessions_select_own on public.shared_sessions
  for select to authenticated using (user_id = (select auth.uid()));

drop trigger if exists social_profiles_updated_at on public.social_profiles;
create trigger social_profiles_updated_at
  before update on public.social_profiles
  for each row execute function public.set_updated_at();


-- ─── 2. Validation (fonctions internes, non exposées) ───────────────────────

-- Texte affichable : longueur bornée, non vide, sans caractère de contrôle (C0/C1),
-- sans caractère invisible ni de contrôle bidirectionnel (usurpation visuelle).
create or replace function public.social_text_ok(p_text text, p_min integer, p_max integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_text is not null
     and char_length(p_text) between p_min and p_max
     and pg_catalog.btrim(p_text) <> ''
     and p_text !~ '[\x01-\x1f\x7f-\x9f\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]'
$$;

-- Pseudo : texte affichable de 2 à 24 caractères, sans < > & " \ ` (défense en
-- profondeur : le client affiche toujours en texte).
create or replace function public.social_handle_ok(p_handle text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.social_text_ok(p_handle, 2, 24)
     and octet_length(p_handle) <= 96
     and p_handle = pg_catalog.btrim(p_handle)
     and p_handle !~ '[<>&"\\`]'
     and p_handle !~ '  '
$$;

-- Avatar : 1 à 16 caractères NON ASCII (emoji, y compris séquences ZWJ), sans contrôle
-- ni caractère invisible ou directionnel (U+200B/C/E/F, U+2060-206F : seul le ZWJ U+200D
-- des emoji composés est admis).
create or replace function public.social_emoji_ok(p_emoji text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_emoji is not null
     and char_length(p_emoji) between 1 and 16
     and octet_length(p_emoji) <= 64
     and p_emoji !~ '[\x01-\x7f\x80-\x9f\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]'
$$;

create or replace function public.social_json_str_ok(p_value jsonb, p_min integer, p_max integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_typeof(p_value) = 'string'
                  and public.social_text_ok(p_value #>> '{}', p_min, p_max), false)
$$;

create or replace function public.social_json_num_ok(p_value jsonb, p_min numeric, p_max numeric, p_integer boolean)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_typeof(p_value) = 'number'
                  and p_value::numeric between p_min and p_max
                  and (not p_integer or p_value::numeric = pg_catalog.trunc(p_value::numeric)), false)
$$;

-- Objet aux clés en liste blanche, avec clés obligatoires.
create or replace function public.social_json_keys_ok(p_value jsonb, p_allowed text[], p_required text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_typeof(p_value) = 'object'
                  and not exists (select 1 from pg_catalog.jsonb_object_keys(p_value) k
                                  where k <> all (p_allowed))
                  and p_required <@ array(select pg_catalog.jsonb_object_keys(p_value)), false)
$$;

-- Horodatage ISO 8601 complet (avec fuseau) → timestamptz, NULL si invalide.
create or replace function public.social_json_ts(p_value jsonb)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare v_text text;
begin
  if p_value is null or pg_catalog.jsonb_typeof(p_value) <> 'string' then return null; end if;
  v_text := p_value #>> '{}';
  if v_text !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}(:?\d{2})?)$' then
    return null;
  end if;
  return v_text::timestamptz;
exception when others then
  return null;
end;
$$;

-- Date « AAAA-MM-JJ » valide.
create or replace function public.social_json_date_ok(p_value jsonb)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_value is null or pg_catalog.jsonb_typeof(p_value) <> 'string'
     or (p_value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
    return false;
  end if;
  return (p_value #>> '{}')::date between date '2000-01-01' and date '2100-12-31';
exception when others then
  return false;
end;
$$;

-- Meilleure série / record : charge, répétitions, durée, distance (tous facultatifs).
create or replace function public.social_check_set(p_set jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.social_json_keys_ok(p_set, array['weightKg', 'reps', 'durationSec', 'distanceM'], '{}')
     and (p_set -> 'weightKg'    is null or public.social_json_num_ok(p_set -> 'weightKg', 0, 2000, false))
     and (p_set -> 'reps'        is null or public.social_json_num_ok(p_set -> 'reps', 0, 1000, true))
     and (p_set -> 'durationSec' is null or public.social_json_num_ok(p_set -> 'durationSec', 0, 86400, true))
     and (p_set -> 'distanceM'   is null or public.social_json_num_ok(p_set -> 'distanceM', 0, 1000000, false))
$$;

-- Résumé de statistiques : NULL si valide, sinon le motif du refus.
create or replace function public.social_check_stats(p jsonb)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare r jsonb;
begin
  if p is null or pg_catalog.jsonb_typeof(p) <> 'object' then return 'payload: objet attendu'; end if;
  if pg_catalog.octet_length(p::text) > 8192 then return 'payload: 8 Ko maximum'; end if;
  if not public.social_json_keys_ok(p,
       array['streak', 'sessionsThisMonth', 'tonnageThisMonth', 'month', 'recentRecords', 'updatedAt'],
       array['streak', 'sessionsThisMonth', 'tonnageThisMonth', 'month', 'recentRecords', 'updatedAt']) then
    return 'payload: clés attendues streak, sessionsThisMonth, tonnageThisMonth, month, recentRecords, updatedAt (et aucune autre)';
  end if;
  if not public.social_json_num_ok(p -> 'streak', 0, 100000, true) then return 'streak: entier 0-100000'; end if;
  if not public.social_json_num_ok(p -> 'sessionsThisMonth', 0, 1000, true) then
    return 'sessionsThisMonth: entier 0-1000';
  end if;
  if not public.social_json_num_ok(p -> 'tonnageThisMonth', 0, 100000000, false) then
    return 'tonnageThisMonth: nombre 0-100000000 (kg)';
  end if;
  if pg_catalog.jsonb_typeof(p -> 'month') <> 'string' or (p ->> 'month') !~ '^(20\d\d)-(0[1-9]|1[0-2])$' then
    return 'month: « AAAA-MM »';
  end if;
  if public.social_json_ts(p -> 'updatedAt') is null then return 'updatedAt: horodatage ISO 8601'; end if;
  if pg_catalog.jsonb_typeof(p -> 'recentRecords') <> 'array'
     or pg_catalog.jsonb_array_length(p -> 'recentRecords') > 5 then
    return 'recentRecords: tableau de 5 éléments maximum';
  end if;
  for r in select * from pg_catalog.jsonb_array_elements(p -> 'recentRecords') loop
    if not public.social_json_keys_ok(r, array['exercise', 'date', 'weightKg', 'reps', 'e1rmKg', 'durationSec', 'distanceM'],
                                      array['exercise', 'date'])
       or not public.social_json_str_ok(r -> 'exercise', 1, 60)
       or not public.social_json_date_ok(r -> 'date')
       or not public.social_check_set(r - 'exercise' - 'date' - 'e1rmKg')
       or (r -> 'e1rmKg' is not null and not public.social_json_num_ok(r -> 'e1rmKg', 0, 3000, false)) then
      return 'recentRecords: élément invalide {exercise, date, weightKg?, reps?, e1rmKg?, durationSec?, distanceM?}';
    end if;
  end loop;
  return null;
end;
$$;

-- Résumé de séance : NULL si valide, sinon le motif du refus.
create or replace function public.social_check_session(p jsonb)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  e  jsonb;
  ts timestamptz;
begin
  if p is null or pg_catalog.jsonb_typeof(p) <> 'object' then return 'payload: objet attendu'; end if;
  if pg_catalog.octet_length(p::text) > 4096 then return 'payload: 4 Ko maximum'; end if;
  if not public.social_json_keys_ok(p,
       array['name', 'templateName', 'startedAt', 'durationMin', 'setCount', 'tonnageKg', 'topExercises'],
       array['name', 'startedAt', 'durationMin', 'topExercises']) then
    return 'payload: clés name, startedAt, durationMin, topExercises (+ templateName?, setCount?, tonnageKg?) et aucune autre';
  end if;
  if not public.social_json_str_ok(p -> 'name', 1, 80) then return 'name: texte 1-80'; end if;
  if p -> 'templateName' is not null and pg_catalog.jsonb_typeof(p -> 'templateName') <> 'null'
     and not public.social_json_str_ok(p -> 'templateName', 1, 80) then
    return 'templateName: texte 1-80 ou null';
  end if;
  ts := public.social_json_ts(p -> 'startedAt');
  if ts is null or ts < timestamptz '2000-01-01 00:00Z' or ts > pg_catalog.now() + interval '1 day' then
    return 'startedAt: horodatage ISO 8601 (pas dans le futur)';
  end if;
  if not public.social_json_num_ok(p -> 'durationMin', 0, 1440, true) then return 'durationMin: entier 0-1440'; end if;
  if p -> 'setCount' is not null and not public.social_json_num_ok(p -> 'setCount', 0, 500, true) then
    return 'setCount: entier 0-500';
  end if;
  if p -> 'tonnageKg' is not null and not public.social_json_num_ok(p -> 'tonnageKg', 0, 1000000, false) then
    return 'tonnageKg: nombre 0-1000000';
  end if;
  if pg_catalog.jsonb_typeof(p -> 'topExercises') <> 'array'
     or pg_catalog.jsonb_array_length(p -> 'topExercises') > 5 then
    return 'topExercises: tableau de 5 éléments maximum';
  end if;
  for e in select * from pg_catalog.jsonb_array_elements(p -> 'topExercises') loop
    if not public.social_json_keys_ok(e, array['name', 'sets', 'best'], array['name', 'sets'])
       or not public.social_json_str_ok(e -> 'name', 1, 60)
       or not public.social_json_num_ok(e -> 'sets', 0, 100, true)
       or (e -> 'best' is not null and pg_catalog.jsonb_typeof(e -> 'best') <> 'null'
           and not public.social_check_set(e -> 'best')) then
      return 'topExercises: élément invalide {name, sets, best?: {weightKg?, reps?, durationSec?, distanceM?}}';
    end if;
  end loop;
  return null;
end;
$$;

-- Code d'invitation : 8 caractères sans ambiguïté (ni 0/O, ni 1/I/L), ~39 bits.
-- Aléa : gen_random_uuid() (cœur Postgres, CSPRNG), octets entièrement aléatoires
-- seulement, tirage par rejet (pas de biais modulo).
create or replace function public.social_new_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alpha constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; -- 31 symboles
  v_code  text := '';
  v_bytes bytea;
  v_byte  integer;
  i       integer;
begin
  while char_length(v_code) < 8 loop
    v_bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
    foreach i in array array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15] loop
      v_byte := pg_catalog.get_byte(v_bytes, i);
      if v_byte < 248 and char_length(v_code) < 8 then -- 248 = 8 × 31
        v_code := v_code || substr(v_alpha, v_byte % 31 + 1, 1);
      end if;
    end loop;
  end loop;
  return v_code;
end;
$$;

-- Amitié acceptée entre deux comptes.
create or replace function public.social_are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.friendships f
                 where f.user_a = least(p_a, p_b) and f.user_b = greatest(p_a, p_b)
                   and f.status = 'accepted')
$$;

-- Vue publique (pour un ami) d'un profil social.
create or replace function public.social_profile_json(p public.social_profiles)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('user_id', p.user_id, 'handle', p.handle,
    'avatar_emoji', p.avatar_emoji, 'avatar_color', p.avatar_color)
$$;

-- Séance partagée telle que vue par p_viewer (compteur et « j'ai réagi »).
create or replace function public.social_session_json(s public.shared_sessions, p_viewer uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', s.id, 'session_id', s.session_id, 'started_at', s.started_at, 'session', s.payload,
    'reactions', (select count(*) from public.session_reactions r where r.session_ref = s.id),
    'reacted_by_me', exists (select 1 from public.session_reactions r
                             where r.session_ref = s.id and r.user_id = p_viewer))
$$;

-- Appelant authentifié (42501 sinon).
create or replace function public.social_require_uid()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'amis : non authentifié' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- Profil social de l'appelant, verrouillé : sérialise les écritures sociales d'un
-- compte (KF005 s'il n'existe pas).
create or replace function public.social_require_profile(p_uid uuid)
returns public.social_profiles
language plpgsql
volatile
set search_path = ''
as $$
declare v public.social_profiles;
begin
  -- FOR NO KEY UPDATE (et non FOR UPDATE) : n'entre pas en conflit avec le
  -- FOR KEY SHARE des clés étrangères, sinon deux demandes croisées simultanées
  -- (chacune verrouillant son profil et vérifiant celui de l'autre) s'interbloquent.
  select * into v from public.social_profiles where user_id = p_uid for no key update;
  if not found then
    raise exception 'amis : créez d''abord votre profil social' using errcode = 'KF005';
  end if;
  return v;
end;
$$;

-- Plafonds anti-abus.
create or replace function public.social_check_rate(p_scope text, p_uid uuid, p_limit integer, p_window integer)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare v jsonb;
begin
  v := public.consume_rate_limit(p_scope, p_uid::text, p_limit, p_window);
  if not (v ->> 'allowed')::boolean then
    raise exception 'amis : trop de tentatives, réessayez plus tard'
      using errcode = 'KF008', detail = 'retry_after_seconds=' || (v ->> 'retry_after_seconds');
  end if;
end;
$$;


-- ─── 3. RPC exposées aux clients connectés ─────────────────────────────────
-- Toutes SECURITY DEFINER, search_path = '' et noms qualifiés ; elles n'agissent
-- QUE pour auth.uid() ; un autre compte (uuid) n'est qu'une cible dont l'accès est
-- conditionné par l'amitié (vérifiée sous verrou).

-- 3a. Mon profil social (créé au premier appel, mis à jour ensuite).
create or replace function public.ensure_social_profile(
  p_handle       text,
  p_avatar_emoji text default null,
  p_avatar_color text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := public.social_require_uid();
  v_handle text;
  v_row    public.social_profiles;
  i        integer;
begin
  v_handle := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_handle, '')), '\s+', ' ', 'g');
  if not public.social_handle_ok(v_handle) then
    raise exception 'amis : pseudo invalide (2 à 24 caractères, sans < > & " \ `)' using errcode = '22023';
  end if;
  if p_avatar_emoji is not null and not public.social_emoji_ok(p_avatar_emoji) then
    raise exception 'amis : avatar invalide (un emoji)' using errcode = '22023';
  end if;
  p_avatar_color := pg_catalog.lower(p_avatar_color);
  if p_avatar_color is not null and p_avatar_color !~ '^#[0-9a-f]{6}$' then
    raise exception 'amis : couleur invalide (#rrggbb)' using errcode = '22023';
  end if;

  update public.social_profiles
     set handle = v_handle,
         avatar_emoji = coalesce(p_avatar_emoji, avatar_emoji),
         avatar_color = coalesce(p_avatar_color, avatar_color)
   where user_id = v_uid
  returning * into v_row;

  if not found then
    for i in 1..5 loop
      begin
        insert into public.social_profiles (user_id, handle, avatar_emoji, avatar_color, invite_code)
        values (v_uid, v_handle, coalesce(p_avatar_emoji, '💪'), coalesce(p_avatar_color, '#6366f1'),
                public.social_new_invite_code())
        on conflict (user_id) do update
          set handle = excluded.handle,
              avatar_emoji = coalesce(p_avatar_emoji, public.social_profiles.avatar_emoji),
              avatar_color = coalesce(p_avatar_color, public.social_profiles.avatar_color)
        returning * into v_row;
        exit;
      exception when unique_violation then
        if i = 5 then raise; end if; -- collision de code (improbable) : nouveau tirage
      end;
    end loop;
  end if;

  return public.social_profile_json(v_row)
      || pg_catalog.jsonb_build_object('visibility', v_row.visibility, 'invite_code', v_row.invite_code);
end;
$$;

-- 3b. Visibilité. Quitter 'sessions' efface les séances publiées (et leurs
-- réactions) ; passer à 'none' efface aussi les stats : rien ne reste en base.
create or replace function public.set_social_visibility(p_visibility text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
  v_row public.social_profiles;
begin
  if p_visibility is null or p_visibility not in ('none', 'stats', 'sessions') then
    raise exception 'amis : visibilité invalide (none, stats, sessions)' using errcode = '22023';
  end if;
  v_row := public.social_require_profile(v_uid);
  update public.social_profiles set visibility = p_visibility where user_id = v_uid;
  if p_visibility <> 'sessions' then
    delete from public.shared_sessions where user_id = v_uid;
  end if;
  if p_visibility = 'none' then
    delete from public.shared_stats where user_id = v_uid;
  end if;
  return pg_catalog.jsonb_build_object('visibility', p_visibility);
end;
$$;

-- 3c. Nouveau code d'invitation (l'ancien cesse de fonctionner ; les demandes déjà
-- envoyées restent). 10 par heure.
create or replace function public.regenerate_invite_code()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := public.social_require_uid();
  v_row  public.social_profiles;
  v_code text;
  i      integer;
begin
  v_row := public.social_require_profile(v_uid);
  perform public.social_check_rate('social_invite_code', v_uid, 10, 3600);
  for i in 1..5 loop
    begin
      update public.social_profiles set invite_code = public.social_new_invite_code()
       where user_id = v_uid returning invite_code into v_code;
      exit;
    exception when unique_violation then
      if i = 5 then raise; end if;
    end;
  end loop;
  return pg_catalog.jsonb_build_object('invite_code', v_code);
end;
$$;

-- 3d. Quitter les amis : supprime le profil social et, en cascade, amitiés,
-- demandes, stats, séances publiées et réactions (données et réactions reçues).
create or replace function public.delete_social_profile()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
  v_n   integer;
begin
  delete from public.social_profiles where user_id = v_uid;
  get diagnostics v_n = row_count;
  return pg_catalog.jsonb_build_object('deleted', v_n > 0);
end;
$$;

-- 3e. Demande d'ami par code (20 tentatives par heure, codes invalides compris).
-- Si l'autre m'a déjà envoyé une demande, elle est acceptée.
-- Les issues « normales » (code inconnu, soi-même, déjà amis, déjà demandé) sont
-- RENVOYÉES dans "status" et non levées : une exception annulerait aussi
-- l'incrément du rate limit (la transaction de l'appel PostgREST est annulée), ce
-- qui rendrait le code d'invitation devinable par force brute.
create or replace function public.send_friend_request(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := public.social_require_uid();
  v_code   text;
  v_target public.social_profiles;
  v_a      uuid;
  v_b      uuid;
  v_f      public.friendships;
  i        integer;
begin
  if p_code is null or char_length(p_code) > 64 then
    raise exception 'amis : code invalide' using errcode = '22023';
  end if;
  perform public.social_require_profile(v_uid); -- verrou : appels sérialisés par compte
  perform public.social_check_rate('social_friend_request', v_uid, 20, 3600);
  -- Budget de codes INCONNUS : 30 par jour (UTC) et par compte, vérifié AVANT la
  -- recherche (pas d'oracle) et consommé seulement par un échec. Un attaquant qui
  -- multiplie les comptes passe de 480 à 30 essais par jour et par compte ; un
  -- utilisateur qui ajoute beaucoup d'amis avec de bons codes n'est pas gêné.
  if exists (select 1 from public.rate_limits r
             where r.scope = 'social_code_miss' and r.subject = v_uid::text
               and r.window_end > pg_catalog.now() and r.count >= 30) then
    raise exception 'amis : trop de codes inconnus, réessayez demain'
      using errcode = 'KF008', detail = 'retry_after_seconds=' || (
        select greatest(1, ceil(extract(epoch from r.window_end - pg_catalog.now())))::integer
        from public.rate_limits r where r.scope = 'social_code_miss' and r.subject = v_uid::text);
  end if;

  v_code := pg_catalog.upper(pg_catalog.regexp_replace(p_code, '[\s-]', '', 'g'));
  select * into v_target from public.social_profiles where invite_code = v_code;
  if not found then
    perform public.consume_rate_limit('social_code_miss', v_uid::text, 30, 86400);
    return pg_catalog.jsonb_build_object('status', 'unknown_code');
  end if;
  if v_target.user_id = v_uid then
    return pg_catalog.jsonb_build_object('status', 'self');
  end if;

  v_a := least(v_uid, v_target.user_id);
  v_b := greatest(v_uid, v_target.user_id);
  for i in 1..2 loop
    select * into v_f from public.friendships where user_a = v_a and user_b = v_b for update;
    if found then
      if v_f.status = 'accepted' then
        return public.social_profile_json(v_target) || pg_catalog.jsonb_build_object('status', 'already_friends');
      elsif v_f.requested_by = v_uid then
        return public.social_profile_json(v_target) || pg_catalog.jsonb_build_object('status', 'already_requested');
      end if;
      -- Demande croisée : acceptation.
      if (select count(*) from public.friendships
          where status = 'accepted' and v_uid in (user_a, user_b)) >= 300
         or (select count(*) from public.friendships
             where status = 'accepted' and v_target.user_id in (user_a, user_b)) >= 300 then
        raise exception 'amis : limite de 300 amis atteinte' using errcode = 'KF007';
      end if;
      update public.friendships set status = 'accepted', accepted_at = pg_catalog.now()
       where user_a = v_a and user_b = v_b;
      return public.social_profile_json(v_target) || pg_catalog.jsonb_build_object('status', 'accepted');
    end if;

    if (select count(*) from public.friendships
        where status = 'pending' and requested_by = v_uid) >= 50 then
      raise exception 'amis : trop de demandes en attente (50)' using errcode = 'KF007';
    end if;
    if (select count(*) from public.friendships
        where status = 'accepted' and v_uid in (user_a, user_b)) >= 300 then
      raise exception 'amis : limite de 300 amis atteinte' using errcode = 'KF007';
    end if;
    insert into public.friendships (user_a, user_b, status, requested_by)
    values (v_a, v_b, 'pending', v_uid)
    on conflict (user_a, user_b) do nothing;
    if found then
      return public.social_profile_json(v_target) || pg_catalog.jsonb_build_object('status', 'pending');
    end if;
    -- Insertion concurrente de la même paire : on relit sous verrou.
  end loop;
  raise exception 'amis : conflit, réessayez' using errcode = '40001';
end;
$$;

-- 3f. Réponse à une demande REÇUE de p_from.
create or replace function public.respond_friend_request(p_from uuid, p_accept boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
  v_f   public.friendships;
begin
  if p_from is null or p_accept is null or p_from = v_uid then
    raise exception 'amis : paramètres invalides' using errcode = '22023';
  end if;
  select * into v_f from public.friendships
   where user_a = least(v_uid, p_from) and user_b = greatest(v_uid, p_from)
     and status = 'pending' and requested_by = p_from
  for update;
  if not found then
    raise exception 'amis : demande introuvable' using errcode = 'KF009';
  end if;
  if not p_accept then
    delete from public.friendships where user_a = v_f.user_a and user_b = v_f.user_b;
    return pg_catalog.jsonb_build_object('status', 'declined', 'user_id', p_from);
  end if;
  if (select count(*) from public.friendships
      where status = 'accepted' and v_uid in (user_a, user_b)) >= 300
     or (select count(*) from public.friendships
         where status = 'accepted' and p_from in (user_a, user_b)) >= 300 then
    raise exception 'amis : limite de 300 amis atteinte' using errcode = 'KF007';
  end if;
  update public.friendships set status = 'accepted', accepted_at = pg_catalog.now()
   where user_a = v_f.user_a and user_b = v_f.user_b;
  return pg_catalog.jsonb_build_object('status', 'accepted', 'user_id', p_from);
end;
$$;

-- 3g. Retirer un ami, annuler une demande envoyée ou refuser une demande reçue.
-- Efface aussi les réactions croisées. Idempotent.
create or replace function public.remove_friend(p_other uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
  v_n   integer;
begin
  if p_other is null or p_other = v_uid then
    raise exception 'amis : paramètres invalides' using errcode = '22023';
  end if;
  delete from public.friendships
   where user_a = least(v_uid, p_other) and user_b = greatest(v_uid, p_other);
  get diagnostics v_n = row_count;
  delete from public.session_reactions r
   using public.shared_sessions s
   where s.id = r.session_ref
     and ((s.user_id = p_other and r.user_id = v_uid) or (s.user_id = v_uid and r.user_id = p_other));
  return pg_catalog.jsonb_build_object('removed', v_n > 0);
end;
$$;

-- 3h. Publier mes statistiques (visibilité 'stats' ou 'sessions').
create or replace function public.publish_shared_stats(p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := public.social_require_uid();
  v_row    public.social_profiles;
  v_reason text;
  v_at     timestamptz;
begin
  v_row := public.social_require_profile(v_uid);
  if v_row.visibility = 'none' then
    raise exception 'amis : partage désactivé (visibilité « rien »)' using errcode = 'KF006';
  end if;
  v_reason := public.social_check_stats(p_payload);
  if v_reason is not null then
    raise exception 'amis : statistiques invalides' using errcode = '22023', detail = v_reason;
  end if;
  insert into public.shared_stats (user_id, payload, updated_at)
  values (v_uid, p_payload, pg_catalog.now())
  on conflict (user_id) do update set payload = excluded.payload, updated_at = excluded.updated_at
  returning updated_at into v_at;
  return pg_catalog.jsonb_build_object('updated_at', v_at);
end;
$$;

-- 3i. Publier (ou republier) une séance (visibilité 'sessions'). Seules les 30 plus
-- récentes (startedAt) sont conservées ; « kept » = false si celle-ci est plus
-- ancienne que les 30 déjà publiées.
create or replace function public.publish_shared_session(p_session_id text, p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := public.social_require_uid();
  v_row    public.social_profiles;
  v_reason text;
  v_id     uuid;
begin
  if p_session_id is null or p_session_id !~ '^[A-Za-z0-9_.:-]{1,64}$' then
    raise exception 'amis : identifiant de séance invalide' using errcode = '22023';
  end if;
  v_row := public.social_require_profile(v_uid); -- verrou : publications sérialisées par compte
  if v_row.visibility <> 'sessions' then
    raise exception 'amis : partage des séances désactivé' using errcode = 'KF006';
  end if;
  v_reason := public.social_check_session(p_payload);
  if v_reason is not null then
    raise exception 'amis : séance invalide' using errcode = '22023', detail = v_reason;
  end if;
  insert into public.shared_sessions (user_id, session_id, started_at, payload)
  values (v_uid, p_session_id, public.social_json_ts(p_payload -> 'startedAt'), p_payload)
  on conflict (user_id, session_id) do update
    set payload = excluded.payload, started_at = excluded.started_at, updated_at = pg_catalog.now()
  returning id into v_id;

  delete from public.shared_sessions
   where id in (select s.id from public.shared_sessions s where s.user_id = v_uid
                order by s.started_at desc, s.id desc offset 30);
  if not exists (select 1 from public.shared_sessions where id = v_id) then
    return pg_catalog.jsonb_build_object('id', null, 'kept', false);
  end if;
  return pg_catalog.jsonb_build_object('id', v_id, 'kept', true);
end;
$$;

-- 3j. Retirer une séance publiée (et ses réactions). Idempotent.
create or replace function public.unpublish_shared_session(p_session_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
  v_n   integer;
begin
  if p_session_id is null or char_length(p_session_id) > 64 then
    raise exception 'amis : identifiant de séance invalide' using errcode = '22023';
  end if;
  delete from public.shared_sessions where user_id = v_uid and session_id = p_session_id;
  get diagnostics v_n = row_count;
  return pg_catalog.jsonb_build_object('removed', v_n > 0);
end;
$$;

-- 3k. Mon profil + amis + demandes reçues / envoyées.
create or replace function public.list_friends()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
  v_me  public.social_profiles;
begin
  select * into v_me from public.social_profiles where user_id = v_uid;
  if not found then
    return pg_catalog.jsonb_build_object('me', null, 'friends', '[]'::jsonb,
                                         'incoming', '[]'::jsonb, 'outgoing', '[]'::jsonb);
  end if;
  return pg_catalog.jsonb_build_object(
    'me', public.social_profile_json(v_me)
          || pg_catalog.jsonb_build_object('visibility', v_me.visibility, 'invite_code', v_me.invite_code),
    'friends', coalesce((
      select pg_catalog.jsonb_agg(public.social_profile_json(p)
               || pg_catalog.jsonb_build_object('visibility', p.visibility, 'since', f.accepted_at)
             order by p.handle, p.user_id)
      from public.friendships f
      join public.social_profiles p
        on p.user_id = case when f.user_a = v_uid then f.user_b else f.user_a end
      where v_uid in (f.user_a, f.user_b) and f.status = 'accepted'), '[]'::jsonb),
    -- Demandes reçues : les 100 plus récentes (réponse bornée même si de nombreux
    -- comptes connaissant le code inondent ; refuser libère la place).
    'incoming', coalesce((
      select pg_catalog.jsonb_agg(public.social_profile_json(x.p)
               || pg_catalog.jsonb_build_object('requested_at', x.created_at)
             order by x.created_at desc, x.user_id)
      from (select p, f.created_at, p.user_id
            from public.friendships f
            join public.social_profiles p on p.user_id = f.requested_by
            where v_uid in (f.user_a, f.user_b) and f.status = 'pending' and f.requested_by <> v_uid
            order by f.created_at desc, p.user_id
            limit 100) x), '[]'::jsonb),
    'outgoing', coalesce((
      select pg_catalog.jsonb_agg(public.social_profile_json(p)
               || pg_catalog.jsonb_build_object('requested_at', f.created_at)
             order by f.created_at desc)
      from public.friendships f
      join public.social_profiles p
        on p.user_id = case when f.user_a = v_uid then f.user_b else f.user_a end
      where v_uid in (f.user_a, f.user_b) and f.status = 'pending' and f.requested_by = v_uid), '[]'::jsonb));
end;
$$;

-- 3l. Profil d'un AMI (42501 sinon, sans distinguer « inexistant » de « non ami »).
-- stats si visibilité ≥ 'stats' ; 10 dernières séances si visibilité = 'sessions'.
create or replace function public.friend_profile(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
  v_p   public.social_profiles;
  v_since timestamptz;
begin
  select f.accepted_at into v_since from public.friendships f
   where f.user_a = least(v_uid, p_user) and f.user_b = greatest(v_uid, p_user) and f.status = 'accepted';
  if p_user is null or v_since is null then
    raise exception 'amis : profil inaccessible' using errcode = '42501';
  end if;
  select * into v_p from public.social_profiles where user_id = p_user;
  return public.social_profile_json(v_p) || pg_catalog.jsonb_build_object(
    'visibility', v_p.visibility,
    'since', v_since,
    'stats', case when v_p.visibility in ('stats', 'sessions')
                  then (select pg_catalog.jsonb_build_object('updated_at', s.updated_at) || s.payload
                        from public.shared_stats s where s.user_id = p_user) end,
    'sessions', case when v_p.visibility = 'sessions'
                     then coalesce((select pg_catalog.jsonb_agg(public.social_session_json(x.ss, v_uid)
                                             order by x.started_at desc, x.id desc)
                                    from (select s as ss, s.started_at, s.id
                                          from public.shared_sessions s where s.user_id = p_user
                                          order by s.started_at desc, s.id desc limit 10) x), '[]'::jsonb)
                     else '[]'::jsonb end);
end;
$$;

-- 3m. Fil des séances des amis (visibilité 'sessions'), du plus récent au plus ancien.
-- Pagination par curseur (p_before, p_before_id) = « next » de la page précédente.
create or replace function public.friends_feed(
  p_before    timestamptz default null,
  p_before_id uuid        default null,
  p_limit     integer     default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := public.social_require_uid();
  v_items   jsonb;
  v_n       integer;
  v_last_at timestamptz;
  v_last_id uuid;
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'amis : limit entre 1 et 50' using errcode = '22023';
  end if;
  select coalesce(pg_catalog.jsonb_agg(public.social_profile_json(p) || public.social_session_json(x.ss, v_uid)
                                       order by x.started_at desc, x.id desc), '[]'::jsonb),
         count(*)::integer,
         (pg_catalog.array_agg(x.started_at order by x.started_at, x.id))[1],
         (pg_catalog.array_agg(x.id order by x.started_at, x.id))[1]
    into v_items, v_n, v_last_at, v_last_id
  from (
    select s as ss, s.id, s.started_at, s.user_id
    from public.friendships f
    join public.social_profiles fp
      on fp.user_id = case when f.user_a = v_uid then f.user_b else f.user_a end
     and fp.visibility = 'sessions'
    join public.shared_sessions s on s.user_id = fp.user_id
    where v_uid in (f.user_a, f.user_b) and f.status = 'accepted'
      and (p_before is null
           or s.started_at < p_before
           or (p_before_id is not null and s.started_at = p_before and s.id < p_before_id))
    order by s.started_at desc, s.id desc
    limit p_limit
  ) x
  join public.social_profiles p on p.user_id = x.user_id;

  return pg_catalog.jsonb_build_object('items', v_items,
    'next', case when v_n = p_limit
                 then pg_catalog.jsonb_build_object('before', v_last_at, 'before_id', v_last_id) end);
end;
$$;

-- 3n. Réaction 💪 sur une séance VISIBLE d'un ami (42501 sinon, sans distinguer).
create or replace function public.react(p_session uuid, p_on boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := public.social_require_uid();
  v_owner uuid;
begin
  if p_on is null then
    raise exception 'amis : paramètres invalides' using errcode = '22023';
  end if;
  select s.user_id into v_owner
  from public.shared_sessions s
  join public.social_profiles p on p.user_id = s.user_id and p.visibility = 'sessions'
  where s.id = p_session;
  -- Verrou partagé sur l'amitié : un remove_friend concurrent attend (ou voit la
  -- réaction et l'efface).
  if v_owner is null or v_owner = v_uid or not exists (
       select 1 from public.friendships f
       where f.user_a = least(v_uid, v_owner) and f.user_b = greatest(v_uid, v_owner)
         and f.status = 'accepted'
       for share) then
    raise exception 'amis : séance inaccessible' using errcode = '42501';
  end if;
  if p_on then
    insert into public.session_reactions (session_ref, user_id) values (p_session, v_uid)
    on conflict (session_ref, user_id) do nothing;
  else
    delete from public.session_reactions where session_ref = p_session and user_id = v_uid;
  end if;
  return pg_catalog.jsonb_build_object(
    'reactions', (select count(*) from public.session_reactions where session_ref = p_session),
    'reacted_by_me', p_on);
end;
$$;


-- ─── 4. Droits (liste blanche explicite) ────────────────────────────────────
revoke all on table public.social_profiles, public.friendships, public.shared_stats,
                    public.shared_sessions, public.session_reactions
  from public, anon, authenticated;
grant all on table public.social_profiles, public.friendships, public.shared_stats,
                   public.shared_sessions, public.session_reactions
  to service_role;
grant select on table public.social_profiles, public.shared_stats, public.shared_sessions to authenticated;

do $$
declare
  r record;
  v_client constant text[] := array[
    'ensure_social_profile', 'set_social_visibility', 'regenerate_invite_code', 'delete_social_profile',
    'send_friend_request', 'respond_friend_request', 'remove_friend', 'publish_shared_stats',
    'publish_shared_session', 'unpublish_shared_session', 'list_friends', 'friend_profile',
    'friends_feed', 'react'];
begin
  for r in
    select p.oid::regprocedure as fn, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'social\_%' or p.proname = any (v_client))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.fn);
    execute format('grant execute on function %s to service_role', r.fn);
    if r.proname = any (v_client) then
      execute format('grant execute on function %s to authenticated', r.fn);
    end if;
  end loop;
  -- Une seule signature par RPC (pas de surcharge qui échapperait à la revue).
  if (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
        and p.proname = any (v_client)) <> pg_catalog.array_length(v_client, 1) then
    raise exception 'Migration 012 : RPC manquante ou surchargée';
  end if;
end
$$;
