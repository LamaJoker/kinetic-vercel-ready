/**
 * Récupération › cartes santé (Apple Santé, Health Connect, Garmin) : « Cœur et récupération »
 * (FC au repos, VFC, Body Battery et stress moyen sur 7 jours, tendance, référence sur
 * 4 semaines, mini-barres sur 14 jours) et « Activités »
 * (pas, kcal actives, minutes d'exercice des 7 derniers jours ; activités détaillées si le
 * raccourci les envoie).
 *
 * Chargé à la demande (LAZY_COMPONENTS) seulement si HEALTH_DAYS ou HEALTH_ACTIVITIES ont des
 * données : visible aussi sur le web après une synchro. Calculs et bornes :
 * packages/core health-import.domain ; référence sur 4 semaines : coach.domain (même fenêtre
 * et même source de VFC que le coach transversal, qui a repris le conseil de récupération :
 * carte « Lecture croisée »). Données synchronisées non fiables : seuls des nombres
 * bornés et des libellés fermés arrivent au gabarit (x-text, SVG reconstruit par x-svg).
 */
import {
  STORAGE_KEYS,
  activityRows,
  activityWeek,
  hasHealthDays,
  healthReference,
  vitalBars,
  vitalLabel,
  vitalTrend,
  type ActivityDay,
} from '@kinetic/core';
import { getDeps } from '../deps';

/**
 * Mini-barres des 14 derniers jours (la dernière, aujourd'hui, en couleur pleine). Échelle
 * min–max des valeurs, ou `range` fixe (scores sur 100 : un écart de 5 reste petit).
 */
export function barsSvg(
  values: ReadonlyArray<number | null>,
  label: string,
  range?: { min: number; max: number },
): string {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) return '';
  const min = range?.min ?? Math.min(...nums);
  const max = range?.max ?? Math.max(...nums);
  const span = max - min || 1;
  const bars = values
    .map((v, i) => {
      if (v === null) return '';
      // Au moins 4 de haut : la plus petite valeur reste visible.
      const h = (4 + Math.min(1, Math.max(0, (v - min) / span)) * 24).toFixed(1);
      const op = i === values.length - 1 ? '1' : '0.45';
      return `<rect x="${i * 10 + 1.5}" y="${(30 - +h).toFixed(1)}" width="7" height="${h}" rx="2" fill="currentColor" fill-opacity="${op}"/>`;
    })
    .join('');
  return `<svg viewBox="0 0 140 30" class="w-full h-8" role="img" aria-label="${label}">${bars}</svg>`;
}

/** Lignes de la carte « Cœur et récupération » (une ligne n'apparaît qu'avec des mesures). */
const VITALS: ReadonlyArray<{
  field: 'rhr' | 'hrv' | 'bb' | 'stress';
  title: string;
  unit: 'bpm' | 'ms' | '/100';
  /** Classe complète (Tailwind ne voit pas les classes composées). */
  color: string;
}> = [
  {
    field: 'rhr',
    title: 'FC au repos',
    unit: 'bpm',
    color: 'text-kinetic-coral',
  },
  { field: 'hrv', title: 'VFC', unit: 'ms', color: 'text-kinetic-teal' },
  // Garmin : maximum du jour et moyenne, sur 100 (barres de 0 à 100).
  { field: 'bb', title: 'Body Battery max', unit: '/100', color: 'text-kinetic-gold' },
  { field: 'stress', title: 'Stress moyen', unit: '/100', color: 'text-kinetic-purple' },
];

export interface VitalRow {
  key: 'rhr' | 'hrv' | 'bb' | 'stress';
  title: string;
  text: string;
  /** « réf. 4 sem. : 58 bpm » (vide sans assez de données). */
  ref: string;
  svg: string;
  cls: string;
}

const fmt = (n: number): string => Math.round(n).toLocaleString('fr-FR');

/** « réf. 4 sem. : 58 bpm », « réf. 4 sem. : 68/100 » ; vide sans référence. */
export function refLabel(ref: { moyenne: number } | null, unit: 'bpm' | 'ms' | '/100'): string {
  if (!ref) return '';
  const v = Math.round(ref.moyenne);
  return `réf. 4 sem. : ${unit === '/100' ? `${v}/100` : `${v} ${unit}`}`;
}

/**
 * « 8 532 pas · 210 kcal · 12 min » (seulement ce qui est mesuré). Espace insécable avant
 * chaque unité : en 320 px, « min » ne passe jamais seul à la ligne.
 */
export function activityDayText(r: ActivityDay): string {
  return [
    r.steps !== null ? `${fmt(r.steps)}\u00a0pas` : '',
    r.kcal !== null ? `${fmt(r.kcal)}\u00a0kcal` : '',
    r.exMin !== null ? `${fmt(r.exMin)}\u00a0min` : '',
  ]
    .filter((p) => p !== '')
    .join(' · ');
}

export function healthVitals() {
  return {
    days: null as unknown,
    activities: null as unknown,
    now: new Date(),
    _onImport: null as (() => void) | null,

    async init(): Promise<void> {
      this._onImport = () => void this.reload();
      window.addEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onImport);
      await this.reload();
    },

    destroy(): void {
      if (this._onImport)
        window.removeEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onImport);
      this._onImport = null;
    },

    async reload(): Promise<void> {
      try {
        const deps = await getDeps();
        const [days, activities] = await Promise.all([
          deps.storage.get<unknown>(STORAGE_KEYS.HEALTH_DAYS),
          deps.storage.get<unknown>(STORAGE_KEYS.HEALTH_ACTIVITIES),
        ]);
        this.now = new Date();
        this.days = days;
        this.activities = activities;
      } catch (err) {
        console.warn('[santé] données indisponibles :', err);
      }
    },

    /** FC au repos et VFC toujours (si mesurées) ; Body Battery et stress (Garmin) s'il y en a. */
    get vitals(): VitalRow[] {
      return VITALS.flatMap((v) => {
        const bars = vitalBars(this.days, v.field, this.now);
        if (!bars.some((b) => b !== null)) return [];
        return [
          {
            key: v.field,
            title: `${v.title} · 7 j`,
            text: vitalLabel(vitalTrend(this.days, v.field, this.now), v.unit),
            ref: refLabel(healthReference(this.days, v.field, this.now), v.unit),
            svg: barsSvg(
              bars,
              `${v.title}, 14 derniers jours`,
              v.unit === '/100' ? { min: 0, max: 100 } : undefined,
            ),
            cls: `min-w-0 ${v.color}`,
          },
        ];
      });
    },
    /** Carte « Cœur et récupération » : au moins une mesure sur 14 jours. */
    get hasHeart(): boolean {
      return this.vitals.length > 0;
    },
    get week(): ActivityDay[] {
      return hasHealthDays(this.days, this.now) ? activityWeek(this.days, this.now) : [];
    },
    get workouts(): Array<{ id: string; text: string }> {
      return activityRows(this.activities, this.now);
    },
    get hasActivity(): boolean {
      return this.week.length > 0 || this.workouts.length > 0;
    },
    dayText(r: ActivityDay): string {
      return activityDayText(r);
    },
  };
}
