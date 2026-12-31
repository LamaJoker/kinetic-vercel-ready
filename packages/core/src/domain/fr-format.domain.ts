/**
 * Dates et nombres en français, avec formateurs réutilisés. Toute date montrée passe par ici
 * (vérifié par tests/domain/fr-format.test.ts) : écrite partout pareil, « 1er janvier » compris.
 *
 * `toLocaleDateString('fr-FR', …)` et `toLocaleString('fr-FR', …)` reconstruisent leur
 * formateur à chaque appel : l'essentiel du coût, sensible sur une liste (Mensurations
 * appelait la date plus de cent fois à l'ouverture).
 */

const numbers = new Map<string, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();

/** Équivalent de `n.toLocaleString('fr-FR', options)`. */
export function frNumber(n: number, options?: Intl.NumberFormatOptions): string {
  const key = JSON.stringify(options ?? {});
  let format = numbers.get(key);
  if (!format) numbers.set(key, (format = new Intl.NumberFormat('fr-FR', options)));
  return format.format(n);
}

/**
 * Équivalent de `d.toLocaleDateString('fr-FR', options)`, sauf le premier du mois : « 1er mai »,
 * que les navigateurs écrivent « 1 mai ». Le décalage horaire fait partie de la clé : un
 * formateur garde le fuseau de sa création, faux après un voyage app ouverte.
 */
export function frDate(d: Date, options?: Intl.DateTimeFormatOptions): string {
  if (Number.isNaN(d.getTime())) return 'Invalid Date';
  const key = `${d.getTimezoneOffset()}${JSON.stringify(options ?? {})}`;
  let format = dates.get(key);
  if (!format) dates.set(key, (format = new Intl.DateTimeFormat('fr-FR', options)));
  return format.format(d).replace(/(^|\s)1(?=\s|$)/, '$&er');
}

/** « 3 nov. », « 1er mai » ; avec `now`, l'année si ce n'est pas la sienne (« 3 nov. 2025 »). */
export function frShortDate(d: Date, now?: Date): string {
  const year = now && d.getFullYear() !== now.getFullYear() ? ('numeric' as const) : undefined;
  return frDate(d, { day: 'numeric', month: 'short', ...(year && { year }) });
}
