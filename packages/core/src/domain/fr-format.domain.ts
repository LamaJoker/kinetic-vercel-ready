/**
 * Dates et nombres en français, avec formateurs réutilisés.
 *
 * `toLocaleDateString('fr-FR', …)` et `toLocaleString('fr-FR', …)` reconstruisent leur
 * formateur à chaque appel : l'essentiel du coût, sensible sur une liste (Mensurations
 * appelait la date plus de cent fois à l'ouverture). Même texte, à l'octet près.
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
 * Équivalent de `d.toLocaleDateString('fr-FR', options)`. Le décalage horaire fait partie de
 * la clé : un formateur garde le fuseau de sa création, faux après un voyage app ouverte.
 */
export function frDate(d: Date, options?: Intl.DateTimeFormatOptions): string {
  if (Number.isNaN(d.getTime())) return 'Invalid Date';
  const key = `${d.getTimezoneOffset()}${JSON.stringify(options ?? {})}`;
  let format = dates.get(key);
  if (!format) dates.set(key, (format = new Intl.DateTimeFormat('fr-FR', options)));
  return format.format(d);
}
