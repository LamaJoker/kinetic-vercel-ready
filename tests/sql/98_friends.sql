-- 98 — Amis (012) : invitation par code, demandes, visibilité, confidentialité (un
-- non-ami ne lit rien, ni par RPC ni en accès direct), payloads bornés, réactions,
-- purge à 30, rate limit, suppression de compte.
\set A '''aaaaaaaa-0000-0000-0000-00000000000a'''
\set B '''bbbbbbbb-0000-0000-0000-00000000000b'''
\set C '''f0f0f0f0-0000-0000-0000-00000000000c'''
\set D '''f0f0f0f0-0000-0000-0000-00000000000d'''
begin;

insert into auth.users (id, email) values (:C, 'c98@test.local'), (:D, 'd98@test.local')
  on conflict (id) do nothing;

-- Résumés valides réutilisés.
create temp table fx (k text primary key, v jsonb);
insert into fx values
  ('stats', '{"streak":12,"sessionsThisMonth":7,"tonnageThisMonth":15234.5,"month":"2026-12",
             "recentRecords":[{"exercise":"Développé couché","date":"2026-11-30","weightKg":100,"reps":3,"e1rmKg":110}],
             "updatedAt":"2026-12-01T08:00:00Z"}'),
  ('session', jsonb_build_object('name', 'Push A', 'templateName', 'Push', 'startedAt',
             to_char(now() - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'durationMin', 62,
             'setCount', 18, 'tonnageKg', 8450,
             'topExercises', '[{"name":"Développé couché","sets":4,"best":{"weightKg":100,"reps":5}},
                               {"name":"Gainage","sets":3,"best":{"durationSec":90}}]'::jsonb));
grant select on fx to authenticated, anon;

-- ── Anonyme : rien ─────────────────────────────────────────────────────────
select t.login(null);
set role anon;
select t.throws($$select public.ensure_social_profile('Anon')$$, '42501', 'anon : ensure_social_profile refusé');
select t.throws($$select public.list_friends()$$, '42501', 'anon : list_friends refusé');
select t.throws($$select public.friends_feed()$$, '42501', 'anon : friends_feed refusé');
select t.throws($$select public.friend_profile('aaaaaaaa-0000-0000-0000-00000000000a')$$, '42501', 'anon : friend_profile refusé');
select t.throws($$select public.send_friend_request('ABCDEFGH')$$, '42501', 'anon : send_friend_request refusé');
select t.throws($$select * from public.social_profiles$$, '42501', 'anon : social_profiles illisible');
select t.throws($$select * from public.friendships$$, '42501', 'anon : friendships illisible');
select t.throws($$select * from public.shared_stats$$, '42501', 'anon : shared_stats illisible');
select t.throws($$select * from public.shared_sessions$$, '42501', 'anon : shared_sessions illisible');
select t.throws($$select * from public.session_reactions$$, '42501', 'anon : session_reactions illisible');
reset role;

-- authenticated sans sub : refus explicite.
set role authenticated;
select t.throws($$select public.list_friends()$$, '42501', 'JWT sans sub : list_friends refusé');
reset role;

-- ── Profil social ─────────────────────────────────────────────────────────
select t.login(:A);
set role authenticated;
select t.eq(public.list_friends() -> 'me', 'null'::jsonb, 'sans profil social : me = null');
select t.throws($$select public.set_social_visibility('stats')$$, 'KF005', 'visibilité sans profil : KF005');
select t.throws($$select public.ensure_social_profile('A')$$, '22023', 'pseudo d''un caractère refusé');
select t.throws($$select public.ensure_social_profile(repeat('x', 25))$$, '22023', 'pseudo de 25 caractères refusé');
select t.throws($$select public.ensure_social_profile('<script>')$$, '22023', 'pseudo avec < > refusé');
select t.throws($$select public.ensure_social_profile(E'Al‮ice')$$, '22023', 'pseudo avec contrôle bidi refusé');
select t.throws($$select public.ensure_social_profile(E'Al\tice\n')$$, '22023', 'pseudo avec caractère de contrôle refusé');
select t.throws($$select public.ensure_social_profile('Alice', 'https://evil.example/x.png')$$, '22023',
  'avatar URL refusé (emoji seulement)');
select t.throws($$select public.ensure_social_profile('Alice', null, 'red')$$, '22023', 'couleur non #rrggbb refusée');
select t.eq(public.ensure_social_profile('  Alice   la  Forte ', '🏋️‍♀️', '#FF0066') ->> 'handle', 'Alice la Forte',
  'pseudo normalisé (espaces) ; avatar emoji ZWJ accepté');
select t.eq((public.list_friends() -> 'me') ->> 'visibility', 'none', 'visibilité par défaut : none (rien partagé)');
select t.ok((public.list_friends() -> 'me' ->> 'invite_code') ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$',
  'code d''invitation : 8 caractères sans ambiguïté');
select t.eq((select avatar_color from public.social_profiles), '#ff0066', 'couleur normalisée en minuscules');
select t.eq(public.ensure_social_profile('Alice') ->> 'avatar_emoji', '🏋️‍♀️', 'mise à jour du pseudo : avatar conservé');
select t.throws($$select public.publish_shared_stats('{}')$$, 'KF006', 'visibilité none : publication des stats refusée');
reset role;
select t.login(:A);
set role authenticated;
select (public.list_friends() -> 'me' ->> 'invite_code') as code_a \gset
reset role;
select t.login(:B);
set role authenticated;
select (public.ensure_social_profile('Bob') ->> 'invite_code') as code_b \gset
reset role;
select t.login(:C);
set role authenticated;
select (public.ensure_social_profile('Chloé') ->> 'invite_code') as code_c \gset
reset role;

-- Accès direct : chacun ne lit que SA ligne ; aucune écriture directe.
select t.login(:B);
set role authenticated;
select t.eq((select count(*) from public.social_profiles)::int, 1, 'accès direct : B ne lit que son profil social');
select t.eq((select count(*) from public.social_profiles where user_id = :A)::int, 0, 'accès direct : B ne lit pas le profil de A');
select t.throws($$update public.social_profiles set visibility = 'sessions'$$, '42501', 'accès direct : UPDATE refusé');
select t.throws($$insert into public.shared_stats (user_id, payload) values ('bbbbbbbb-0000-0000-0000-00000000000b', '{}')$$,
  '42501', 'accès direct : INSERT shared_stats refusé');
select t.throws($$insert into public.friendships (user_a, user_b, status, requested_by, accepted_at)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-00000000000b', 'accepted',
          'bbbbbbbb-0000-0000-0000-00000000000b', now())$$, '42501', 'accès direct : amitié forgée refusée');
select t.throws($$select * from public.friendships$$, '42501', 'accès direct : friendships illisible');
select t.throws($$select * from public.session_reactions$$, '42501', 'accès direct : session_reactions illisible');
reset role;

-- ── Demandes ──────────────────────────────────────────────────────────────
select t.login(:B);
set role authenticated;
select t.eq(public.send_friend_request('ZZZZZZZZ') ->> 'status', 'unknown_code', 'code inconnu : unknown_code');
select t.eq(public.send_friend_request('abc'), '{"status":"unknown_code"}'::jsonb, 'code mal formé : même réponse, rien de plus');
select t.eq(public.send_friend_request(:'code_b') ->> 'status', 'self', 'son propre code : self');
select t.throws($$select public.send_friend_request(repeat('A', 65))$$, '22023', 'code démesuré : 22023');
select t.eq(public.send_friend_request(lower(substr(:'code_a', 1, 4)) || '-' || substr(:'code_a', 5)) ->> 'status', 'pending',
  'demande envoyée (code en minuscules avec tiret accepté)');
select t.eq(public.send_friend_request(:'code_a') ->> 'status', 'already_requested', 'demande déjà envoyée : already_requested');
select t.eq(jsonb_array_length(public.list_friends() -> 'outgoing'), 1, 'B : 1 demande envoyée');
select t.eq((public.list_friends() -> 'outgoing' -> 0 ->> 'handle'), 'Alice', 'B voit le pseudo de la demande envoyée');
select t.throws($$select public.friend_profile('aaaaaaaa-0000-0000-0000-00000000000a')$$, '42501',
  'demande en attente : profil inaccessible');
select t.throws($$select public.respond_friend_request('aaaaaaaa-0000-0000-0000-00000000000a', true)$$, 'KF009',
  'B ne peut pas accepter sa propre demande');
reset role;

select t.login(:A);
set role authenticated;
select t.eq(jsonb_array_length(public.list_friends() -> 'incoming'), 1, 'A : 1 demande reçue');
select t.eq(public.respond_friend_request(:B, false) ->> 'status', 'declined', 'A refuse');
select t.eq(jsonb_array_length(public.list_friends() -> 'incoming'), 0, 'refus : demande supprimée');
reset role;
select t.login(:B);
set role authenticated;
select t.eq(jsonb_array_length(public.list_friends() -> 'outgoing'), 0, 'refus : plus de demande envoyée chez B');
select public.send_friend_request(:'code_a');
reset role;
select t.login(:A);
set role authenticated;
select t.eq(public.respond_friend_request(:B, true) ->> 'status', 'accepted', 'A accepte');
select t.throws($$select public.respond_friend_request('bbbbbbbb-0000-0000-0000-00000000000b', true)$$, 'KF009',
  'demande déjà traitée : KF009');
select t.eq(public.send_friend_request(:'code_b') ->> 'status', 'already_friends', 'déjà amis : already_friends');
select t.eq(public.list_friends() -> 'friends' -> 0 ->> 'handle', 'Bob', 'A voit Bob dans ses amis');
select t.ok((public.list_friends() -> 'friends' -> 0 ->> 'since') is not null, 'amitié datée (since)');
select t.ok(not (public.list_friends() -> 'friends' -> 0 ? 'invite_code'), 'le code d''un ami n''est pas exposé');
reset role;

-- Demande croisée : C → A puis A → C = acceptation.
select t.login(:C);
set role authenticated;
select public.send_friend_request(:'code_a');
reset role;
select t.login(:A);
set role authenticated;
select t.eq(public.send_friend_request(:'code_c') ->> 'status', 'accepted', 'demande croisée : acceptée');
select t.eq(public.remove_friend(:C) ->> 'removed', 'true', 'A retire C');
select t.eq(public.remove_friend(:C) ->> 'removed', 'false', 'retrait idempotent');
select t.throws($$select public.remove_friend('aaaaaaaa-0000-0000-0000-00000000000a')$$, '22023', 'se retirer soi-même refusé');
reset role;

-- ── Visibilité et publication ─────────────────────────────────────────────
select t.login(:A);
set role authenticated;
select public.set_social_visibility('stats');
select t.throws($$select public.set_social_visibility('public')$$, '22023', 'visibilité inconnue refusée');
select t.ok(public.publish_shared_stats((select v from fx where k = 'stats')) ? 'updated_at', 'stats publiées');
select t.throws($$select public.publish_shared_session('s1', (select v from fx where k = 'session'))$$, 'KF006',
  'visibilité stats : publication de séance refusée');
-- Payloads mal formés ou trop gros.
select t.throws($$select public.publish_shared_stats((select v from fx where k = 'stats') || '{"bodyweightKg":80}')$$,
  '22023', 'stats : clé hors liste blanche (poids corporel) refusée');
select t.throws($$select public.publish_shared_stats((select v from fx where k = 'stats') - 'streak')$$,
  '22023', 'stats : clé obligatoire manquante refusée');
select t.throws($$select public.publish_shared_stats(jsonb_set((select v from fx where k = 'stats'), '{streak}', '"12"'))$$,
  '22023', 'stats : type invalide refusé');
select t.throws($$select public.publish_shared_stats(jsonb_set((select v from fx where k = 'stats'), '{streak}', '1.5'))$$,
  '22023', 'stats : entier attendu');
select t.throws($$select public.publish_shared_stats(jsonb_set((select v from fx where k = 'stats'), '{recentRecords}',
  (select jsonb_agg(r) from generate_series(1, 6) g, jsonb_array_elements((select v from fx where k = 'stats') -> 'recentRecords') r)))$$,
  '22023', 'stats : plus de 5 records refusés');
select t.throws($$select public.publish_shared_stats(jsonb_set((select v from fx where k = 'stats'), '{recentRecords,0,note}', '"secret"'))$$,
  '22023', 'stats : clé imbriquée hors liste blanche (note) refusée');
select t.throws($$select public.publish_shared_stats(jsonb_set((select v from fx where k = 'stats'), '{recentRecords,0,exercise}',
  to_jsonb(repeat('x', 9000))))$$, '22023', 'stats : > 8 Ko refusé');
select t.throws($$select public.publish_shared_stats('[1,2]')$$, '22023', 'stats : non-objet refusé');
select t.throws($$select public.publish_shared_stats(null)$$, '22023', 'stats : null refusé');
select public.set_social_visibility('sessions');
select t.eq(public.publish_shared_session('s1', (select v from fx where k = 'session')) ->> 'kept', 'true', 'séance publiée');
select t.throws($$select public.publish_shared_session('s2', (select v from fx where k = 'session') || '{"notes":"x"}')$$,
  '22023', 'séance : clé hors liste blanche (notes) refusée');
select t.throws($$select public.publish_shared_session('s2', jsonb_set((select v from fx where k = 'session'),
  '{topExercises,0,best,rpe}', '8'))$$, '22023', 'séance : clé de série hors liste blanche refusée');
select t.throws($$select public.publish_shared_session('s2', jsonb_set((select v from fx where k = 'session'), '{name}',
  to_jsonb(repeat('x', 81))))$$, '22023', 'séance : nom > 80 caractères refusé');
select t.throws($$select public.publish_shared_session('s2', (select v from fx where k = 'session')
  || jsonb_build_object('topExercises', (select jsonb_agg(jsonb_build_object('name', repeat('é', 60) || g, 'sets', 1))
                                         from generate_series(1, 5) g)))$$, '22023', 'séance : nom d''exercice > 60 caractères refusé');
select t.ok(public.publish_shared_session('s3', (select v from fx where k = 'session')
  || jsonb_build_object('templateName', repeat('😀', 80), 'name', repeat('😀', 80),
                        'topExercises', (select jsonb_agg(jsonb_build_object('name', repeat('😀', 59) || g, 'sets', 1,
                                                                             'best', '{"weightKg":1,"reps":1}'::jsonb))
                                         from generate_series(1, 5) g))) ->> 'kept' = 'true',
  'séance : champs à leur taille maximale acceptés (< 4 Ko)');
select public.unpublish_shared_session('s3');
select t.throws($$select public.publish_shared_session('s2', jsonb_set((select v from fx where k = 'session'), '{startedAt}',
  to_jsonb(to_char(now() + interval '3 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))))$$, '22023', 'séance : date future refusée');
select t.throws($$select public.publish_shared_session('s2', jsonb_set((select v from fx where k = 'session'), '{startedAt}', '"hier"'))$$,
  '22023', 'séance : date mal formée refusée');
select t.throws($$select public.publish_shared_session('s/../x', (select v from fx where k = 'session'))$$, '22023',
  'séance : identifiant invalide refusé');
select t.throws($$select public.publish_shared_session('s2', (select v from fx where k = 'session')
  || jsonb_build_object('topExercises', (select jsonb_agg(jsonb_build_object('name', 'Ex' || g, 'sets', 1)) from generate_series(1, 6) g)))$$,
  '22023', 'séance : plus de 5 exercices refusés');
select t.eq((select count(*) from public.shared_sessions)::int, 1, 'accès direct : A lit ses séances publiées (1)');
select t.eq((select count(*) from public.shared_stats)::int, 1, 'accès direct : A lit ses stats publiées');
reset role;
-- > 4 Ko (taille brute) refusé.
select t.login(:A);
set role authenticated;
select t.throws($$select public.publish_shared_session('s2', (select v from fx where k = 'session')
  || jsonb_build_object('pad', repeat('x', 5000)))$$, '22023', 'séance : > 4 Ko refusée');
reset role;
select t.throws($$insert into public.shared_sessions (user_id, session_id, started_at, payload)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'big', now(), jsonb_build_object('x', repeat('x', 5000)))$$,
  '23514', 'contrainte de table : payload de séance > 4 Ko refusé même hors RPC');
select t.throws($$insert into public.shared_stats (user_id, payload)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', jsonb_build_object('x', repeat('x', 9000)))
  on conflict (user_id) do update set payload = excluded.payload$$,
  '23514', 'contrainte de table : payload de stats > 8 Ko refusé même hors RPC');

-- ── Lecture par un ami / un non-ami ───────────────────────────────────────
select (select id from public.shared_sessions where user_id = :A and session_id = 's1') as sess_a \gset
select t.login(:B);
set role authenticated;
select t.eq(public.friend_profile(:A) ->> 'handle', 'Alice', 'ami : profil lisible');
select t.eq((public.friend_profile(:A) -> 'stats' ->> 'streak')::int, 12, 'ami : stats lisibles');
select t.eq(jsonb_array_length(public.friend_profile(:A) -> 'sessions'), 1, 'ami (sessions) : séances lisibles');
select t.eq(public.friend_profile(:A) -> 'sessions' -> 0 -> 'session' ->> 'name', 'Push A', 'ami : nom de séance');
select t.eq(jsonb_array_length(public.friends_feed() -> 'items'), 1, 'fil : 1 séance d''ami');
select t.eq(public.friends_feed() -> 'items' -> 0 ->> 'handle', 'Alice', 'fil : pseudo de l''auteur');
select t.eq(public.react(:'sess_a', true) ->> 'reactions', '1', 'réaction 💪 posée');
select t.eq(public.react(:'sess_a', true) ->> 'reactions', '1', 'réaction idempotente');
select t.eq(public.friends_feed() -> 'items' -> 0 ->> 'reacted_by_me', 'true', 'fil : « j''ai réagi »');
select t.eq((select count(*) from public.shared_sessions)::int, 0, 'accès direct : B ne lit pas les séances de A');
select t.eq((select count(*) from public.shared_stats)::int, 0, 'accès direct : B ne lit pas les stats de A');
select t.throws($$select public.friends_feed(null, null, 51)$$, '22023', 'fil : limit > 50 refusée');
reset role;

select t.login(:C);
set role authenticated;
select t.throws(format('select public.friend_profile(%L)', :A), '42501', 'non-ami : friend_profile refusé (42501)');
select t.throws($$select public.friend_profile('99999999-0000-0000-0000-000000000099')$$, '42501',
  'compte inexistant : même réponse que non-ami');
select t.eq(jsonb_array_length(public.friends_feed() -> 'items'), 0, 'non-ami : fil vide');
select t.throws(format('select public.react(%L, true)', :'sess_a'), '42501', 'non-ami : réaction refusée');
select t.eq(public.list_friends() -> 'friends', '[]'::jsonb, 'non-ami : aucun ami listé');
select t.eq((select count(*) from public.social_profiles where user_id <> :C)::int, 0, 'non-ami : aucun profil d''autrui en accès direct');
select t.eq((select count(*) from public.shared_sessions)::int, 0, 'non-ami : aucune séance en accès direct');
select t.eq((select count(*) from public.shared_stats)::int, 0, 'non-ami : aucune stat en accès direct');
reset role;

select t.login(:A);
set role authenticated;
select t.throws(format('select public.react(%L, true)', :'sess_a'), '42501', 'réaction sur sa propre séance refusée');
select t.throws($$select public.react(gen_random_uuid(), true)$$, '42501', 'réaction sur séance inexistante : 42501');
select t.eq(public.friend_profile(:B) -> 'stats', 'null'::jsonb, 'ami en visibilité none : pas de stats');
select t.eq(public.friend_profile(:B) -> 'sessions', '[]'::jsonb, 'ami en visibilité none : pas de séances');
-- Visibilité stats : les séances sont effacées (et donc invisibles), les stats restent.
select public.set_social_visibility('stats');
select t.eq((select count(*) from public.shared_sessions)::int, 0, 'passage à stats : séances publiées effacées');
reset role;
select t.eq((select count(*) from public.session_reactions)::int, 0, 'passage à stats : réactions effacées (cascade)');
select t.login(:B);
set role authenticated;
select t.eq((public.friend_profile(:A) -> 'stats' ->> 'sessionsThisMonth')::int, 7, 'visibilité stats : stats lisibles');
select t.eq(public.friend_profile(:A) -> 'sessions', '[]'::jsonb, 'visibilité stats : aucune séance');
select t.eq(jsonb_array_length(public.friends_feed() -> 'items'), 0, 'visibilité stats : fil vide');
select t.throws(format('select public.react(%L, true)', :'sess_a'), '42501', 'séance retirée : réaction refusée');
reset role;
-- Défense en profondeur : même si une séance restait en base, visibilité stats = filtrée.
insert into public.shared_sessions (user_id, session_id, started_at, payload)
  values (:A, 'ghost', now(), (select v from fx where k = 'session')) returning id as ghost \gset
select t.login(:B);
set role authenticated;
select t.eq(public.friend_profile(:A) -> 'sessions', '[]'::jsonb, 'séance résiduelle filtrée (visibilité stats)');
select t.eq(jsonb_array_length(public.friends_feed() -> 'items'), 0, 'séance résiduelle absente du fil');
select t.throws(format('select public.react(%L, true)', :'ghost'), '42501', 'séance résiduelle : réaction refusée');
reset role;
delete from public.shared_sessions where id = :'ghost';
select t.login(:A);
set role authenticated;
select public.set_social_visibility('none');
reset role;
select t.eq((select count(*) from public.shared_stats where user_id = :A)::int, 0, 'passage à none : stats effacées');
select t.login(:B);
set role authenticated;
select t.eq(public.friend_profile(:A) -> 'stats', 'null'::jsonb, 'visibilité none : aucune stat');
reset role;

-- ── Purge à 30 et pagination du fil ───────────────────────────────────────
select t.login(:A);
set role authenticated;
select public.set_social_visibility('sessions');
select public.publish_shared_session('p' || g, jsonb_set((select v from fx where k = 'session'), '{startedAt}',
  to_jsonb(to_char(now() - make_interval(days => g), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))))
from generate_series(1, 35) g;
select t.eq((select count(*) from public.shared_sessions)::int, 30, 'purge : 30 séances conservées au plus');
select t.ok(not exists (select 1 from public.shared_sessions where session_id in ('p31', 'p32', 'p35')),
  'purge : les plus anciennes supprimées');
select t.eq(public.publish_shared_session('old', jsonb_set((select v from fx where k = 'session'), '{startedAt}',
  '"2020-01-01T00:00:00Z"')) ->> 'kept', 'false', 'séance plus ancienne que les 30 : non conservée');
select t.eq(public.publish_shared_session('p1', jsonb_set((select v from fx where k = 'session'), '{name}', '"Renommée"')) ->> 'kept',
  'true', 'republication : mise à jour en place');
select t.eq((select payload ->> 'name' from public.shared_sessions where session_id = 'p1'), 'Renommée', 'republication : contenu mis à jour');
select t.eq(public.unpublish_shared_session('p2') ->> 'removed', 'true', 'dépublication');
select t.eq(public.unpublish_shared_session('p2') ->> 'removed', 'false', 'dépublication idempotente');
reset role;
select t.login(:B);
set role authenticated;
select (public.friends_feed(null, null, 20) -> 'next') as next1 \gset
select t.eq(jsonb_array_length(public.friends_feed(null, null, 20) -> 'items'), 20, 'fil : page 1 de 20');
select t.eq(jsonb_array_length(public.friends_feed((:'next1'::jsonb ->> 'before')::timestamptz,
  (:'next1'::jsonb ->> 'before_id')::uuid, 20) -> 'items'), 9, 'fil : page 2 = les 9 restantes');
select t.eq(public.friends_feed((:'next1'::jsonb ->> 'before')::timestamptz,
  (:'next1'::jsonb ->> 'before_id')::uuid, 20) -> 'next', 'null'::jsonb, 'fil : pas de page 3');
select t.eq(jsonb_array_length(public.friend_profile(:A) -> 'sessions'), 10, 'profil d''ami : 10 dernières séances');
select (public.friend_profile(:A) -> 'sessions' -> 0 ->> 'id') as sess_p1 \gset
select public.react(:'sess_p1', true);
reset role;

-- ── Retrait d'ami : plus rien de lisible, réactions croisées effacées ─────
select t.login(:A);
set role authenticated;
select public.remove_friend(:B);
reset role;
select t.eq((select count(*) from public.session_reactions)::int, 0, 'retrait d''ami : réactions croisées effacées');
select t.login(:B);
set role authenticated;
select t.throws(format('select public.friend_profile(%L)', :A), '42501', 'ancien ami : profil refusé');
select t.eq(jsonb_array_length(public.friends_feed() -> 'items'), 0, 'ancien ami : fil vide');
select t.throws(format('select public.react(%L, true)', :'sess_p1'), '42501', 'ancien ami : réaction refusée');
reset role;

-- ── Code régénéré : l'ancien ne fonctionne plus ───────────────────────────
select t.login(:A);
set role authenticated;
select (public.regenerate_invite_code() ->> 'invite_code') as code_a2 \gset
reset role;
select t.ok(:'code_a2' <> :'code_a', 'nouveau code différent');
select t.login(:C);
set role authenticated;
select t.eq(public.send_friend_request(:'code_a') ->> 'status', 'unknown_code', 'ancien code : inconnu');
select t.eq(public.send_friend_request(:'code_a2') ->> 'status', 'pending', 'nouveau code : demande acceptée');
reset role;

-- ── Rate limit : 20 tentatives par heure (codes invalides compris) ────────
select t.login(:C);
set role authenticated;
-- C a déjà fait 3 tentatives (demande croisée, ancien code, nouveau code) : 17 de plus
-- (codes inconnus, qui COMPTENT) atteignent la limite de 20.
select t.eq((select count(*) from generate_series(1, 17) g
             where public.send_friend_request('ZZZZZZZ' || chr(65 + g)) ->> 'status' = 'unknown_code')::int, 17,
  '17 codes inconnus essayés');
select t.throws($$select public.send_friend_request('ZZZZZZZZ')$$, 'KF008', 'rate limit : 21e tentative refusée (KF008)');
select t.throws(format('select public.send_friend_request(%L)', :'code_b'), 'KF008', 'rate limit : même un code valide est refusé');
reset role;
select t.ok(not exists (select 1 from public.friendships where requested_by = :C and :B in (user_a, user_b)),
  'rate limit : aucune demande créée au-delà');

-- ── Suppression de compte : tout est effacé ───────────────────────────────
select t.login(:D);
set role authenticated;
select public.ensure_social_profile('Dan');
select public.set_social_visibility('sessions');
select public.publish_shared_stats((select v from fx where k = 'stats'));
select public.publish_shared_session('d1', (select v from fx where k = 'session'));
select public.send_friend_request(:'code_b');
reset role;
select t.login(:B);
set role authenticated;
select public.respond_friend_request(:D, true);
select public.react((public.friend_profile(:D) -> 'sessions' -> 0 ->> 'id')::uuid, true);
reset role;
select t.ok(exists (select 1 from public.session_reactions), 'avant suppression : réaction présente');
delete from auth.users where id = :D;
select t.eq((select count(*) from public.social_profiles where user_id = :D)::int
          + (select count(*) from public.friendships where :D in (user_a, user_b))::int
          + (select count(*) from public.shared_stats where user_id = :D)::int
          + (select count(*) from public.shared_sessions where user_id = :D)::int
          + (select count(*) from public.session_reactions)::int, 0,
  'suppression de compte : profil, amitiés, stats, séances et réactions effacés');
select t.login(:B);
set role authenticated;
select t.eq(public.list_friends() -> 'friends', '[]'::jsonb, 'suppression de compte : disparu de la liste d''amis');
reset role;

-- delete_social_profile : quitter les amis efface tout aussi.
select t.login(:C);
set role authenticated;
select t.eq(public.delete_social_profile() ->> 'deleted', 'true', 'delete_social_profile');
reset role;
select t.eq((select count(*) from public.friendships where :C in (user_a, user_b))::int, 0,
  'delete_social_profile : demandes effacées');

-- ── search_path : table temporaire homonyme ignorée ───────────────────────
select t.login(:A);
set role authenticated;
create temp table friendships (user_a uuid, user_b uuid, status text, requested_by uuid);
insert into pg_temp.friendships values (:A, :C, 'accepted', :A);
select t.throws(format('select public.friend_profile(%L)', :C), '42501', 'table temporaire homonyme ignorée (friend_profile)');
reset role;
rollback;
