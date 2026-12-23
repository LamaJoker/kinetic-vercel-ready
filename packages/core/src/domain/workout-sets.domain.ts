/**
 * Séries d'une séance : échauffement ou travail, « la dernière fois » et
 * montée d'échauffement. Pur, zéro I/O.
 *
 * Une série sans `kind` est une série de travail : les séances stockées avant
 * l'apparition du champ restent valables telles quelles (stockage, import,
 * export, synchro). Les échauffements sont exclus de tout ce qui mesure la
 * performance (tonnage, records, e1RM, statistiques, succès, progression).
 */
import { calculatePlates } from './plate-calculator.domain.js';

export type SetKind = 'work' | 'warmup' | IntensityKind;

/**
 * Techniques d'intensification notées sur la série : dégressive (charge baissée
 * sans repos) et rest-pause (mini-séries à la même charge après 15-20 s). Ce sont
 * des séries de travail (volume, tonnage, records) mais jamais une référence de
 * progression : des mini-séries de 3-4 reps ne sont pas des séries ratées.
 */
export type IntensityKind = 'drop' | 'rest-pause';

export const INTENSITY_KINDS: readonly IntensityKind[] = ['drop', 'rest-pause'];

const INTENSITY_LABELS: Record<IntensityKind, string> = {
  drop: 'Dégressive',
  'rest-pause': 'Rest-pause',
};

export interface KindedSet {
  kind?: SetKind | (string & {}) | undefined;
}

export interface LoadedSet extends KindedSet {
  weightKg: number;
  reps: number;
}

export function isWarmupSet(set: KindedSet): boolean {
  return set.kind === 'warmup';
}

/** Série dégressive ou rest-pause (voir `IntensityKind`). */
export function isIntensitySet(set: KindedSet): boolean {
  return set.kind === 'drop' || set.kind === 'rest-pause';
}

/** Type d'intensification de la série, ou null. */
export function intensityKindOf(set: KindedSet): IntensityKind | null {
  return isIntensitySet(set) ? (set.kind as IntensityKind) : null;
}

/** « Dégressive », « Rest-pause » ; vide pour une série normale. */
export function intensityLabel(kind: string | null | undefined): string {
  return kind === 'drop' || kind === 'rest-pause' ? INTENSITY_LABELS[kind] : '';
}

/** Cycle de saisie : aucune → dégressive → rest-pause → aucune. */
export function nextIntensityKind(kind: IntensityKind | null | undefined): IntensityKind | null {
  if (kind === 'drop') return 'rest-pause';
  if (kind === 'rest-pause') return null;
  return 'drop';
}

/** Série mesurée en durée et/ou distance (gainage, farmer walk, cardio). */
export interface TimedFields {
  /** Durée (s), séries chronométrées. */
  durationSec?: number | undefined;
  /** Distance (m), séries de distance. */
  distanceM?: number | undefined;
}

/**
 * Série chronométrée ou de distance : `reps` vaut 0 et la charge est facultative.
 * Exclue de tout ce qui se calcule en reps × kg (tonnage, e1RM, records de charge).
 */
export function isTimedSet(set: TimedFields): boolean {
  return Number(set.durationSec) > 0 || Number(set.distanceM) > 0;
}

/** « 0:45 », « 1:30 », « 25:00 », « 1:02:05 ». */
export function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** « 400 m », « 2,5 km » (virgule à la française). */
export function formatDistance(m: number): string {
  const v = Math.max(0, Number(m) || 0);
  if (v >= 1000) return `${String(Math.round(v / 10) / 100).replace('.', ',')} km`;
  return `${String(Math.round(v * 10) / 10).replace('.', ',')} m`;
}

/** Séries de travail seulement (sans les échauffements). */
export function workSetsOf<T extends KindedSet>(sets: readonly T[]): T[] {
  return sets.filter((s) => !isWarmupSet(s));
}

export function warmupSetsOf<T extends KindedSet>(sets: readonly T[]): T[] {
  return sets.filter(isWarmupSet);
}

/** Séries de TOUTES les entrées de l'exercice dans la séance (exercice ajouté deux fois, superset). */
export function entrySetsOf<S>(
  session: { entries: ReadonlyArray<{ exerciseId: string; sets: readonly S[] }> },
  exerciseId: string,
): S[] {
  return session.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets);
}

interface SessionLike<S> {
  id: string;
  startedAt: string;
  entries: ReadonlyArray<{ exerciseId: string; sets: readonly S[] }>;
  /** Séance faite en version allégée (« Forme basse » : −10 % de charge). */
  lightened?: boolean | undefined;
}

export interface LastPerformance<S> {
  sessionId: string;
  startedAt: string;
  /** Séries de travail, dans l'ordre. */
  sets: S[];
}

/**
 * Dernière séance (la plus récente par date de début) où l'exercice a eu au
 * moins une série de travail. `excludeSessionId` : la séance en cours.
 */
export function lastPerformance<S extends KindedSet>(
  sessions: ReadonlyArray<SessionLike<S>>,
  exerciseId: string,
  excludeSessionId?: string | null,
): LastPerformance<S> | null {
  let best: LastPerformance<S> | null = null;
  let bestMs = -Infinity;
  for (const s of sessions) {
    if (s.id === excludeSessionId) continue;
    const ms = Date.parse(s.startedAt);
    if (!Number.isFinite(ms) || ms <= bestMs) continue;
    const entry = s.entries.find((e) => e.exerciseId === exerciseId);
    const sets = entry ? workSetsOf(entry.sets) : [];
    if (sets.length === 0) continue;
    best = { sessionId: s.id, startedAt: s.startedAt, sets };
    bestMs = ms;
  }
  return best;
}

/**
 * Performance de référence pour les cibles de charge : la dernière séance NON
 * allégée où l'exercice a été fait, sinon la dernière tout court. Ainsi deux
 * jours de « Forme basse » d'affilée ne cumulent pas la baisse (−10 % puis
 * encore −10 %), et la séance normale suivante repart de la charge pleine.
 */
export function referencePerformance<S extends KindedSet>(
  sessions: ReadonlyArray<SessionLike<S>>,
  exerciseId: string,
  excludeSessionId?: string | null,
): LastPerformance<S> | null {
  const full = lastPerformance(
    sessions.filter((s) => s.lightened !== true),
    exerciseId,
    excludeSessionId,
  );
  return full ?? lastPerformance(sessions, exerciseId, excludeSessionId);
}

/** Dernière fois et référence (non allégée) d'un exercice, dans un sous-ensemble de séances. */
export interface LastAndReference<S> {
  last: LastPerformance<S>;
  /** Dernière séance NON allégée ; null si toutes l'étaient (cf. referencePerformance). */
  ref: LastPerformance<S> | null;
}

/**
 * « Dernière fois » de CHAQUE exercice parmi les séances retenues par `keep`, en
 * une seule passe (chaque séance lue une fois, quel que soit le nombre d'exercices).
 * Sert à préférer les séances du même modèle : le skull crusher du Push ne reprend
 * pas celui d'Épaules-bras. Mêmes règles que lastPerformance / referencePerformance :
 * la plus récente par date de début, à égalité la première rencontrée ; les séries
 * de l'exercice réparties sur plusieurs entrées d'une séance sont réunies.
 */
export function lastPerformanceIndex<S extends KindedSet>(
  sessions: ReadonlyArray<SessionLike<S>>,
  keep: (session: SessionLike<S>) => boolean,
): Map<string, LastAndReference<S>> {
  const out = new Map<string, LastAndReference<S>>();
  const lastMs = new Map<string, number>();
  const refMs = new Map<string, number>();
  for (const s of sessions) {
    if (!keep(s)) continue;
    const ms = Date.parse(s.startedAt);
    if (!Number.isFinite(ms)) continue;
    const byExercise = new Map<string, S[]>();
    for (const e of s.entries) {
      const list = byExercise.get(e.exerciseId);
      if (list) list.push(...e.sets);
      else byExercise.set(e.exerciseId, [...e.sets]);
    }
    for (const [exerciseId, all] of byExercise) {
      const sets = workSetsOf(all);
      if (sets.length === 0) continue;
      const perf = { sessionId: s.id, startedAt: s.startedAt, sets };
      const cur = out.get(exerciseId);
      if (!cur || ms > (lastMs.get(exerciseId) ?? -Infinity)) {
        out.set(exerciseId, { last: perf, ref: cur?.ref ?? null });
        lastMs.set(exerciseId, ms);
      }
      if (s.lightened !== true && ms > (refMs.get(exerciseId) ?? -Infinity)) {
        out.get(exerciseId)!.ref = perf;
        refMs.set(exerciseId, ms);
      }
    }
  }
  return out;
}

/**
 * « 42,5×8 » (charge à la française, sans unité) ; « 8 reps » au poids du corps.
 * Série chronométrée : « 1:30 », « 20×1:30 » (lestée), « 400 m en 1:45 », « 40×30 m ».
 */
export function formatSetShort(set: LoadedSet & TimedFields): string {
  const kg = Math.round((Number(set.weightKg) || 0) * 100) / 100;
  const load = String(kg).replace('.', ',');
  if (isTimedSet(set)) {
    const dist = Number(set.distanceM) > 0 ? formatDistance(Number(set.distanceM)) : '';
    const dur = Number(set.durationSec) > 0 ? formatDuration(Number(set.durationSec)) : '';
    const core = dist && dur ? `${dist} en ${dur}` : dist || dur;
    return kg > 0 ? `${load}×${core}` : core;
  }
  if (kg <= 0) return `${set.reps} reps`;
  return `${load}×${set.reps}`;
}

/** « 40×8 · 42,5×8 · 42,5×7 ». */
export function formatSetsShort(sets: readonly (LoadedSet & TimedFields)[]): string {
  return sets.map(formatSetShort).join(' · ');
}

/** Série de la dernière fois qui correspond à la n-ième série de travail (la dernière au-delà). */
export function matchingLastSet<S>(lastSets: readonly S[], workIndex: number): S | null {
  if (lastSets.length === 0) return null;
  return lastSets[Math.max(0, Math.min(workIndex, lastSets.length - 1))] ?? null;
}

export interface WarmupInput {
  /** Charge de travail prévue (kg). */
  workKg: number;
  /** Exercice à la barre : on commence barre seule et on arrondit aux disques. */
  barbell: boolean;
  barKg?: number;
  /** Disques disponibles (réglages du calculateur de disques). */
  plates?: readonly number[];
  /** Pas de charge des exercices sans barre (haltères, machine…). */
  incrementKg?: number;
}

/** Montée classique : barre seule ×10 puis 40 % ×8, 60 % ×5, 80 % ×3. */
const BAR_STEPS: ReadonlyArray<readonly [number, number]> = [
  [0.4, 8],
  [0.6, 5],
  [0.8, 3],
];
/** Sans barre : 40 % ×10, 60 % ×6, 80 % ×3. */
const FREE_STEPS: ReadonlyArray<readonly [number, number]> = [
  [0.4, 10],
  [0.6, 6],
  [0.8, 3],
];

/**
 * Séries d'échauffement pour une charge de travail : charges arrondies vers le
 * bas à ce qu'on peut réellement charger, strictement croissantes et sous la
 * charge de travail. Vide si la charge de travail est trop légère.
 */
export function warmupRamp(input: WarmupInput): Array<{ weightKg: number; reps: number }> {
  const work = Number(input.workKg);
  if (!Number.isFinite(work) || work <= 0) return [];
  const out: Array<{ weightKg: number; reps: number }> = [];
  const push = (weightKg: number, reps: number): void => {
    const prev = out.at(-1)?.weightKg ?? 0;
    if (weightKg > prev && weightKg < work) out.push({ weightKg, reps });
  };

  if (input.barbell) {
    const bar = input.barKg && input.barKg > 0 ? input.barKg : 20;
    if (work <= bar) return [];
    push(bar, 10);
    for (const [pct, reps] of BAR_STEPS) {
      const r = calculatePlates({
        // Paliers ronds (2,5 kg) : pas de micro-disques pour s'échauffer.
        targetKg: Math.floor((work * pct) / 2.5 + 1e-9) * 2.5,
        barKg: bar,
        ...(input.plates?.length ? { availablePlates: input.plates } : {}),
      });
      push(r.achievedKg, reps);
    }
    return out;
  }

  const inc = input.incrementKg && input.incrementKg > 0 ? input.incrementKg : 2.5;
  for (const [pct, reps] of FREE_STEPS) {
    push(Math.round(Math.floor((work * pct) / inc + 1e-9) * inc * 100) / 100, reps);
  }
  return out;
}

// ─── Un côté à la fois (unilatéral) ────────────────────────────────────────
// Faire un exercice d'un bras n'est pas comparable à le faire des deux : la version
// unilatérale est une variante, avec son propre identifiant, donc son historique, ses
// records et sa montée en charge. Ses reps sont notées PAR CÔTÉ ; le volume compte les deux.

const ONE_SIDE = '__uni';

export function isOneSided(exerciseId: string): boolean {
  return exerciseId.endsWith(ONE_SIDE);
}

/** L'exercice fait des deux côtés en même temps (lui-même s'il l'est déjà). */
export function bothSidesId(exerciseId: string): string {
  return isOneSided(exerciseId) ? exerciseId.slice(0, -ONE_SIDE.length) : exerciseId;
}

/** L'autre façon de faire l'exercice : un côté à la fois ↔ les deux. */
export function otherSidesId(exerciseId: string): string {
  return isOneSided(exerciseId) ? bothSidesId(exerciseId) : exerciseId + ONE_SIDE;
}

/** Côtés travaillés par une série : le volume d'une série unilatérale compte double. */
export function sidesOf(exerciseId: string): number {
  return isOneSided(exerciseId) ? 2 : 1;
}
