/**
 * Routine du jour (Récupération) : modification des tâches et régularité.
 *
 * Les tâches par défaut ne sont jamais réécrites : leurs modifications (titre, icône, XP,
 * priorité) sont des surcouches rangées par id, chacune datée (`at`). Une surcouche sans
 * champ remet la tâche d'origine ; elle reste stockée pour que la remise à zéro gagne aussi
 * sur les autres appareils (fusion « la plus récente gagne » par id).
 *
 * Domaine pur : pas d'I/O.
 */

export type RoutinePriority = 'high' | 'med' | 'low';

/** Champs modifiables d'une tâche de la routine. */
export interface RoutineTaskFields {
  title: string;
  icon: string;
  xp: number;
  priority: RoutinePriority;
}

/** Surcouche d'une tâche par défaut : champs changés, et date de la modification (ISO). */
export interface RoutineTaskEdit {
  title?: string;
  icon?: string;
  xp?: number;
  priority?: RoutinePriority;
  at: string;
}

export const ROUTINE_TITLE_MAX = 60;
export const ROUTINE_ICON_MAX = 4;
export const ROUTINE_XP_MIN = 10;
export const ROUTINE_XP_MAX = 200;

const PRIORITIES: readonly RoutinePriority[] = ['high', 'med', 'low'];

function isPriority(v: unknown): v is RoutinePriority {
  return typeof v === 'string' && (PRIORITIES as readonly string[]).includes(v);
}

/** XP borné à [10, 200], arrondi ; null si ce n'est pas un nombre. */
export function clampRoutineXp(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.max(ROUTINE_XP_MIN, Math.min(ROUTINE_XP_MAX, Math.round(n)));
}

/** Titre nettoyé (espaces resserrés, 60 caractères) ; '' s'il est vide. */
export function cleanRoutineTitle(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, ROUTINE_TITLE_MAX).trim();
}

/** Icône : 4 unités de code au plus (un emoji composé tient), espaces retirés. */
export function cleanRoutineIcon(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, ROUTINE_ICON_MAX);
}

function sanitizeEdit(raw: unknown): RoutineTaskEdit | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r['at'] !== 'string' || Number.isNaN(Date.parse(r['at']))) return null;
  const out: RoutineTaskEdit = { at: r['at'] };
  const title = cleanRoutineTitle(r['title']);
  if (title) out.title = title;
  if (typeof r['icon'] === 'string') out.icon = cleanRoutineIcon(r['icon']);
  const xp = clampRoutineXp(r['xp']);
  if (xp !== null) out.xp = xp;
  if (isPriority(r['priority'])) out.priority = r['priority'];
  return out;
}

/** Surcouches lues du stockage : entrées invalides écartées, champs nettoyés. */
export function sanitizeRoutineTaskEdits(raw: unknown): Record<string, RoutineTaskEdit> {
  const out: Record<string, RoutineTaskEdit> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || id.length > 80) continue;
    const edit = sanitizeEdit(value);
    if (edit) out[id] = edit;
  }
  return out;
}

/**
 * Tâche d'origine avec sa surcouche. `titleLocked` : tâche cochée automatiquement (pas,
 * sommeil…) dont le titre décrit le déclencheur ; il n'est jamais remplacé.
 */
export function applyRoutineTaskEdit<T extends RoutineTaskFields>(
  base: T,
  edit: RoutineTaskEdit | undefined,
  titleLocked = false,
): T {
  if (!edit) return base;
  return {
    ...base,
    title: !titleLocked && edit.title ? edit.title : base.title,
    icon: edit.icon !== undefined ? edit.icon : base.icon,
    xp: edit.xp ?? base.xp,
    priority: edit.priority ?? base.priority,
  };
}

/**
 * Surcouche décrivant `next` par rapport à la tâche d'origine : seuls les champs qui
 * diffèrent. Sans différence, une surcouche vide (remise à l'origine).
 */
export function routineTaskEdit(
  base: RoutineTaskFields,
  next: Partial<RoutineTaskFields>,
  at: string,
  titleLocked = false,
): RoutineTaskEdit {
  const out: RoutineTaskEdit = { at };
  const title = cleanRoutineTitle(next.title);
  if (!titleLocked && title && title !== base.title) out.title = title;
  if (next.icon !== undefined) {
    const icon = cleanRoutineIcon(next.icon);
    if (icon !== base.icon) out.icon = icon;
  }
  const xp = clampRoutineXp(next.xp);
  if (xp !== null && xp !== base.xp) out.xp = xp;
  if (isPriority(next.priority) && next.priority !== base.priority) out.priority = next.priority;
  return out;
}

/** Vrai si la surcouche change au moins un champ. */
export function routineEditChanges(edit: RoutineTaskEdit | undefined): boolean {
  return (
    !!edit &&
    (edit.title !== undefined ||
      edit.icon !== undefined ||
      edit.xp !== undefined ||
      edit.priority !== undefined)
  );
}

export interface RoutineRegularity {
  id: string;
  /** Jours où la tâche a été cochée. */
  done: number;
  /** Jours de la période. */
  days: number;
  /** Part des jours (0 à 100, arrondie). */
  pct: number;
}

/**
 * Régularité de chaque tâche sur une période : jours cochés sur jours comptés. Ordre des
 * tâches conservé ; un id coché plusieurs fois le même jour ne compte qu'une fois.
 */
export function routineRegularity(
  days: ReadonlyArray<{ doneIds: readonly string[] }>,
  taskIds: readonly string[],
): RoutineRegularity[] {
  const n = days.length;
  return taskIds.map((id) => {
    const done = days.reduce((acc, d) => acc + (new Set(d.doneIds).has(id) ? 1 : 0), 0);
    return { id, done, days: n, pct: n === 0 ? 0 : Math.round((done / n) * 100) };
  });
}
