/**
 * Carte des muscles — composant Alpine imbriqué (Progression › Muscles et
 * aperçu compact de l'accueil), chargé à la demande (lib/lazy-component.ts).
 * Les séances et exercices viennent de la page via
 * `x-effect="sync(sessions, exercises)"`.
 *
 * Corps de face et de dos (components/body-figure.ts), chaque zone colorée
 * selon les séries de travail par semaine sur 7 ou 30 jours ; toucher une zone
 * (ou une ligne de la liste) affiche ses séries, son tonnage et ses exercices.
 * Mode « Récupération » (`view`) : chaque zone colorée selon sa fatigue
 * estimée (muscle-fatigue.domain : séries × RPE, décroissance exponentielle,
 * courbatures du check-in du jour) ; toucher une zone → « Pectoraux : récupérés
 * à ~80 %, prêts demain » ; résumé « Muscles frais : dos, jambes ».
 *
 * Calculs : packages/core muscle-map.domain et muscle-fatigue.domain.
 */
import {
  frNumber,
  MUSCLE_LEVELS,
  STORAGE_KEYS,
  buildFatigueMap,
  buildMuscleMap,
  fatigueSentence,
  freshSuggestion,
  localDay,
  normalizeCheckIn,
  type CheckIn,
  type CheckInLog,
  type FatigueMap,
  type MuscleLevel,
  type MuscleMap,
  type MuscleRegion,
  type RecoveryState,
  type RegionStats,
  type Soreness,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { rawOf } from '../lib/reactive-raw';
import type { Exercise, WorkoutSession } from '../lib/training/types';
import { showBody, touchedZone } from './body-figure';
import type { BodyView } from './muscle-map-svg';
import { formatTonnage } from './visual-format';
import './visual-views.css';

export type MuscleMapDays = 7 | 30;

/** « 3 » ; « 2,5 » (séries pondérées : les muscles secondaires comptent ½). */
export function formatSets(n: number): string {
  return frNumber(Math.round(n * 10) / 10);
}

export interface RegionDetail {
  key: MuscleRegion;
  label: string;
  sets: string;
  perWeek: string;
  tonnage: string;
  levelLabel: string;
  levelCls: string;
  exercises: Array<{ id: string; name: string; sets: string }>;
}

const LEVEL_LABELS: Readonly<Record<MuscleLevel, string>> = {
  0: 'Pas travaillé',
  1: 'Léger',
  2: 'Modéré',
  3: 'Élevé',
  4: 'Très élevé',
};

/** Lecture d'une zone pour le panneau de détail. */
export function regionDetail(
  r: RegionStats,
  days: number,
  exerciseName: (id: string) => string,
): RegionDetail {
  return {
    key: r.key,
    label: r.label,
    sets: `${formatSets(r.sets)} série${r.sets > 1 ? 's' : ''} en ${days} j`,
    perWeek: `${formatSets(r.setsPerWeek)} / sem.`,
    tonnage: formatTonnage(r.tonnageKg),
    levelLabel: LEVEL_LABELS[r.level],
    levelCls: swatch(r.level),
    exercises: r.exercises.map((e) => ({
      id: e.exerciseId,
      name: exerciseName(e.exerciseId),
      sets: `${e.sets} série${e.sets > 1 ? 's' : ''}`,
    })),
  };
}

/** Ligne de la liste : une zone, sa valeur et sa barre (en % de la plus longue). */
interface MuscleRow {
  key: MuscleRegion;
  label: string;
  value: string;
  barCls: string;
  width: string;
}
function row(
  { key, label }: { key: MuscleRegion; label: string },
  value: string,
  level: MuscleLevel,
  percent: number,
): MuscleRow {
  const width = `width: ${Math.max(4, percent)}%`;
  return { key, label, value, barCls: `k-mm-bar k-mm-l${level}`, width };
}

/** Pastille de la couleur d'un palier. */
const swatch = (level: MuscleLevel) => `k-mm-key k-mm-l${level}`;

/** Légende : de « pas travaillé » à « très élevé » (séries par semaine). */
export function muscleLegend(): Array<{ key: string; label: string; cls: string }> {
  return [{ level: 0, label: '0' } as const, ...MUSCLE_LEVELS].map(({ level, label }) => ({
    key: label,
    label,
    cls: swatch(level),
  }));
}

export type MuscleMapView = 'volume' | 'recovery';

/** Couleur d'un état de récupération, à l'échelle des paliers de volume. */
const RECOVERY_LEVELS: Readonly<Record<RecoveryState, MuscleLevel>> = {
  fresh: 1,
  recovering: 3,
  tired: 4,
};
const RECOVERY_LABELS: Readonly<Record<RecoveryState, string>> = {
  fresh: 'Récupéré',
  recovering: 'En cours',
  tired: 'Fatigué',
};

/** Légende du mode « Récupération ». */
export function recoveryLegend(): Array<{ key: string; label: string; cls: string }> {
  return (['fresh', 'recovering', 'tired'] as const).map((s) => ({
    key: s,
    label: RECOVERY_LABELS[s],
    cls: swatch(RECOVERY_LEVELS[s]),
  }));
}

function readView(fallback: MuscleMapView): MuscleMapView {
  try {
    const v = localStorage.getItem(STORAGE_KEYS.MUSCLE_MAP_VIEW);
    return v === 'volume' || v === 'recovery' ? v : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Carte calculée sur les séances, et gardée tant que rien ne change : elle est relue par plusieurs
 * liaisons. `option` : période, ou courbatures du jour.
 */
function remembered<O, T>(build: (data: MapData, option: O) => T) {
  let from: unknown[] = [];
  let value: T;
  return (sessions: WorkoutSession[], exercises: Exercise[], option: O): T => {
    const now = new Date();
    // À l'heure près : la fenêtre glissante avance sans recalcul à chaque lecture.
    const next = [sessions, sessions.length, exercises, option, now.toISOString().slice(0, 13)];
    if (next.some((v, i) => v !== from[i])) {
      const muscles = new Map(rawOf(exercises).map((e) => [e.id, e.muscles ?? []]));
      const musclesOf = (id: string) => muscles.get(id) ?? [];
      value = build({ sessions: rawOf(sessions), musclesOf, now }, option);
      from = next;
    }
    return value;
  };
}
interface MapData {
  sessions: WorkoutSession[];
  musclesOf: (exerciseId: string) => readonly string[];
  now: Date;
}

export function muscleMap() {
  const volume = remembered((data, days: number) => buildMuscleMap({ ...data, days }));
  const recovery = remembered((data, soreness: Soreness | null) =>
    buildFatigueMap({ ...data, soreness }),
  );
  let onCheckIn: ((e: Event) => void) | null = null;

  return {
    days: 7 as MuscleMapDays,
    selected: null as MuscleRegion | null,
    /** Volume de séries, ou récupération estimée. */
    view: 'volume' as MuscleMapView,
    /** Courbatures déclarées au check-in du jour. */
    soreness: null as Soreness | null,
    _sessions: [] as WorkoutSession[],
    _exercises: [] as Exercise[],

    init(): void {
      const el = (this as unknown as { $el?: HTMLElement }).$el;
      this.view = readView(el?.dataset.view === 'recovery' ? 'recovery' : 'volume');
      void this._loadSoreness();
      onCheckIn = (e: Event) => {
        const c = (e as CustomEvent<CheckIn>).detail;
        this.soreness = c?.soreness ?? null;
      };
      window.addEventListener(STORAGE_KEYS.EVENT_CHECKIN_SAVED, onCheckIn);
    },

    destroy(): void {
      if (onCheckIn) window.removeEventListener(STORAGE_KEYS.EVENT_CHECKIN_SAVED, onCheckIn);
      onCheckIn = null;
    },

    async _loadSoreness(): Promise<void> {
      try {
        const deps = await getDeps();
        const log = await deps.storage.get<CheckInLog>(STORAGE_KEYS.WELLNESS_CHECKINS);
        this.soreness = normalizeCheckIn(log?.[localDay(new Date())])?.soreness ?? null;
      } catch {
        this.soreness = null;
      }
    },

    // ─── Vue ─────────────────────────────────────────────────

    setView(v: MuscleMapView): void {
      this.view = v;
      this.selected = null;
      try {
        localStorage.setItem(STORAGE_KEYS.MUSCLE_MAP_VIEW, v);
      } catch {
        /* préférence non mémorisée */
      }
    },
    viewPressed(v: MuscleMapView): string {
      return this.view === v ? 'true' : 'false';
    },
    get isRecovery(): boolean {
      return this.view === 'recovery';
    },
    get legend() {
      return this.isRecovery ? recoveryLegend() : muscleLegend();
    },

    get fatigue(): FatigueMap {
      return recovery(this._sessions, this._exercises, this.soreness);
    },

    /** « Muscles frais : dos, jambes ». */
    freshLabel(): string {
      return freshSuggestion(this.fatigue);
    },

    /** Zone touchée en mode récupération : « Pectoraux : récupérés à ~80 %, prêts demain ». */
    get recoveryDetail(): { label: string; sentence: string; state: string; cls: string } | null {
      if (!this.selected) return null;
      const r = this.fatigue.regions[this.selected];
      if (!r) return null;
      return {
        label: r.label,
        sentence: fatigueSentence(r),
        state: `${RECOVERY_LABELS[r.state]} · fatigue ~${r.fatigue} %`,
        cls: swatch(RECOVERY_LEVELS[r.state]),
      };
    },

    sync(sessions: WorkoutSession[] | undefined, exercises: Exercise[] | undefined): void {
      this._sessions = sessions ?? [];
      this._exercises = exercises ?? [];
    },

    get map(): MuscleMap {
      return volume(this._sessions, this._exercises, this.days);
    },

    /** Ce que montre le corps : une couleur par zone. */
    body(): BodyView {
      const recovery = this.isRecovery;
      const tones: BodyView['tones'] = {};
      if (recovery) {
        for (const r of Object.values(this.fatigue.regions))
          tones[r.key] = RECOVERY_LEVELS[r.state];
      } else {
        for (const r of Object.values(this.map.regions)) tones[r.key] = r.level;
      }
      const top = this.topLabels().replace(/ · /g, ', ');
      const volume = top
        ? `Carte des muscles sur ${this.days} jours. Plus travaillés : ${top}.`
        : `Carte des muscles : aucune série sur ${this.days} jours.`;
      return {
        tones,
        selected: this.selected,
        label: recovery ? `Carte de récupération des muscles. ${this.freshLabel()}.` : volume,
      };
    },
    paint(el: HTMLElement): void {
      showBody(el, this.body());
    },

    // ─── Période ─────────────────────────────────────────────

    setDays(d: MuscleMapDays): void {
      this.days = d;
    },
    daysPressed(d: MuscleMapDays): string {
      return this.days === d ? 'true' : 'false';
    },

    // ─── Sélection ───────────────────────────────────────────

    /** Toucher sur le corps. */
    async pick(e: MouseEvent): Promise<void> {
      const region = await touchedZone(e);
      if (region) this.select(region);
    },
    select(region: MuscleRegion): void {
      this.selected = this.selected === region ? null : region;
    },
    clear(): void {
      this.selected = null;
    },
    isSelected(region: MuscleRegion): boolean {
      return this.selected === region;
    },

    get detail(): RegionDetail | null {
      if (!this.selected) return null;
      const r = this.map.regions[this.selected];
      if (!r) return null;
      const names = new Map(this._exercises.map((e) => [e.id, e.name]));
      return regionDetail(r, this.days, (id) => names.get(id) ?? id);
    },

    // ─── Résumé et liste ─────────────────────────────────────

    hasData(): boolean {
      return this.map.ranked.length > 0;
    },
    get listTitle(): string {
      return this.isRecovery ? 'Fatigue estimée par zone' : 'Séries effectives par zone';
    },
    /** Zones les plus travaillées, ou encore les plus chargées, d'abord (liste accessible). */
    rows(): MuscleRow[] {
      if (this.isRecovery) {
        return Object.values(this.fatigue.regions)
          .filter((r) => r.fatigue > 0)
          .sort((a, b) => b.fatigue - a.fatigue || a.label.localeCompare(b.label))
          .map((r) => row(r, `${r.fatigue} %`, RECOVERY_LEVELS[r.state], r.fatigue));
      }
      const { ranked } = this.map;
      return ranked.map((r) =>
        row(r, formatSets(r.sets), r.level, Math.round((r.sets / ranked[0]!.sets) * 100)),
      );
    },
    /** Zones non travaillées sur la période (« À travailler »). */
    idleLabels(): string {
      return Object.values(this.map.regions)
        .filter((r) => r.sets === 0)
        .map((r) => r.label)
        .join(', ');
    },
    summary(): string {
      const m = this.map;
      const n = m.totalSets;
      if (n === 0) return `Aucune série de travail sur ${m.days} jours`;
      return `${n} série${n > 1 ? 's' : ''} de travail sur ${m.days} jours`;
    },
    /** Aperçu : les trois zones les plus travaillées. */
    topLabels(): string {
      return this.map.ranked
        .slice(0, 3)
        .map((r) => r.label)
        .join(' · ');
    },
  };
}
