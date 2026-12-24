/**
 * Analytics Domain — agrégations de performance pour le dashboard progression.
 *
 * Entrées : liste d'AnalyticsSet (projection applicative des WorkoutSession).
 * Sorties : volume hebdo, tonnage, e1RM max par exercice, heatmap muscles,
 *           cadence des PR (personal records), évolution temporelle.
 *
 * Pur — aucune dépendance, aucun I/O.
 */

import { sidesOf } from './workout-sets.domain.js';
import { e1rm } from './progression.domain.js';

// ─── Types d'entrée ──────────────────────────────────────────────────────────

export interface AnalyticsSet {
  sessionId: string;
  exerciseId: string;
  muscles: readonly string[];
  reps: number;
  weightKg: number;
  rpe: number;
  performedAt: string; // ISO datetime
}

// ─── Agrégats ────────────────────────────────────────────────────────────────

export interface VolumeBucket {
  isoWeek: string; // "2025-W03"
  tonnageKg: number; // Σ reps × weightKg
  totalSets: number;
  totalReps: number;
}

export interface ExerciseStats {
  exerciseId: string;
  totalSets: number;
  totalReps: number;
  tonnageKg: number;
  bestE1rmKg: number;
  bestE1rmAt: string;
  lastPerformed: string;
}

export interface MuscleShare {
  muscle: string;
  sets: number;
  share: number; // 0..1
}

export interface PersonalRecord {
  exerciseId: string;
  e1rmKg: number;
  weightKg: number;
  reps: number;
  achievedAt: string;
  /** Séance du record (lien « /seances?seance=<id> »). */
  sessionId: string;
}

// ─── Helpers dates ───────────────────────────────────────────────────────────

/**
 * Jour LOCAL « AAAA-MM-JJ » d'un horodatage (les séances sont enregistrées en UTC :
 * `iso.slice(0, 10)` donnerait la veille pour une séance faite entre minuit et 1–2 h
 * en France). Un jour seul (« 2026-01-05 ») est gardé tel quel. '' si illisible.
 */
export function isoLocalDay(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * ISO week label "YYYY-Www" du jour LOCAL de `iso` (une séance du lundi 0 h 30 compte
 * dans sa semaine, pas dans la précédente). Implémentation basée sur jeudi de la semaine.
 */
export function toIsoWeek(iso: string): string {
  const local = isoLocalDay(iso);
  const [y, m, dd] = local.split('-').map(Number) as [number, number, number];
  const d = local ? new Date(Date.UTC(y, m - 1, dd)) : new Date(Number.NaN);
  const day = (d.getUTCDay() + 6) % 7; // lundi=0
  d.setUTCDate(d.getUTCDate() - day + 3); // jeudi de la semaine courante
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const diff = (d.getTime() - firstThursday.getTime()) / 86_400_000;
  const week = 1 + Math.round((diff - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

// ─── Agrégations ─────────────────────────────────────────────────────────────

/**
 * weeklyVolume — tonnage et volume (sets, reps) par semaine ISO.
 */
export function weeklyVolume(sets: readonly AnalyticsSet[]): VolumeBucket[] {
  const buckets = new Map<string, VolumeBucket>();
  for (const s of sets) {
    const key = toIsoWeek(s.performedAt);
    const cur = buckets.get(key) ?? { isoWeek: key, tonnageKg: 0, totalSets: 0, totalReps: 0 };
    cur.tonnageKg += s.reps * s.weightKg * sidesOf(s.exerciseId);
    cur.totalSets += 1;
    cur.totalReps += s.reps;
    buckets.set(key, cur);
  }
  return [...buckets.values()].sort((a, b) => a.isoWeek.localeCompare(b.isoWeek));
}

/**
 * perExerciseStats — stats par exercice (total, tonnage, meilleur e1RM).
 */
export function perExerciseStats(sets: readonly AnalyticsSet[]): ExerciseStats[] {
  const byEx = new Map<string, ExerciseStats>();
  for (const s of sets) {
    const est = e1rm(s.weightKg, s.reps);
    const cur = byEx.get(s.exerciseId) ?? {
      exerciseId: s.exerciseId,
      totalSets: 0,
      totalReps: 0,
      tonnageKg: 0,
      bestE1rmKg: 0,
      bestE1rmAt: s.performedAt,
      lastPerformed: s.performedAt,
    };
    cur.totalSets += 1;
    cur.totalReps += s.reps;
    cur.tonnageKg += s.reps * s.weightKg * sidesOf(s.exerciseId);
    if (est > cur.bestE1rmKg) {
      cur.bestE1rmKg = est;
      cur.bestE1rmAt = s.performedAt;
    }
    if (s.performedAt > cur.lastPerformed) cur.lastPerformed = s.performedAt;
    byEx.set(s.exerciseId, cur);
  }
  return [...byEx.values()].sort((a, b) => b.tonnageKg - a.tonnageKg);
}

/**
 * muscleDistribution — répartition par groupe musculaire (onglet Muscles).
 * Comme la carte des muscles (regionWeights) : une série compte 1 pour le muscle
 * principal (muscles[0]) et 0,5 pour chaque secondaire ; `share` = part du total.
 */
export function muscleDistribution(sets: readonly AnalyticsSet[]): MuscleShare[] {
  const counts = new Map<string, number>();
  let total = 0;
  for (const s of sets) {
    s.muscles.forEach((m, i) => {
      const w = i === 0 ? 1 : 0.5;
      counts.set(m, (counts.get(m) ?? 0) + w);
      total += w;
    });
  }
  if (total === 0) return [];
  return [...counts.entries()]
    .map(([muscle, sets]) => ({ muscle, sets, share: sets / total }))
    .sort((a, b) => b.sets - a.sets);
}

/**
 * detectPRs — nouveaux records personnels par exercice (e1RM strictement croissant), le
 * meilleur de chaque séance : une montée en charge (80, 90, 100 kg) ne fait qu'un record.
 */
export function detectPRs(sets: readonly AnalyticsSet[]): PersonalRecord[] {
  const ordered = [...sets].sort((a, b) => a.performedAt.localeCompare(b.performedAt));
  const best = new Map<string, number>();
  /** Rang, dans `prs`, du dernier record de chaque exercice. */
  const lastOf = new Map<string, number>();
  const prs: PersonalRecord[] = [];
  for (const s of ordered) {
    const est = e1rm(s.weightKg, s.reps);
    if (est <= (best.get(s.exerciseId) ?? 0)) continue;
    best.set(s.exerciseId, est);
    const pr: PersonalRecord = {
      exerciseId: s.exerciseId,
      e1rmKg: Math.round(est * 10) / 10,
      weightKg: s.weightKg,
      reps: s.reps,
      achievedAt: s.performedAt,
      sessionId: s.sessionId,
    };
    const last = lastOf.get(s.exerciseId);
    if (last !== undefined && prs[last]!.sessionId === s.sessionId) prs[last] = pr;
    else lastOf.set(s.exerciseId, prs.push(pr) - 1);
  }
  return prs;
}

/** Semaines depuis la toute première séance, celle en cours comprise (au plus `max`). */
export function weeksSinceFirst(sets: readonly AnalyticsSet[], max: number): number {
  let first = Infinity;
  for (const s of sets) first = Math.min(first, Date.parse(s.performedAt) || Infinity);
  const monday = (d: Date): number =>
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  if (!Number.isFinite(first)) return max;
  const weeks = (monday(new Date()) - monday(new Date(first))) / (7 * 86_400_000) + 1;
  return Math.max(1, Math.min(max, weeks));
}

/**
 * consistencyScore — % de semaines avec au moins 1 séance sur les N dernières.
 */
export function consistencyScore(sets: readonly AnalyticsSet[], weeks: number = 8): number {
  if (weeks <= 0 || sets.length === 0) return 0;
  const active = new Set(sets.map((s) => toIsoWeek(s.performedAt)));
  const now = new Date();
  let hits = 0;
  for (let i = 0; i < weeks; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i * 7); // jours locaux : pas de glissement au changement d'heure
    if (active.has(toIsoWeek(d.toISOString()))) hits += 1;
  }
  return Math.round((hits / weeks) * 100);
}
