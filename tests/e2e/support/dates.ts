/**
 * tests/e2e/support/dates.ts — un jour écrit comme l'app l'écrit, avec sa propre règle :
 * « 27 nov. », « 1er déc. », et l'année seulement si ce n'est pas celle en cours.
 *
 * (`toLocaleDateString` écrit « 1 déc. » : un essai qui s'en sert échoue une fois par mois.)
 */
import { frDate } from '../../../packages/core/src/domain/fr-format.domain';

export function dayText(
  iso: string,
  today: string,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return frDate(new Date(y, m - 1, d), {
    ...options,
    day: 'numeric',
    month: 'short',
    ...(iso.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }),
  });
}
