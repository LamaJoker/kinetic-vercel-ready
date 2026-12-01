#!/usr/bin/env bash
# 99 — Amis (012) sous concurrence réelle (connexions séparées, transactions validées) :
#  - 40 publications simultanées d'un même compte → exactement 30 séances conservées ;
#  - demandes croisées simultanées A→B / B→A → une seule amitié, acceptée ;
#  - 30 demandes simultanées par codes inconnus → exactement 20 traitées (rate limit
#    atomique ET consommé par les échecs) ;
#  - réactions concurrentes d'un retrait d'ami → aucune réaction résiduelle.
# Lancé par scripts/test-sql.sh (PGHOST/PGPORT/PGUSER/PGDATABASE exportés).
set -euo pipefail
Q() { psql -X -q -v ON_ERROR_STOP=1 -At "$@"; }
AS() { local u="$1"; shift; Q -c "select t.login('$u')" -c "set role authenticated" "$@"; }
fail() { echo "ÉCHEC : $1"; exit 1; }
ok() { echo "ok - $1"; }
U1=c9c9c9c9-0000-0000-0000-000000000001
U2=c9c9c9c9-0000-0000-0000-000000000002
U3=c9c9c9c9-0000-0000-0000-000000000003
OUT="$(mktemp -d "${TMPDIR:-/tmp}/kinetic-sql99.XXXXXX")"

cleanup() {
  Q -c "delete from auth.users where id in ('$U1','$U2','$U3')" \
    -c "delete from public.rate_limits where scope like 'social\_%' and subject in ('$U1','$U2','$U3')" \
    >/dev/null 2>&1 || true
  rm -rf "$OUT"
}
trap cleanup EXIT

Q -c "insert into auth.users (id, email) values ('$U1','s1@test.local'),('$U2','s2@test.local'),('$U3','s3@test.local')" >/dev/null
for u in $U1 $U2 $U3; do
  AS "$u" -c "select public.ensure_social_profile('User ${u: -1}')" >/dev/null
done
AS "$U1" -c "select public.set_social_visibility('sessions')" >/dev/null
code() { AS "$1" -c "select invite_code from public.social_profiles" | tail -n 1; }
C1="$(code "$U1")"; C2="$(code "$U2")"

# ── Purge à 30 sous concurrence ─────────────────────────────────────────────
for i in $(seq 1 40); do
  AS "$U1" -c "select public.publish_shared_session('c$i', jsonb_build_object('name','S$i','startedAt',
      to_char(now() - make_interval(hours => $i), 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'),'durationMin',30,'topExercises','[]'::jsonb))" \
    >"$OUT/pub.$i" 2>&1 &
done
wait
n=$(Q -c "select count(*) from public.shared_sessions where user_id = '$U1'")
[[ "$n" == 30 ]] || fail "30 séances attendues après 40 publications simultanées (obtenu $n)"
ok "40 publications simultanées : exactement 30 séances conservées"
n=$(Q -c "select count(*) from public.shared_sessions where user_id = '$U1' and session_id in ('c31','c35','c40')")
[[ "$n" == 0 ]] || fail "les plus anciennes devaient être purgées"
ok "purge concurrente : les plus anciennes supprimées"

# ── Demandes croisées simultanées ───────────────────────────────────────────
AS "$U1" -c "select public.send_friend_request('$C2') ->> 'status'" >"$OUT/x1" 2>&1 &
AS "$U2" -c "select public.send_friend_request('$C1') ->> 'status'" >"$OUT/x2" 2>&1 &
wait
st=$(Q -c "select count(*) || ':' || min(status) from public.friendships where '$U1' in (user_a, user_b) and '$U2' in (user_a, user_b)")
[[ "$st" == "1:accepted" ]] || fail "une amitié acceptée attendue (obtenu $st ; $(cat "$OUT"/x1 "$OUT"/x2 | tr '\n' ' '))"
ok "demandes croisées simultanées : une seule amitié, acceptée"

# ── Rate limit atomique, consommé par les codes inconnus ────────────────────
for i in $(seq 1 30); do
  AS "$U3" -c "select public.send_friend_request('ZZZZZZZ$((i % 9 + 1))') ->> 'status'" >"$OUT/rl.$i" 2>&1 &
done
wait
handled=$(cat "$OUT"/rl.* | grep -c '^unknown_code$' || true)
refused=$(cat "$OUT"/rl.* | grep -c 'KF008\|trop de tentatives' || true)
[[ "$handled" == 20 ]] || fail "20 tentatives traitées attendues sur 30 simultanées (obtenu $handled)"
ok "30 codes inconnus simultanés : exactement 20 traités (échecs comptés)"
[[ "$refused" == 10 ]] || fail "10 refus KF008 attendus (obtenu $refused)"
ok "les 10 suivantes refusées (KF008)"

# ── Réactions concurrentes d'un retrait d'ami ───────────────────────────────
ids=$(Q -c "select id from public.shared_sessions where user_id = '$U1' order by started_at desc limit 20")
for id in $ids; do
  AS "$U2" -c "select public.react('$id', true)" >/dev/null 2>&1 &
done
AS "$U1" -c "select public.remove_friend('$U2')" >/dev/null &
wait
n=$(Q -c "select count(*) from public.session_reactions r join public.shared_sessions s on s.id = r.session_ref
          where s.user_id = '$U1' and r.user_id = '$U2'")
[[ "$n" == 0 ]] || fail "aucune réaction résiduelle attendue après retrait d'ami (obtenu $n)"
ok "réactions concurrentes d'un retrait d'ami : aucune réaction résiduelle"

# ── Suppression de compte ───────────────────────────────────────────────────
Q -c "delete from auth.users where id = '$U1'" >/dev/null
n=$(Q -c "select (select count(*) from public.shared_sessions where user_id = '$U1')
              + (select count(*) from public.social_profiles where user_id = '$U1')
              + (select count(*) from public.friendships where '$U1' in (user_a, user_b))")
[[ "$n" == 0 ]] || fail "suppression de compte : données sociales restantes ($n)"
ok "suppression de compte (validée) : aucune donnée sociale restante"
