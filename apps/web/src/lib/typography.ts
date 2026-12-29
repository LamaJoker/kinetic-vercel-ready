/**
 * Espaces insécables du français : « : », « ? », « % » ou « kg » ne commencent jamais une
 * ligne, et un guillemet ouvrant ou un « × » n'en termine jamais une ; la lettre d'une séance
 * (« Haut du corps A ») non plus, et « en étirement » ou « P 41 » (protéines) reste entier. Même
 * largeur qu'une espace ordinaire : seul l'endroit où la ligne se coupe change.
 *
 * Appliqué aux textes calculés (x-text) et, au build, aux textes fixes des pages.
 */
const UNIT = '(?:[km]?g|kcal|[ckm]?m|m?[lL]|min|m?s|[hjtW]|reps?|XP|bpm)(?![a-zÀ-ÿ])';
const GLUE_RE = new RegExp(
  `([«×≈±≥≤<]|\\d(?= (?:×|${UNIT}))|\\b[DGLP](?= \\d)) | (?=[:;!?»%€]|· [DGLP] \\d|[ABC](?![\\wÀ-ÿ'’-])|étirement|contraction)`,
  'g',
);

export const glueSpaces = (text: string): string => text.replace(GLUE_RE, '$1\u00a0');
