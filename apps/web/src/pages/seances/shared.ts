/**
 * Page Séances — types, constantes et petites fonctions partagés par la page et ses
 * tranches (./*.ts).
 */
import {
  sidesOf,
  frDate,
  frNumber,
  type AdaptationChoix,
  type MuscleCategory,
  STORAGE_KEYS,
  parseExerciseSessionPrefs,
  parseGymModePref,
  parseHistoryPrefs,
  warmupSetsOf,
  workSetsOf,
  parseDeloadStored,
  type DeloadStored,
} from '@kinetic/core';
import {
  type Exercise,
  type SessionExerciseEntry,
  type SetEntry,
  type WorkoutSession,
} from '../../lib/training/types';
import { newId } from '../../ids';
export type Draft = {
  reps: number;
  weightKg: number;
  rpe: number;
  note: string;
  tempo: string;
  /** Exercice chronométré : durée saisie (« 1:30 ») et distance (dans `draftDistUnit`). */
  duration: string;
  distance: string;
};

// Catégorisation par groupe musculaire : muscleCategory (@kinetic/core, exercise-muscles).

export interface ExerciseGroup {
  category: MuscleCategory;
  exercises: Exercise[];
}

export { newId };
export function nowIso(): string {
  return new Date().toISOString();
}

// ─── Objectifs du coach ──────────────────────────────────────────────────────

export type CoachGoal = 'force' | 'hypertrophie' | 'endurance';

export interface GoalPreset {
  label: string;
  short: string; // libellé du contrôle segmenté
  emoji: string;
  targetReps: number;
  targetRpe: number;
  rpeZone: string; // description courte de la zone RPE cible
  science: string; // source/référence courte
}

export const COACH_GOALS: Record<CoachGoal, GoalPreset> = {
  force: {
    label: 'Force',
    short: 'Force',
    emoji: '',
    targetReps: 4,
    targetRpe: 8.5,
    rpeZone: '3–6 reps @ RPE 8–9',
    science: 'Prilepin (1974) · NSCA Strength Guidelines',
  },
  hypertrophie: {
    label: 'Hypertrophie',
    short: 'Hypertrophie',
    emoji: '',
    targetReps: 9,
    targetRpe: 8,
    rpeZone: '8–12 reps @ RPE 7–9',
    science: 'Schoenfeld (2010) · Helms et al. (2018)',
  },
  endurance: {
    label: 'Endurance musculaire',
    short: 'Endurance',
    emoji: '',
    targetReps: 15,
    targetRpe: 7,
    rpeZone: '15–20 reps @ RPE 6–8',
    science: 'ACSM Position Stand (2009)',
  },
};

export function isCoachGoal(value: string | null): value is CoachGoal {
  return value === 'force' || value === 'hypertrophie' || value === 'endurance';
}

/**
 * Lit le coach goal persisté en validant la valeur. Utilisé à l'init du store
 * et factorisable avec setCoachGoal pour garder une seule source de vérité.
 * localStorage peut throw (mode privé iOS, WebView Capacitor restreinte) →
 * try/catch obligatoire avec fallback sur la valeur par défaut.
 */
export function _readCoachGoal(): CoachGoal {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.COACH_GOAL);
    return isCoachGoal(stored) ? stored : 'hypertrophie';
  } catch {
    return 'hypertrophie';
  }
}

/** Choix « Adapter la séance ? » mémorisé pour une séance (coach transversal). */
export interface AdaptChoice {
  sessionId: string;
  choice: AdaptationChoix;
  /** Motif de la proposition : signaux convergents ou forme basse déclarée. */
  from: 'convergence' | 'declaration';
}

export const ADAPT_CHOICES: readonly string[] = [
  'normal',
  'garder',
  'moins_une_serie',
  'moins_de_series',
  'rpe_moins_1',
  'alleger_10',
];
/** Ancien format « Forme basse » (avant le coach transversal) : Appliquer / Garder. */
export const LEGACY_CHOICE: Readonly<Record<string, AdaptationChoix>> = {
  apply: 'alleger_10',
  keep: 'normal',
};

/**
 * Valeur de STORAGE_KEYS.FORM_LIGHTEN relue sans planter : nouveau format, ou ancien
 * `{ sessionId, choice: 'apply' | 'keep' }` (forme basse déclarée : 'apply' → −10 %,
 * 'keep' → séance normale). Null si illisible.
 */
export function parseAdaptChoice(raw: unknown): AdaptChoice | null {
  const v = raw as { sessionId?: unknown; choice?: unknown; from?: unknown } | null;
  if (!v || typeof v !== 'object' || typeof v.sessionId !== 'string') return null;
  const c = String(v.choice);
  const choice = ADAPT_CHOICES.includes(c) ? (c as AdaptationChoix) : LEGACY_CHOICE[c];
  if (!choice) return null;
  return {
    sessionId: v.sessionId,
    choice,
    from: v.from === 'convergence' ? 'convergence' : 'declaration',
  };
}

/** Choix mémorisé sur l'appareil (localStorage indisponible ou illisible : aucun). */
/** Semaine allégée mémorisée (localStorage, comme le choix « Adapter la séance ? »). */
export function readDeloadStored(): DeloadStored {
  try {
    return parseDeloadStored(JSON.parse(localStorage.getItem(STORAGE_KEYS.DELOAD_WEEK) ?? 'null'));
  } catch {
    return {};
  }
}

export function writeDeloadStored(value: DeloadStored): void {
  try {
    localStorage.setItem(STORAGE_KEYS.DELOAD_WEEK, JSON.stringify(value));
  } catch {
    /* gardé pour cette visite seulement */
  }
}

export function readAdaptChoice(): AdaptChoice | null {
  try {
    return parseAdaptChoice(JSON.parse(localStorage.getItem(STORAGE_KEYS.FORM_LIGHTEN) ?? 'null'));
  } catch {
    return null;
  }
}

/** Étiquette du nombre de séries sous le nom de l'exercice (séance adaptée). */
export const ADAPT_TAGS: Readonly<Record<AdaptationChoix, string>> = {
  normal: '',
  garder: 'même charge',
  moins_une_serie: 'une série de moins',
  moins_de_series: 'même charge',
  rpe_moins_1: 'RPE −1',
  alleger_10: '−10 %',
};
/** Exercice jamais fait : pas de charge à garder ni à baisser. */
export const ADAPT_TAG_FIRST = 'commence léger';

/** Lot du coach (lib/coach.ts), chargé par import() avec la séance en cours. */
export type CoachLib = typeof import('../../lib/coach');
export type WhyRow = import('../../lib/coach').WhyRow;

/** « Mode salle » mémorisé sur l'appareil (localStorage). */
export function _readGymMode(): boolean {
  try {
    return parseGymModePref(localStorage.getItem(STORAGE_KEYS.GYM_MODE));
  } catch {
    return false;
  }
}

/** Séances de l'historique rendues d'un coup, puis à chaque arrivée en bas de liste. */
export const HISTORY_PAGE = 30;
/** À l'ouverture : un écran de lignes ; la suite s'ajoute seule en approchant du bas. */
export const HISTORY_FIRST = 8;

/** Section de l'historique prête à afficher : « Novembre 2026 » puis « · 12 séances ». */
export interface HistorySection {
  key: string;
  label: string;
  meta: string;
  sessions: WorkoutSession[];
}

/**
 * Après l'affichage d'une zone `x-show` (séance en cours, liste de l'historique) :
 * Alpine ne l'affiche qu'à l'image suivante ; masquée, elle ne défilerait pas et
 * refuserait le focus. D'où deux images.
 */
/**
 * Ramener l'écran sur la séance en cours après son démarrage ? Pas si l'utilisateur a
 * déjà agi entre-temps (focus déplacé ailleurs, feuille ouverte) : on lui volerait
 * le focus et le défilement (téléphone chargé : les images d'attente s'allongent).
 */
export function _userMovedOn(
  before: Element | null,
  now: Element | null,
  sheetOpen: boolean,
): boolean {
  if (sheetOpen) return true;
  if (!now || now === before) return false;
  // Le routeur focalise lui-même la page affichée (#app-outlet) : ce n'est pas l'utilisateur.
  return now.tagName !== 'BODY' && now.id !== 'app-outlet';
}

export function _afterShow(cb: () => void): void {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => requestAnimationFrame(cb));
}

/** Filtre et regroupement de l'historique mémorisés sur l'appareil (localStorage). */
export function _readHistoryPrefs(): ReturnType<typeof parseHistoryPrefs> {
  try {
    return parseHistoryPrefs(localStorage.getItem(STORAGE_KEYS.HISTORY_PREFS));
  } catch {
    return parseHistoryPrefs(null);
  }
}

/** Filtre par séance de chaque exercice, mémorisé sur l'appareil (localStorage). */
export function _readExSessionPrefs(): Record<string, string> {
  try {
    return parseExerciseSessionPrefs(localStorage.getItem(STORAGE_KEYS.EXERCISE_SESSION_FILTER));
  } catch {
    return {};
  }
}

/** Séance passée réduite à ce que lisent la feuille Historique et la courbe. */
export interface ExSession {
  id: string;
  name: string;
  templateId?: string | undefined;
  startedAt: string;
  entries: readonly SessionExerciseEntry[];
}

/** Point de la courbe « Progression & records » : une séance. */
export type ProgressPoint = { x: number; y: number; label: string; sessionId: string };

/** Courbes par type de séance : couleur (currentColor) et trait de chaque emplacement. */
export const SERIES_CLS = [
  'text-kinetic-neon',
  'text-kinetic-teal',
  'text-kinetic-purple',
  'text-gray-400',
];
export const SERIES_DASH = [
  '',
  ' stroke-dasharray="4 3"',
  ' stroke-dasharray="1 3"',
  ' stroke-dasharray="2 2"',
];

/** Feuille « Historique » d'un exercice, prête à afficher. */
export interface HistoryView {
  title: string;
  stats: Array<{ label: string; value: string; sub: string }>;
  /** « Cette semaine : 2 400 kg · semaine dernière : 2 100 kg (+14 %) » ; vide sinon. */
  week: string;
  rows: Array<{
    id: string;
    /** Séance d'origine : « Legs B » (« Libre » sans modèle). */
    type: string;
    date: string;
    sets: string;
    trend: string;
    cls: string;
    /** `img` avec son nom, ou rien (plus ancienne séance : pas de variation). */
    role: 'img' | null;
    aria: string | null;
    /** Notes des séries : « S2 · genou un peu sensible » (« É1 · … » : échauffement). */
    notes: string[];
    /** « Volume 960 kg » / « 48 reps au total » ; vide en chrono. */
    work: string;
  }>;
}

export function sessionsCacheVersion(sessions: readonly WorkoutSession[]): string {
  const last = sessions.at(-1);
  return `${sessions.length}:${last?.id ?? ''}:${last?.startedAt ?? ''}:${last?.endedAt ?? ''}`;
}

export function defaultSessionName(d: Date = new Date()): string {
  const label = frDate(d, { weekday: 'short', day: 'numeric', month: 'short' });
  return `Séance libre (${label})`;
}

/** Pourcentage borné 0–100 (anneaux de progression). */
export function ringPct(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

/**
 * Tonnage découpé en valeur + unité : 840 → « 840 » kg, 12 400 → « 12,4 » t.
 * `tonnesFrom` : seuil (kg) à partir duquel on passe en tonnes.
 */
export function volumeParts(kg: number, tonnesFrom = 10000): { value: string; unit: 'kg' | 't' } {
  const v = Number.isFinite(kg) ? Math.max(0, kg) : 0;
  if (v >= tonnesFrom) {
    return { value: frNumber(v / 1000, { maximumFractionDigits: 1 }), unit: 't' };
  }
  return { value: frNumber(Math.round(v)), unit: 'kg' };
}

/** Tonnage (Σ charge × reps) d'une liste d'exercices. */
export function entriesTonnageKg(
  entries: ReadonlyArray<{
    exerciseId?: string;
    sets: ReadonlyArray<{ weightKg: number; reps: number; kind?: string | undefined }>;
  }>,
): number {
  return entries.reduce(
    (acc, e) =>
      acc +
      workSetsOf(e.sets).reduce((a, s) => a + (s.weightKg || 0) * (s.reps || 0), 0) *
        sidesOf(e.exerciseId ?? ''),
    0,
  );
}

/** Séries réordonnées : échauffements d'abord, puis travail ; setIndex renuméroté. */
export function orderSets(sets: readonly SetEntry[]): SetEntry[] {
  return [...warmupSetsOf(sets), ...workSetsOf(sets)].map((set, i) => ({ ...set, setIndex: i }));
}

/** Bilan des 7 derniers jours : nombre de séances, minutes, tonnage. */
export function recentStatsOf(
  sessions: ReadonlyArray<WorkoutSession>,
  nowMs: number,
  days = 7,
): { count: number; minutes: number; volume: { value: string; unit: 'kg' | 't' } } {
  const from = nowMs - days * 86_400_000;
  let count = 0;
  let minutes = 0;
  let kg = 0;
  for (const s of sessions) {
    const t = Date.parse(s.startedAt);
    if (!Number.isFinite(t) || t < from || t > nowMs) continue;
    count += 1;
    minutes += Number(s.durationMin) || 0;
    kg += entriesTonnageKg(s.entries);
  }
  return { count, minutes: Math.round(minutes), volume: volumeParts(kg, 1000) };
}
