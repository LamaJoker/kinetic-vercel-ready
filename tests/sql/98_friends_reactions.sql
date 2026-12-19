-- 98 — Réactions rapides (013) : 💪 🔥 👏, une par personne et par séance, posée, changée
-- ou retirée par react_with ; décompte par réaction dans le fil ; anciennes applis
-- (react) compatibles ; mêmes refus que react (non-ami, propre séance, anon).
\set E '''e1e1e1e1-0000-0000-0000-0000000000e1'''
\set F '''f1f1f1f1-0000-0000-0000-0000000000f1'''
\set G '''a1a1a1a1-0000-0000-0000-0000000000a1'''
begin;

insert into auth.users (id, email)
values (:E, 'e98r@test.local'), (:F, 'f98r@test.local'), (:G, 'g98r@test.local')
  on conflict (id) do nothing;

-- E partage ses séances et publie une séance ; F devient son ami ; G non.
select t.login(:E);
set role authenticated;
select (public.ensure_social_profile('Eva') ->> 'invite_code') as code_e \gset
select public.set_social_visibility('sessions');
select public.publish_shared_session('r1', jsonb_build_object('name', 'Push A', 'startedAt',
  to_char(now() - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'durationMin', 45,
  'topExercises', '[]'::jsonb));
reset role;
select id as sess from public.shared_sessions where user_id = :E and session_id = 'r1' \gset

select t.login(:F);
set role authenticated;
select public.ensure_social_profile('Fred');
select public.send_friend_request(:'code_e');
reset role;
select t.login(:E);
set role authenticated;
select public.respond_friend_request(:F, true);
reset role;
select t.login(:G);
set role authenticated;
select public.ensure_social_profile('Gus');
reset role;

-- ── F réagit, change, retire ───────────────────────────────────────────────
select t.login(:F);
set role authenticated;
select t.eq(public.react_with(:'sess', '🔥') -> 'reaction_counts', '{"🔥": 1}'::jsonb, 'react_with : 🔥 posée');
select t.eq(public.react_with(:'sess', '👏') ->> 'my_reaction', '👏', 'react_with : réaction changée en 👏');
select t.eq(jsonb_array_length(public.friends_feed() -> 'items'), 1, 'fil : la séance d''Eva');
select t.eq(public.friends_feed() -> 'items' -> 0 -> 'reaction_counts', '{"👏": 1}'::jsonb,
  'fil : une seule réaction par personne (changée, pas ajoutée)');
select t.eq(public.friends_feed() -> 'items' -> 0 ->> 'my_reaction', '👏', 'fil : ma réaction');
select t.eq(public.friends_feed() -> 'items' -> 0 ->> 'reactions', '1', 'fil : total inchangé pour les anciennes applis');
-- Ancienne appli : react(true) ne remplace pas une réaction déjà posée.
select t.eq(public.react(:'sess', true) ->> 'reactions', '1', 'react (ancienne appli) : idempotente');
select t.eq(public.friends_feed() -> 'items' -> 0 ->> 'my_reaction', '👏', 'react ne remplace pas 👏');
select t.eq(public.react_with(:'sess', null) ->> 'reacted_by_me', 'false', 'react_with(null) : réaction retirée');
select t.eq(public.friends_feed() -> 'items' -> 0 -> 'reaction_counts', '{}'::jsonb, 'fil : aucune réaction');
select t.eq(public.friends_feed() -> 'items' -> 0 -> 'my_reaction', 'null'::jsonb, 'fil : my_reaction null');
select t.eq(public.react(:'sess', true) ->> 'reactions', '1', 'react (ancienne appli) : 💪 posé');
select t.eq(public.friends_feed() -> 'items' -> 0 ->> 'my_reaction', '💪', 'fil : le 💪 de l''ancienne appli');
select t.throws(format('select public.react_with(%L, %L)', :'sess', '😀'), '22023', 'emoji hors liste refusé');
select t.throws($$select public.react_with(null, '🔥')$$, '22023', 'séance absente refusée');
select t.throws($$select public.react_with(gen_random_uuid(), '🔥')$$, '42501', 'séance inexistante : 42501');
reset role;

-- ── Refus ───────────────────────────────────────────────────────────────────
select t.login(:G);
set role authenticated;
select t.throws(format('select public.react_with(%L, %L)', :'sess', '🔥'), '42501', 'non-ami : react_with refusée');
reset role;
select t.login(:E);
set role authenticated;
select t.throws(format('select public.react_with(%L, %L)', :'sess', '🔥'), '42501', 'sa propre séance : refusée');
select t.eq(public.friend_profile(:F) ->> 'handle', 'Fred', 'Eva voit toujours Fred');
reset role;
select t.login(null);
set role anon;
select t.throws(format('select public.react_with(%L, %L)', :'sess', '🔥'), '42501', 'anon : react_with refusée');
reset role;
select t.ok(not has_function_privilege('authenticated', 'public.social_reaction_counts(uuid)', 'EXECUTE'),
  'social_reaction_counts : interne, non exécutable par les clients');

-- Contrainte de table : même hors RPC, seulement les trois réactions.
select t.throws(format($q$update public.session_reactions set emoji = '😀' where session_ref = %L$q$, :'sess'),
  '23514', 'contrainte : emoji hors liste refusé même hors RPC');

rollback;
