/**
 * Noms que Kinetic donne lui-même à ses séances et à ses découpages.
 *
 * Ils sont en français depuis la 10.22. L'anglais des salles d'avant (« Push A ») reste écrit chez
 * ceux qui s'en sont servis : dans les séances enregistrées, qui gardent leur nom ; dans les
 * modèles et le programme suivi, montrés sous leur nom d'aujourd'hui sans être réécrits.
 */
const TODAY: Readonly<Record<string, string>> = {
  Push: 'Poussée',
  Pull: 'Tirage',
  Legs: 'Jambes',
  Upper: 'Haut du corps',
  'Full Body': 'Tout le corps',
  'Push Pull Legs': 'Poussée\u00a0/ Tirage\u00a0/ Jambes',
  'Bro Split': 'Un muscle par jour',
};
/** Au caractère près : « Push pecs » ou « push a », tapés par quelqu'un, sont les siens. */
const GIVEN =
  /^(?:(?:Push|Pull|Legs)(?= [AB]$)|Upper(?= A$)|Full Body(?=$| [ABC]$)|Push Pull Legs(?=$| —)|Bro Split$)/;

/** Ce que l'app ajoute à un nom : modèle copié ou reçu, séance refaite. */
const ADDED = /(?: \((?:copie|partagé|reprise)[ \d]*\))+$/;

/** « Push B » → « Poussée B ». Tout nom que l'app n'a pas donné revient tel quel. */
export function frenchSessionName(name: string): string {
  const base = name.replace(ADDED, '');
  return base.replace(GIVEN, (old) => TODAY[old]!) + name.slice(base.length);
}

/** Nom de modèle tapé par quelqu'un : gardé, même si c'est, exprès, un ancien nom de l'app. */
export function chosenName(name: string): { name: string; nameChosen?: boolean } {
  return frenchSessionName(name) === name ? { name } : { name, nameChosen: true };
}

/** Programme enregistré : son nom et ceux de ses séances, en français. */
export function withFrenchNames<T extends { name?: string; schedule?: { focus: string }[] }>(
  program: T,
): T {
  const { name, schedule } = program;
  return {
    ...program,
    ...(name && { name: frenchSessionName(name) }),
    ...(schedule && {
      schedule: schedule.map((d) => ({ ...d, focus: frenchSessionName(d.focus) })),
    }),
  };
}

/** Noms successifs d'un même type de séance → celui des filtres déjà enregistrés sur l'appareil. */
const SAME_TYPE: readonly (readonly [RegExp, string])[] = [
  [/^poussée(?= [ab]$| · )/, 'push'],
  [/^tirage(?= [ab]$| · )/, 'pull'],
  [/^tout le corps(?=$| [abc]$| · )/, 'full body'],
  [/^legs(?= [ab]$)/, 'jambes'],
  [/^upper(?= a$)/, 'haut du corps'],
];

/** Pour ranger l'historique, en minuscules : « poussée a » et « push a » sont la même séance. */
export function sessionTypeName(lower: string): string {
  const base = lower.replace(ADDED, '');
  return (
    SAME_TYPE.reduce((name, [from, to]) => name.replace(from, to), base) + lower.slice(base.length)
  );
}
