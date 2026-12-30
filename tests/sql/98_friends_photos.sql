-- 98 — Photo de profil montrée aux amis (014) : rien par défaut, amis ACCEPTÉS seulement,
-- jamais une demande en attente ; le changement le plus récent gagne, retrait compris (un
-- appareil en retard ne remet pas une photo retirée) ; l'image quitte le serveur au retrait
-- et avec le profil social ; seul un petit JPEG intégré est accepté.
\set E '''e1e1e1e1-0000-0000-0000-0000000000e4'''
\set F '''f1f1f1f1-0000-0000-0000-0000000000f4'''
\set G '''a1a1a1a1-0000-0000-0000-0000000000a4'''
\set H '''b1b1b1b1-0000-0000-0000-0000000000b4'''
\set J1 '''data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='''
\set J2 '''data:image/jpeg;base64,/9j/2wBDAAIBAQEBAQIB'''
begin;

insert into auth.users (id, email)
values (:E, 'e98p@test.local'), (:F, 'f98p@test.local'), (:G, 'g98p@test.local'), (:H, 'h98p@test.local')
  on conflict (id) do nothing;

-- Eva et Fred sont amis ; Gus a envoyé une demande à Eva, sans réponse ; Hugo n'a pas de profil.
select t.login(:E);
set role authenticated;
select (public.ensure_social_profile('Eva') ->> 'invite_code') as code_e \gset
select t.ok(public.list_friends() -> 'me' ? 'photo_at' and public.list_friends() -> 'me' ->> 'photo_at' is null,
  'sans photo : photo_at présent et null (le serveur sait montrer une photo)');
reset role;
select t.login(:F);
set role authenticated;
select public.ensure_social_profile('Fred');
select public.send_friend_request(:'code_e');
reset role;
select t.login(:G);
set role authenticated;
select public.ensure_social_profile('Gus');
select public.send_friend_request(:'code_e');
select public.set_social_photo(:J2, now() - interval '5 minutes');
reset role;

-- ── Eva montre sa photo, puis accepte Fred ─────────────────────────────────
select t.login(:E);
set role authenticated;
select t.ok(public.set_social_photo(:J1, now() - interval '3 hours') ->> 'photo_at' is not null, 'photo montrée');
select t.eq(public.friend_photos(array[:E]::uuid[]) ->> :E, :J1, 'ma propre photo : lisible');
select t.eq((select r ->> 'photo_at' from jsonb_array_elements(public.list_friends() -> 'incoming') r
             where r ->> 'handle' = 'Gus'), null, 'demande reçue : pas de photo avant d''accepter');
select t.eq(public.friend_photos(array[:G]::uuid[]), '{}'::jsonb, 'demande reçue : photo illisible');
select public.respond_friend_request(:F, true);
reset role;

-- ── Fred, ami accepté, la voit ; Gus, en attente, non ──────────────────────
select t.login(:F);
set role authenticated;
select t.eq((public.list_friends() -> 'friends' -> 0 ->> 'photo_at')::timestamptz,
  (public.friend_profile(:E) ->> 'photo_at')::timestamptz, 'ami : même date dans la liste et sur son profil');
select t.ok(public.friend_profile(:E) ->> 'photo_at' is not null, 'ami : date de la photo');
select t.eq(public.friend_photos(array[:E, :F, :G]::uuid[]), jsonb_build_object(:E, :J1),
  'ami : sa photo seulement (rien pour un inconnu, ni pour soi sans photo)');
reset role;
select t.login(:G);
set role authenticated;
select t.eq(public.list_friends() -> 'outgoing' -> 0 -> 'photo_at', 'null'::jsonb,
  'demande envoyée : pas de photo_at');
select t.eq(public.friend_photos(array[:E]::uuid[]), '{}'::jsonb, 'demande envoyée : photo illisible');
reset role;

-- ── Le plus récent gagne, retrait compris ──────────────────────────────────
select t.login(:E);
set role authenticated;
select public.set_social_photo(:J2, now() - interval '2 hours');
select t.eq(public.friend_photos(array[:E]::uuid[]) ->> :E, :J2, 'photo changée');
select public.set_social_photo(:J1, now() - interval '150 minutes');
select t.eq(public.friend_photos(array[:E]::uuid[]) ->> :E, :J2, 'un changement plus ancien est sans effet');
select public.set_social_visibility('none');
select t.eq(public.friend_photos(array[:E]::uuid[]) ->> :E, :J2,
  'la visibilité des séances et des stats ne touche pas la photo (réglage à part)');
select t.eq(public.set_social_photo(null, now() - interval '1 hour') -> 'photo_at', 'null'::jsonb, 'photo retirée');
select t.eq(public.set_social_photo(:J1, now() - interval '90 minutes') -> 'photo_at', 'null'::jsonb,
  'appareil en retard : une photo retirée n''est pas remise');
reset role;
select t.eq((select count(*) from public.social_photos where user_id = :E and photo is null)::int, 1,
  'retrait : l''image a quitté le serveur, seule la date reste');
select t.login(:F);
set role authenticated;
select t.eq(public.friend_photos(array[:E]::uuid[]), '{}'::jsonb, 'ami : plus rien après le retrait');
select t.eq(public.friend_profile(:E) -> 'photo_at', 'null'::jsonb, 'ami : photo_at null après le retrait');
reset role;

-- ── Amitié terminée : la photo n'est plus lisible ──────────────────────────
select t.login(:E);
set role authenticated;
select public.set_social_photo(:J1, now());
reset role;
select t.login(:F);
set role authenticated;
select t.eq(public.friend_photos(array[:E]::uuid[]) ->> :E, :J1, 'ami : la nouvelle photo');
select public.remove_friend(:E);
select t.eq(public.friend_photos(array[:E]::uuid[]), '{}'::jsonb, 'ancien ami : photo illisible');
reset role;

-- ── Entrées refusées ───────────────────────────────────────────────────────
select t.login(:E);
set role authenticated;
select t.throws(format('select public.set_social_photo(%L, now())', bad), '22023', 'photo refusée : ' || left(bad, 40))
from (values
  ('https://exemple.fr/moi.jpg'),
  ('javascript:alert(1)'),
  ('data:image/svg+xml;base64,PHN2Zz4='),
  ('data:image/png;base64,iVBORw0KGgo='),
  ('data:image/jpeg;base64,R0lGODlhAQABAAAAACw='),
  ('data:image/jpeg;base64,/9j/4AAQ" onerror="alert(1)'),
  ('data:image/jpeg;base64,/9j/4AAQ' || chr(10)),
  ('data:image/jpeg;base64,/9j/'),
  (''),
  ('data:image/jpeg;base64,/9j/' || repeat('A', 60000))) v (bad);
select t.throws(format('select public.set_social_photo(%L, null)', :J1), '22023', 'photo sans date refusée');
select t.throws('select public.friend_photos(null)', '22023', 'liste absente refusée');
select t.throws('select public.friend_photos(''{}''::uuid[])', '22023', 'liste vide refusée');
select t.throws('select public.friend_photos(array(select gen_random_uuid() from generate_series(1, 21)))', '22023',
  'plus de 20 comptes par appel refusés');
-- Table : aucun accès direct, ni lecture ni écriture.
select t.throws('select * from public.social_photos', '42501', 'lecture directe refusée');
select t.throws(format('insert into public.social_photos values (%L, %L, now())', :E, :J1), '42501',
  'écriture directe refusée');
reset role;
select t.throws(format('update public.social_photos set photo = ''https://exemple.fr/x.jpg'' where user_id = %L', :E),
  '23514', 'contrainte : seul un JPEG intégré, même hors RPC');
select t.login(:H);
set role authenticated;
select t.throws(format('select public.set_social_photo(%L, now())', :J1), 'KF005', 'sans profil social : KF005');
select t.eq(public.friend_photos(array[:E]::uuid[]), '{}'::jsonb, 'inconnu : aucune photo, aucun oracle');
reset role;
select t.login(null);
set role anon;
select t.throws(format('select public.set_social_photo(%L, now())', :J1), '42501', 'anon : set_social_photo refusée');
select t.throws(format('select public.friend_photos(array[%L]::uuid[])', :E), '42501', 'anon : friend_photos refusée');
reset role;

-- ── Horloge déréglée et effacement complet ─────────────────────────────────
select t.login(:F);
set role authenticated;
select t.eq((public.set_social_photo(:J1, now() + interval '3 years') ->> 'photo_at')::timestamptz, now(),
  'date dans le futur : ramenée à maintenant (elle ne bloque pas les changements suivants)');
reset role;
update public.social_photos set updated_at = now() - interval '1 minute' where user_id = :F;
select t.login(:F);
set role authenticated;
select t.eq(public.set_social_photo(null, now()) -> 'photo_at', 'null'::jsonb,
  'photo posée par un téléphone en avance : retirée depuis un autre');
select public.set_social_photo(:J1, now() + interval '1 hour');
reset role;
update public.social_photos set photo = :J1, updated_at = now() + interval '1 hour' where user_id = :F;
select t.login(:F);
set role authenticated;
select t.eq(public.set_social_photo(null, null) -> 'photo_at', 'null'::jsonb,
  'effacer sans date : toujours suivi, même face à une date plus récente');
reset role;
select t.eq((select count(*) from public.social_photos where user_id = :F)::int, 0,
  'effacer sans date : plus aucune trace, pas même la date');
select t.login(:F);
set role authenticated;
select t.eq(public.set_social_photo(null, null) -> 'photo_at', 'null'::jsonb, 'déjà effacée : sans effet');
reset role;

-- ── Plafond : 30 changements par heure ─────────────────────────────────────
select t.login(:G);
set role authenticated;
do $$
begin
  for i in 1..29 loop
    perform public.set_social_photo(null, now() - make_interval(hours => 30 - i));
  end loop;
end
$$;
select t.throws('select public.set_social_photo(null, now())', 'KF008', '31e changement dans l''heure refusé');
reset role;

-- ── Quitter les amis : tout part ───────────────────────────────────────────
select t.login(:E);
set role authenticated;
select public.delete_social_profile();
reset role;
select t.eq((select count(*) from public.social_photos where user_id = :E)::int, 0,
  'profil social supprimé : photo effacée du serveur');

rollback;
