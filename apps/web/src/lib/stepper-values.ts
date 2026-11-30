/**
 * Valeurs des boutons − / + de la saisie de série (charge, reps, RPE).
 *
 * Le champ lié peut contenir un nombre, une chaîne vide (champ effacé) ou une
 * saisie à la française (« 82,5 ») : `Number('82,5')` vaut NaN, ce qui faisait
 * repartir la charge de 0 au lieu de 82,5. Tout passe donc par `readDecimal`.
 */

/** Lit un nombre saisi (virgule ou point) ; vide → `empty`, illisible → NaN. */
export function readDecimal(value: unknown, empty = Number.NaN): number {
  if (typeof value === 'number') return value;
  if (value == null) return empty;
  const text = String(value).trim().replace(/\s/g, '').replace(',', '.');
  if (text === '') return empty;
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : Number.NaN;
}

/** Pas de charge de l'exercice (défaut 2,5 kg si absent, nul ou illisible). */
export function weightStep(incrementKg: unknown): number {
  const inc = readDecimal(incrementKg);
  return Number.isFinite(inc) && inc > 0 ? inc : 2.5;
}

/** Charge après `delta` pas : jamais négative, arrondie au quart de kilo. */
export function stepWeight(current: unknown, delta: number, incrementKg?: unknown): number {
  const cur = readDecimal(current, 0);
  const base = Number.isFinite(cur) && cur > 0 ? cur : 0;
  const next = Math.max(0, base + delta * weightStep(incrementKg));
  return Math.round(next * 4) / 4;
}

/** Reps après `delta` : entier, au moins 1. */
export function stepReps(current: unknown, delta: number): number {
  const cur = readDecimal(current, 0);
  const base = Number.isFinite(cur) && cur > 0 ? Math.round(cur) : 0;
  return Math.max(1, base + delta);
}

export const RPE_MIN = 6;
export const RPE_MAX = 10;
/** RPE de départ quand le champ est vide ou illisible. */
export const RPE_DEFAULT = 8;

/** RPE après `delta` : demi-points, borné à 6–10 (champ vide : part de 8). */
export function stepRpe(current: unknown, delta: number): number {
  const cur = readDecimal(current);
  const base = Number.isFinite(cur) && cur > 0 ? cur : RPE_DEFAULT;
  const next = Math.round((base + delta) * 2) / 2;
  return Math.max(RPE_MIN, Math.min(RPE_MAX, next));
}
