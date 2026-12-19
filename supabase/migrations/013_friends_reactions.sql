-- ============================================================================
-- Migration 013 : réactions rapides sur les séances des amis (💪 🔥 👏)
-- ============================================================================
-- Référence : docs/architecture/friends.md § 5 (réactions). À appliquer APRÈS 012.
--
--  1. contrainte   session_reactions.emoji : 💪, 🔥 ou 👏 (au lieu de 💪 seul)
--  2. lecture      social_session_json ajoute reaction_counts {emoji: n} et my_reaction
--                  (clés en plus : les anciennes applis les ignorent)
--  3. RPC client   react_with(p_session, p_emoji) : pose, change ou retire SA réaction
--                  (une par personne et par séance, comme avant)
--  4. droits       react_with exécutable par authenticated seulement
--
-- COMPATIBLE : react(p_session, p_on) reste inchangée (anciennes applis : 💪). Aucune
-- donnée existante n'est modifiée : toutes les réactions actuelles sont des 💪, valides
-- pour la nouvelle contrainte.
-- NON DESTRUCTIVE : aucune table ni colonne supprimée, aucune ligne effacée.
-- IDEMPOTENTE : DROP CONSTRAINT IF EXISTS puis ADD, CREATE OR REPLACE ; rejouée par
-- scripts/test-sql.sh. NB : rejouer 011 APRÈS 013 retire les droits accordés ici :
-- rejouer alors 012 puis 013.
-- ============================================================================


-- ─── 0. Pré-requis ──────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.react(uuid, boolean)') is null
     or to_regclass('public.session_reactions') is null then
    raise exception 'Migration 013 : appliquer d''abord la migration 012';
  end if;
end
$$;


-- ─── 1. Contrainte : trois réactions possibles ──────────────────────────────
alter table public.session_reactions drop constraint if exists session_reactions_emoji;
alter table public.session_reactions
  add constraint session_reactions_emoji check (emoji in ('💪', '🔥', '👏'));


-- ─── 2. Résumé d'une séance : décompte par réaction et la mienne ────────────
-- Décompte { "💪": 2, "🔥": 1 } d'une séance ({} sans réaction).
create or replace function public.social_reaction_counts(p_session uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_object_agg(x.emoji, x.n), '{}'::jsonb)
  from (select r.emoji, count(*) as n
        from public.session_reactions r
        where r.session_ref = p_session
        group by r.emoji) x
$$;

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
                             where r.session_ref = s.id and r.user_id = p_viewer),
    'reaction_counts', public.social_reaction_counts(s.id),
    'my_reaction', (select r.emoji from public.session_reactions r
                    where r.session_ref = s.id and r.user_id = p_viewer))
$$;

-- ─── 3. Réagir : poser, changer ou retirer (p_emoji null) sa réaction ───────
-- Mêmes règles d'accès que react() : séance VISIBLE d'un ami accepté (42501 sinon, sans
-- distinguer), jamais sa propre séance.
create or replace function public.react_with(p_session uuid, p_emoji text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := public.social_require_uid();
  v_owner uuid;
  v_mine  text;
begin
  if p_session is null or (p_emoji is not null and p_emoji not in ('💪', '🔥', '👏')) then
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
  if p_emoji is null then
    delete from public.session_reactions where session_ref = p_session and user_id = v_uid;
  else
    insert into public.session_reactions (session_ref, user_id, emoji)
    values (p_session, v_uid, p_emoji)
    on conflict (session_ref, user_id) do update
      set emoji = excluded.emoji, created_at = pg_catalog.now();
  end if;
  select r.emoji into v_mine
  from public.session_reactions r where r.session_ref = p_session and r.user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'reactions', (select count(*) from public.session_reactions where session_ref = p_session),
    'reacted_by_me', v_mine is not null,
    'my_reaction', v_mine,
    'reaction_counts', public.social_reaction_counts(p_session));
end;
$$;


-- ─── 4. Droits ──────────────────────────────────────────────────────────────
revoke all on function public.social_reaction_counts(uuid) from public, anon, authenticated;
grant execute on function public.social_reaction_counts(uuid) to service_role;
revoke all on function public.social_session_json(public.shared_sessions, uuid)
  from public, anon, authenticated;
grant execute on function public.social_session_json(public.shared_sessions, uuid) to service_role;
revoke all on function public.react_with(uuid, text) from public, anon, authenticated;
grant execute on function public.react_with(uuid, text) to service_role, authenticated;
