#!/usr/bin/env bash
# Attend le résultat de la CI (ci.yml) pour un commit, avant de publier une version.
# Sortie 0 : CI verte. Sortie 1 : CI rouge, annulée, ou sans résultat à temps.
# Après une CI relancée et réussie : relancer aussi les tâches échouées de « Applications ».
#
# Variables : GH_TOKEN, REPO (owner/nom), SHA ; ATTEMPTS et DELAY (secondes) facultatives.
set -euo pipefail

attempts="${ATTEMPTS:-120}"
delay="${DELAY:-30}"

for i in $(seq 1 "$attempts"); do
  # Le dernier lancement fait foi ; une erreur passagère de l'API vaut « pas encore ».
  state=$(gh api "repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$SHA&event=push&per_page=1" \
    --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"' 2>/dev/null || true)
  case "$state" in
    "completed success")
      echo "CI verte pour $SHA."
      exit 0
      ;;
    completed*)
      echo "::error::CI « ${state#completed } » pour $SHA : version non publiée."
      exit 1
      ;;
  esac
  [ "$i" -lt "$attempts" ] && sleep "$delay"
done
echo "::error::Pas de résultat de CI pour $SHA : version non publiée."
exit 1
