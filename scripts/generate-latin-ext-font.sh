#!/usr/bin/env bash
# Police des lettres rares : Inter, réduite aux lettres annoncées par styles.css.
#
# Le paquet @fontsource-variable/inter livre 733 lettres « latin étendu » (85 Ko, dont la
# phonétique et des écritures anciennes). L'app n'en affiche que dans ce que l'utilisateur
# tape : prénoms, exercices, aliments. On garde les langues vivantes d'Europe, le kabyle, le
# haoussa, le pinyin ; le reste s'affiche avec la police du téléphone.
#
# La liste des lettres n'est écrite qu'à un endroit : `unicode-range` dans
# apps/web/src/styles.css. Après l'avoir modifiée, relancer ce script (Python 3 requis, rien
# à installer dans le projet) ; tests/unit/latin-ext-font.test.ts compare les deux.
#
# Usage : bash scripts/generate-latin-ext-font.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source=node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2
target=apps/web/src/fonts/inter-latin-ext.woff2

tools=$(mktemp -d)
trap 'rm -rf "$tools"' EXIT
python3 -m venv "$tools"
"$tools/bin/pip" install --quiet --disable-pip-version-check 'fonttools==4.69.1' 'brotli==1.2.0'

letters=$(node -e "
  const css = require('node:fs').readFileSync('apps/web/src/styles.css', 'utf8');
  const face = css.split('@font-face').find((f) => f.includes('fonts/inter-latin-ext.woff2'));
  console.log(face.match(/unicode-range:([^;]+);/)[1].replace(/\s+/g, ''));
")
# Tous les noms sont gardés : ils portent l'auteur et la licence (OFL, texte dans fonts/OFL.txt).
"$tools/bin/pyftsubset" "$source" --unicodes="$letters" --name-IDs='*' --flavor=woff2 \
  --output-file="$target"
echo "$target : $(wc -c < "$target") octets (paquet : $(wc -c < "$source"))"
