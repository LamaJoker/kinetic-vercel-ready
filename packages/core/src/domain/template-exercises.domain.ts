/**
 * Exercices « de mes modèles » : dans les écrans d'historique (courbe de force,
 * records, objectifs, progression d'un exercice), les exercices présents dans au
 * moins un modèle de séance passent en tête, et une liste peut se limiter à eux.
 * Pur, zéro I/O.
 *
 * Règles communes :
 *  - l'ordre de chaque groupe reste celui de l'écran (partition stable) ;
 *  - pas de groupe ni d'intertitre vide : si aucun élément n'est dans les modèles
 *    (ou si tous le sont), la liste reste telle quelle, sans groupe.
 */

export interface TemplateWithExercisesLike {
  exercises?: readonly { exerciseId?: unknown }[] | null | undefined;
}

/** Groupe d'une liste ou d'un <select> (« Dans mes modèles », « Autres exercices »). */
export interface ExerciseSection<T> {
  /** Intertitre / libellé d'<optgroup> ; '' = pas d'intertitre. */
  label: string;
  items: T[];
}

/** Filtre d'une liste d'historique : exercices de mes modèles, ou tous. */
export type TemplateScope = 'templates' | 'all';

export const IN_TEMPLATES_LABEL = 'Dans mes modèles';
export const OTHER_EXERCISES_LABEL = 'Autres exercices';

/** Identifiants des exercices présents dans au moins un modèle (entrées invalides ignorées). */
export function templateExerciseIds(
  templates: readonly TemplateWithExercisesLike[] | null | undefined,
): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(templates)) return ids;
  for (const t of templates) {
    if (!t || !Array.isArray(t.exercises)) continue;
    for (const ex of t.exercises) {
      const id = ex?.exerciseId;
      if (typeof id === 'string' && id !== '') ids.add(id);
    }
  }
  return ids;
}

/** Partition stable : éléments des modèles d'abord, les autres ensuite, chacun dans son ordre. */
export function partitionByTemplates<T>(
  items: readonly T[],
  ids: ReadonlySet<string>,
  idOf: (item: T) => string,
): { inTemplates: T[]; others: T[] } {
  const inTemplates: T[] = [];
  const others: T[] = [];
  for (const item of items) (ids.has(idOf(item)) ? inTemplates : others).push(item);
  return { inTemplates, others };
}

/** Vrai si la liste mélange exercices des modèles et autres (groupes et filtre utiles). */
export function hasTemplateSplit<T>(
  items: readonly T[],
  ids: ReadonlySet<string>,
  idOf: (item: T) => string,
): boolean {
  let inside = false;
  let outside = false;
  for (const item of items) {
    if (ids.has(idOf(item))) inside = true;
    else outside = true;
    if (inside && outside) return true;
  }
  return false;
}

/**
 * Options d'un <select> : `groups` (<optgroup>) quand la liste mélange les deux
 * sortes d'exercices, sinon `flat` = la liste telle quelle (comportement d'avant).
 * Exactement un des deux est non vide (sauf liste vide).
 */
export function templateOptionGroups<T>(
  items: readonly T[],
  ids: ReadonlySet<string>,
  idOf: (item: T) => string,
): { groups: ExerciseSection<T>[]; flat: T[] } {
  const { inTemplates, others } = partitionByTemplates(items, ids, idOf);
  if (inTemplates.length === 0 || others.length === 0) return { groups: [], flat: [...items] };
  return {
    groups: [
      { label: IN_TEMPLATES_LABEL, items: inTemplates },
      { label: OTHER_EXERCISES_LABEL, items: others },
    ],
    flat: [],
  };
}

/**
 * Sections d'une liste filtrable :
 *  - « Mes modèles » → les seuls exercices des modèles, sans intertitre (le filtre le dit) ;
 *  - « Tous » → deux sections avec intertitre quand la liste mélange les deux sortes,
 *    sinon une seule section sans intertitre.
 * Sections vides omises.
 */
export function templateSections<T>(
  items: readonly T[],
  ids: ReadonlySet<string>,
  idOf: (item: T) => string,
  scope: TemplateScope,
): ExerciseSection<T>[] {
  const { inTemplates, others } = partitionByTemplates(items, ids, idOf);
  if (scope === 'templates') return inTemplates.length ? [{ label: '', items: inTemplates }] : [];
  if (inTemplates.length === 0 || others.length === 0) {
    return items.length ? [{ label: '', items: [...items] }] : [];
  }
  return [
    { label: IN_TEMPLATES_LABEL, items: inTemplates },
    { label: OTHER_EXERCISES_LABEL, items: others },
  ];
}

/** Mention d'une liste filtrée sur « Mes modèles » : « 2 exercices masqués · Tout afficher », '' si rien n'est masqué. */
export function hiddenExercisesHint(hidden: number): string {
  if (!(hidden > 0)) return '';
  return hidden === 1
    ? '1 exercice masqué · Tout afficher'
    : `${hidden} exercices masqués · Tout afficher`;
}

/** Valeur mémorisée du filtre (localStorage) : 'templates' | 'all', sinon null. */
export function parseTemplateScope(raw: unknown): TemplateScope | null {
  return raw === 'templates' || raw === 'all' ? raw : null;
}

/**
 * Filtre appliqué : sans mélange (filtre masqué) → « Tous » ; sinon le choix
 * mémorisé, et à défaut « Mes modèles ».
 */
export function effectiveTemplateScope(
  saved: TemplateScope | null,
  splitAvailable: boolean,
): TemplateScope {
  if (!splitAvailable) return 'all';
  return saved ?? 'templates';
}

/** Premier élément des modèles (sélection par défaut d'une courbe), sinon le premier tout court. */
export function firstPreferringTemplates<T>(
  items: readonly T[],
  ids: ReadonlySet<string>,
  idOf: (item: T) => string,
): T | undefined {
  return items.find((item) => ids.has(idOf(item))) ?? items[0];
}
