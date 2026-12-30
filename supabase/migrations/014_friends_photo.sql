-- ============================================================================
-- Migration 014 : photo de profil montrée aux amis (facultative)
-- ============================================================================
-- Référence : docs/architecture/friends.md § 5 bis (photo). À appliquer APRÈS 013.
--
--  1. table        social_photos : au plus une petite image JPEG par compte, envoyée
--                  seulement si la personne a activé « Montrer à mes amis »
--  2. lecture      social_profile_json ajoute photo_at, la date de la photo (null sans
--                  photo) : pour soi et pour un ami ACCEPTÉ, jamais pour une demande
--                  en attente
--  3. RPC client   set_social_photo(p_photo, p_at) : montre, change ou retire SA photo ;
--                  friend_photos(p_users) : photos de soi et de ses amis acceptés
--                  (20 comptes au plus par appel)
--  4. droits       les deux RPC exécutables par authenticated seulement
--
-- CONFIDENTIALITÉ : rien n'est montré par défaut. Retirer la photo efface l'image du
-- serveur (seule la date du retrait reste, pour qu'un appareil en retard ne la remette
-- pas ; « Supprimer toutes mes données » efface aussi cette date). Tout part avec le
-- profil social (ON DELETE CASCADE), donc avec le compte.
-- COMPATIBLE : photo_at est une clé en plus, les anciennes applis l'ignorent. Une appli
-- récente sur un serveur sans cette migration n'affiche simplement pas l'option.
-- NON DESTRUCTIVE : aucun objet supprimé, aucune donnée existante modifiée.
-- IDEMPOTENTE : CREATE … IF NOT EXISTS / CREATE OR REPLACE ; rejouée par
-- scripts/test-sql.sh. NB : rejouer 011 APRÈS 014 retire les droits accordés ici, et
-- rejouer 012 retire photo_at : rejouer alors 012, 013 puis 014.
-- ============================================================================


-- ─── 0. Pré-requis ──────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.react_with(uuid, text)') is null
     or to_regclass('public.social_profiles') is null then
    raise exception 'Migration 014 : appliquer d''abord la migration 013';
  end if;
end
$$;


-- ─── 1. Table ───────────────────────────────────────────────────────────────
-- photo null : photo retirée. updated_at : date donnée par l'appareil qui a changé la
-- photo, jamais dans le futur (téléphone déréglé) ; un changement plus ancien n'écrase
-- jamais un plus récent.
create table if not exists public.social_photos (
  user_id    uuid        primary key references public.social_profiles (user_id) on delete cascade,
  photo      text,
  updated_at timestamptz not null,
  constraint social_photos_photo check (
    photo is null
    or (char_length(photo) <= 60000
        and photo ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$'))
);

-- Aucune policy : ni lecture ni écriture directe, seulement les RPC ci-dessous.
alter table public.social_photos enable row level security;
alter table public.social_photos force  row level security;
revoke all on table public.social_photos from public, anon, authenticated;
grant all on table public.social_photos to service_role;


-- ─── 2. Vue publique d'un profil social : date de sa photo ──────────────────
create or replace function public.social_profile_json(p public.social_profiles)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('user_id', p.user_id, 'handle', p.handle,
    'avatar_emoji', p.avatar_emoji, 'avatar_color', p.avatar_color,
    'photo_at', (select h.updated_at from public.social_photos h
                 where h.user_id = p.user_id and h.photo is not null
                   and (p.user_id = auth.uid() or public.social_are_friends(p.user_id, auth.uid()))))
$$;


-- ─── 3. RPC exposées aux clients connectés ─────────────────────────────────

-- 3a. Montrer (p_photo), changer ou retirer (null) MA photo. p_at : date du changement
-- sur l'appareil. Plus ancien que ce que le serveur connaît : sans effet. Dans le futur :
-- ramené à maintenant, pour ne jamais bloquer un retrait. Les deux null : tout effacer,
-- quelle que soit la date. 30 par heure.
create or replace function public.set_social_photo(p_photo text, p_at timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
begin
  if p_photo is not null
     and (p_at is null or char_length(p_photo) > 60000
          or p_photo !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$') then
    raise exception 'amis : photo invalide (JPEG de 45 Ko au plus)' using errcode = '22023';
  end if;
  perform public.social_require_profile(v_uid); -- verrou : appels sérialisés par compte
  perform public.social_check_rate('social_photo', v_uid, 30, 3600);
  if p_at is null then
    delete from public.social_photos where user_id = v_uid;
  else
    insert into public.social_photos (user_id, photo, updated_at)
    values (v_uid, p_photo, least(p_at, pg_catalog.now()))
    on conflict (user_id) do update
      set photo = excluded.photo, updated_at = excluded.updated_at
      where excluded.updated_at > public.social_photos.updated_at;
  end if;
  return pg_catalog.jsonb_build_object('photo_at', (
    select h.updated_at from public.social_photos h where h.user_id = v_uid and h.photo is not null));
end;
$$;

-- 3b. Photos demandées : { "<compte>": "data:image/jpeg;base64,…" }. Un compte qui n'est
-- pas un ami accepté, ou sans photo, est simplement absent (pas d'oracle d'existence).
create or replace function public.friend_photos(p_users uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.social_require_uid();
begin
  if p_users is null or pg_catalog.cardinality(p_users) not between 1 and 20 then
    raise exception 'amis : 1 à 20 comptes par appel' using errcode = '22023';
  end if;
  return coalesce((
    select pg_catalog.jsonb_object_agg(h.user_id, h.photo)
    from public.social_photos h
    where h.user_id = any (p_users) and h.photo is not null
      and (h.user_id = v_uid or public.social_are_friends(h.user_id, v_uid))), '{}'::jsonb);
end;
$$;


-- ─── 4. Droits ──────────────────────────────────────────────────────────────
revoke all on function public.social_profile_json(public.social_profiles)
  from public, anon, authenticated;
grant execute on function public.social_profile_json(public.social_profiles) to service_role;
revoke all on function public.set_social_photo(text, timestamptz) from public, anon, authenticated;
grant execute on function public.set_social_photo(text, timestamptz) to service_role, authenticated;
revoke all on function public.friend_photos(uuid[]) from public, anon, authenticated;
grant execute on function public.friend_photos(uuid[]) to service_role, authenticated;
