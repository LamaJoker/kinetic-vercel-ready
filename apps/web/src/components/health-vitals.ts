/**
 * Récupération › cartes Apple Santé (via Raccourcis) : « Cœur et récupération » (FC au repos
 * et VFC sur 7 jours, tendance, mini-barres sur 14 jours, conseil simple) et « Activités »
 * (pas, kcal actives, minutes d'exercice des 7 derniers jours ; activités détaillées si le
 * raccourci les envoie).
 *
 * Chargé à la demande (LAZY_COMPONENTS) seulement si HEALTH_DAYS ou HEALTH_ACTIVITIES ont des
 * données : visible aussi sur le web après une synchro. Calculs et bornes :
 * packages/core health-import.domain. Données synchronisées non fiables : seuls des nombres
 * bornés et des libellés fermés arrivent au gabarit (x-text, SVG reconstruit par x-svg).
 */
import {
  STORAGE_KEYS,
  activityRows,
  activityWeek,
  hasHealthDays,
  recoveryAdvice,
  vitalBars,
  vitalLabel,
  vitalTrend,
  type ActivityDay,
  type RecoveryAdvice,
  type VitalTrend,
} from '@kinetic/core';
import { getDeps } from '../deps';

/** Mini-barres des 14 derniers jours (la dernière, aujourd'hui, en couleur pleine). */
export function barsSvg(values: ReadonlyArray<number | null>, label: string): string {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) return '';
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const bars = values
    .map((v, i) => {
      if (v === null) return '';
      // Au moins 4 de haut : la plus petite valeur reste visible.
      const h = (4 + ((v - min) / span) * 24).toFixed(1);
      const op = i === values.length - 1 ? '1' : '0.45';
      return `<rect x="${i * 10 + 1.5}" y="${(30 - +h).toFixed(1)}" width="7" height="${h}" rx="2" fill="currentColor" fill-opacity="${op}"/>`;
    })
    .join('');
  return `<svg viewBox="0 0 140 30" class="w-full h-8" role="img" aria-label="${label}">${bars}</svg>`;
}

const fmt = (n: number): string => Math.round(n).toLocaleString('fr-FR');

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

    get rhr(): VitalTrend | null {
      return vitalTrend(this.days, 'rhr', this.now);
    },
    get hrv(): VitalTrend | null {
      return vitalTrend(this.days, 'hrv', this.now);
    },
    get rhrBars(): Array<number | null> {
      return vitalBars(this.days, 'rhr', this.now);
    },
    get hrvBars(): Array<number | null> {
      return vitalBars(this.days, 'hrv', this.now);
    },
    /** Carte « Cœur et récupération » : au moins une mesure sur 14 jours. */
    get hasHeart(): boolean {
      return [...this.rhrBars, ...this.hrvBars].some((v) => v !== null);
    },
    get rhrLabel(): string {
      return vitalLabel(this.rhr, 'bpm');
    },
    get hrvLabel(): string {
      return vitalLabel(this.hrv, 'ms');
    },
    get advice(): RecoveryAdvice {
      return recoveryAdvice(this.rhr, this.hrv);
    },
    get adviceText(): string {
      return this.advice.text;
    },
    get adviceClass(): string {
      return this.advice.tone === 'watch' ? 'text-kinetic-coral' : 'text-gray-400';
    },
    rhrSvg(): string {
      return barsSvg(this.rhrBars, 'FC au repos, 14 derniers jours');
    },
    hrvSvg(): string {
      return barsSvg(this.hrvBars, 'VFC, 14 derniers jours');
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
