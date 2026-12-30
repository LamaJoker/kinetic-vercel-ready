-- 97 — Amis (012) vus par un ATTAQUANT : compte gratuit, clé anon et son propre JWT.
-- Lecture d'un non-ami, oracle d'existence, auto-ajout / acceptation à la place d'un
-- autre, écriture directe, réaction sur une séance invisible, fuite par le résumé,
-- accès gardé après retrait ou passage à « rien », force brute des codes d'invitation
-- multi-comptes (budget de codes inconnus), avatar invisible, inondation de demandes.
\set E '''e7e7e7e7-0000-0000-0000-0000000000e1'''
\set V '''e7e7e7e7-0000-0000-0000-0000000000a2'''
\set W '''e7e7e7e7-0000-0000-0000-0000000000b3'''
\set G '''e7e7e7e7-0000-0000-0000-0000000000c4'''
begin;

insert into auth.users (id, email) values
  (:E, 'e97@test.local'), (:V, 'v97@test.local'), (:W, 'w97@test.local'), (:G, 'g97@test.local')
  on conflict (id) do nothing;

create temp table fx97 (k text primary key, v jsonb);
insert into fx97 values
  ('stats', '{"streak":4,"sessionsThisMonth":3,"tonnageThisMonth":5000,"month":"2026-12",
             "recentRecords":[],"updatedAt":"2026-12-01T08:00:00Z"}'),
  ('session', jsonb_build_object('name', 'Jambes', 'startedAt',
             to_char(now() - interval '2 hours', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'durationMin', 50,
             'topExercises', '[{"name":"Squat","sets":5,"best":{"weightKg":120,"reps":5}}]'::jsonb));
create temp table msg97 (k text primary key, v text);
grant select on fx97 to authenticated;
grant all on msg97 to authenticated;

-- Victime V (partage tout) et son amie W ; attaquant E et un second compte G.
select t.login(:V);
set role authenticated;
select (public.ensure_social_profile('Victime') ->> 'invite_code') as code_v \gset
select public.set_social_visibility('sessions');
select public.publish_shared_stats((select v from fx97 where k = 'stats'));
select (public.publish_shared_session('v-s1', (select v from fx97 where k = 'session')) ->> 'id') as sess_v \gset
select public.set_social_photo('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==', now());
reset role;
select t.login(:W);
set role authenticated;
select (public.ensure_social_profile('Amie') ->> 'invite_code') as code_w \gset
select public.send_friend_request(:'code_v');
reset role;
select t.login(:V);
set role authenticated;
select public.respond_friend_request(:W, true);
reset role;
select t.login(:G);
set role authenticated;
select (public.ensure_social_profile('Complice') ->> 'invite_code') as code_g \gset
reset role;

-- ── Non-ami : rien à lire, aucun oracle ───────────────────────────────────
select t.login(:E);
set role authenticated;
select (public.ensure_social_profile('Attaquant') ->> 'invite_code') as code_e \gset
select t.eq((select count(*) from public.social_profiles where user_id <> :E)::int, 0,
  'attaquant : aucune ligne de social_profiles d''autrui (RLS)');
select t.eq((select count(*) from public.shared_stats)::int + (select count(*) from public.shared_sessions)::int, 0,
  'attaquant : shared_stats / shared_sessions d''autrui invisibles (RLS)');
select t.throws(format('select public.friend_profile(%L)', :V), '42501', 'attaquant : profil d''un non-ami refusé');
select t.eq(public.friend_photos(array[:V, 'e7e7e7e7-0000-0000-0000-0000000000ff']::uuid[]), '{}'::jsonb,
  'attaquant : photo d''un non-ami illisible, même réponse que pour un compte inventé');
select t.throws(format('select public.react(%L, true)', :'sess_v'), '42501', 'attaquant : réaction sur la séance d''un non-ami refusée');
select t.eq(public.friends_feed() -> 'items', '[]'::jsonb, 'attaquant : fil vide');
-- Oracle d'existence : même code ET même message pour un compte réel non ami et un uuid inventé.
do $$
begin
  begin perform public.friend_profile('e7e7e7e7-0000-0000-0000-0000000000a2');
  exception when others then insert into msg97 values ('real', sqlstate || ':' || sqlerrm); end;
  begin perform public.friend_profile('e7e7e7e7-0000-0000-0000-0000000000ff');
  exception when others then insert into msg97 values ('ghost', sqlstate || ':' || sqlerrm); end;
  begin perform public.respond_friend_request('e7e7e7e7-0000-0000-0000-0000000000a2', true);
  exception when others then insert into msg97 values ('resp_real', sqlstate || ':' || sqlerrm); end;
  begin perform public.respond_friend_request('e7e7e7e7-0000-0000-0000-0000000000ff', true);
  exception when others then insert into msg97 values ('resp_ghost', sqlstate || ':' || sqlerrm); end;
end
$$;
select t.eq((select v from msg97 where k = 'real'), (select v from msg97 where k = 'ghost'),
  'oracle d''existence : friend_profile répond pareil (compte réel / inventé)');
select t.eq((select v from msg97 where k = 'resp_real'), (select v from msg97 where k = 'resp_ghost'),
  'oracle d''existence : respond_friend_request répond pareil');
select t.eq(public.remove_friend(:V) ->> 'removed', 'false', 'remove_friend sur un non-ami : sans effet, sans oracle');

-- ── Écriture directe : interdite ──────────────────────────────────────────
select t.throws(format($q$insert into public.friendships (user_a, user_b, status, requested_by, accepted_at)
                          values (least(%1$L::uuid, %2$L::uuid), greatest(%1$L::uuid, %2$L::uuid), 'accepted', %1$L, now())$q$, :E, :V),
  '42501', 'amitié forgée par INSERT direct refusée');
select t.throws(format('insert into public.session_reactions (session_ref, user_id) values (%L, %L)', :'sess_v', :E),
  '42501', 'réaction forgée par INSERT direct refusée');
select t.throws($$update public.social_profiles set visibility = 'sessions'$$, '42501', 'UPDATE direct du profil social refusé');
select t.throws($$insert into public.shared_sessions (user_id, session_id, started_at, payload)
                  values ('e7e7e7e7-0000-0000-0000-0000000000e1', 'x', now(), '{}')$$, '42501', 'INSERT direct de séance refusé');

-- ── Auto-ajout, acceptation à la place d'un autre, amitié forcée ──────────
select t.eq(public.send_friend_request(:'code_e') ->> 'status', 'self', 'son propre code : « self », rien créé');
select t.eq(public.send_friend_request(:'code_v') ->> 'status', 'pending', 'demande à la victime : en attente');
select t.ok(not (public.send_friend_request(:'code_v') ?| array['invite_code', 'visibility', 'stats', 'sessions']),
  'réponse à une demande : ni code, ni visibilité, ni données de la cible');
select t.throws(format('select public.respond_friend_request(%L, true)', :V), 'KF009',
  'accepter sa propre demande à la place de la victime : refusé');
select t.throws(format('select public.friend_profile(%L)', :V), '42501', 'demande en attente : profil toujours refusé');
select t.throws(format('select public.react(%L, true)', :'sess_v'), '42501', 'demande en attente : réaction refusée');
select t.eq(public.friends_feed() -> 'items', '[]'::jsonb, 'demande en attente : fil vide');
reset role;
select t.eq((select status from public.friendships where :E in (user_a, user_b) and :V in (user_a, user_b)), 'pending'::text,
  'amitié non forcée : toujours en attente');

-- Une tierce personne (W) ne peut pas accepter la demande E → V à sa place.
select t.login(:W);
set role authenticated;
select t.throws(format('select public.respond_friend_request(%L, true)', :E), 'KF009', 'tiers : accepter la demande d''un autre refusé');
reset role;

-- ── Fuite par le résumé : champs sensibles refusés à tous les niveaux ─────
select t.login(:G);
set role authenticated;
select public.set_social_visibility('sessions');
select t.throws($$select public.publish_shared_session('g1', (select v from fx97 where k = 'session')
  || '{"topExercises":[{"name":"Squat","sets":5,"best":{"weightKg":120,"reps":5,"notes":"genou"}}]}'::jsonb)$$,
  '22023', 'séance : « notes » dans la meilleure série refusée');
select t.throws($$select public.publish_shared_session('g1', (select v from fx97 where k = 'session')
  || '{"topExercises":[{"name":"Squat","sets":5,"rpe":9}]}'::jsonb)$$, '22023', 'séance : RPE dans un exercice refusé');
select t.throws($$select public.publish_shared_stats((select v from fx97 where k = 'stats')
  || '{"recentRecords":[{"exercise":"Pesée","date":"2026-11-30","bodyWeightKg":82}]}'::jsonb)$$, '22023',
  'stats : poids corporel dans un record refusé');
select t.throws($$select public.publish_shared_session('g1', (select v from fx97 where k = 'session')
  || jsonb_build_object('name', repeat('<script>', 600)))$$, '22023', 'séance : nom énorme refusé');
select t.throws($$select public.publish_shared_session('g1', (select v from fx97 where k = 'session')
  || '{"photos":["data:image/png;base64,AAAA"]}'::jsonb)$$, '22023', 'séance : photo refusée');
-- Le HTML reste du TEXTE : stocké tel quel, jamais interprété par le serveur (le
-- client l'affiche en x-text, tests/unit/page-friends.test.ts).
select t.eq(public.publish_shared_session('g2', (select v from fx97 where k = 'session')
  || jsonb_build_object('name', '<img src=x onerror=alert(1)>')) ->> 'kept', 'true',
  'nom contenant du HTML : accepté comme texte');
reset role;

-- ── Avatar invisible / directionnel refusé ────────────────────────────────
select t.login(:G);
set role authenticated;
select t.throws(E'select public.ensure_social_profile(''Complice'', E''\\u200F💪'')', '22023', 'avatar avec RLM (U+200F) refusé');
select t.throws(E'select public.ensure_social_profile(''Complice'', E''💪\\u200B'')', '22023', 'avatar avec espace sans chasse refusé');
select t.throws(E'select public.ensure_social_profile(''Complice'', E''\\u2060'')', '22023', 'avatar invisible (U+2060) refusé');
select t.eq(public.ensure_social_profile('Complice', '🏋️‍♀️') ->> 'avatar_emoji', '🏋️‍♀️', 'emoji composé (ZWJ, VS16) toujours accepté');
reset role;

-- ── Accès gardé après retrait / passage à « rien » ? Non. ─────────────────
select t.login(:V);
set role authenticated;
select public.respond_friend_request(:E, true);
reset role;
select t.login(:E);
set role authenticated;
select t.eq(public.friend_profile(:V) -> 'stats' ->> 'streak', '4', 'devenu ami : stats lisibles');
select public.react(:'sess_v', true);
reset role;
select t.login(:V);
set role authenticated;
select public.remove_friend(:E);
reset role;
select t.eq((select count(*) from public.session_reactions where user_id = :E)::int, 0, 'retrait : réactions de l''ex-ami effacées');
select t.login(:E);
set role authenticated;
select t.throws(format('select public.friend_profile(%L)', :V), '42501', 'ex-ami : profil refusé');
select t.throws(format('select public.react(%L, true)', :'sess_v'), '42501', 'ex-ami : réaction refusée');
select t.eq(public.friends_feed() -> 'items', '[]'::jsonb, 'ex-ami : fil vide');
reset role;
select t.login(:V);
set role authenticated;
select public.set_social_visibility('none');
reset role;
select t.eq((select count(*) from public.shared_stats where user_id = :V)::int
          + (select count(*) from public.shared_sessions where user_id = :V)::int, 0,
  'passage à « rien » : stats et séances effacées en base');
select t.login(:W);
set role authenticated;
select t.ok(public.friend_profile(:V) -> 'stats' = 'null'::jsonb and public.friend_profile(:V) -> 'sessions' = '[]'::jsonb,
  'passage à « rien » : l''ami ne voit plus rien');
select t.throws(format('select public.react(%L, true)', :'sess_v'), '42501', 'passage à « rien » : ancienne séance inaccessible');
reset role;

-- ── Force brute multi-comptes : 30 codes inconnus par jour et par compte ──
select t.login(:G);
set role authenticated;
select t.eq((select count(*) from generate_series(1, 20) g
             where public.send_friend_request('QQQQQQ' || substr('23456789ABCDEFGHJKMN', g, 1) || 'Q') ->> 'status' = 'unknown_code')::int,
  20, 'force brute : 20 codes inconnus dans l''heure');
reset role;
-- Une heure plus tard (fenêtre horaire écoulée), le budget JOURNALIER reste entamé.
update public.rate_limits set window_start = window_start - interval '2 hours', window_end = window_end - interval '2 hours'
 where scope = 'social_friend_request' and subject = :G;
select t.login(:G);
set role authenticated;
select t.eq((select count(*) from generate_series(1, 10) g
             where public.send_friend_request('RRRRRR' || substr('23456789AB', g, 1) || 'R') ->> 'status' = 'unknown_code')::int,
  10, 'force brute : 10 de plus (30 au total dans la journée)');
select t.throws($$select public.send_friend_request('SSSSSSSS')$$, 'KF008', 'force brute : 31e code inconnu du jour refusé (KF008)');
select t.throws(format('select public.send_friend_request(%L)', :'code_w'), 'KF008',
  'budget épuisé : un code valide est refusé pareil (pas d''oracle)');
reset role;
select t.ok(not exists (select 1 from public.friendships where requested_by = :G),
  'budget épuisé : aucune demande créée');
-- Les bons codes ne consomment pas ce budget.
select t.login(:W);
set role authenticated;
select public.send_friend_request(:'code_g');
reset role;
select t.ok(not exists (select 1 from public.rate_limits where scope = 'social_code_miss' and subject = :W::text),
  'un code valide ne consomme pas le budget de codes inconnus');

-- ── Inondation de demandes : la liste reçue reste bornée (100) ────────────
insert into auth.users (id, email)
select ('e7e7e7e7-0000-0000-0000-' || lpad(to_hex(4096 + g), 12, '0'))::uuid, 'flood' || g || '@test.local'
from generate_series(1, 105) g;
insert into public.social_profiles (user_id, handle, invite_code)
select ('e7e7e7e7-0000-0000-0000-' || lpad(to_hex(4096 + g), 12, '0'))::uuid, 'Spam ' || g, public.social_new_invite_code()
from generate_series(1, 105) g;
insert into public.friendships (user_a, user_b, status, requested_by, created_at)
select least(u, :W::uuid), greatest(u, :W::uuid), 'pending', u, now() - make_interval(secs => g)
from (select g, ('e7e7e7e7-0000-0000-0000-' || lpad(to_hex(4096 + g), 12, '0'))::uuid as u
      from generate_series(1, 105) g) x;
select t.login(:W);
set role authenticated;
select t.eq(jsonb_array_length(public.list_friends() -> 'incoming'), 100, 'inondation : 100 demandes reçues renvoyées au plus');
select t.eq(public.list_friends() -> 'incoming' -> 0 ->> 'handle', 'Spam 1', 'inondation : les plus récentes d''abord');
reset role;

rollback;
