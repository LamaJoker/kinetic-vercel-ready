/**
 * Historique nutrition (/nutrition-historique) : jours renseignés comparés aux objectifs,
 * moyennes de la période, calories croisées avec la tendance du poids et maintenance
 * estimée. Lecture seule : aucun journal, plan ni pesée n'est réécrit.
 *
 * Logique pure : packages/core/src/domain/nutrition-history.domain.ts (lot à la demande
 * de la bibliothèque Nutrition, cf. LAZY_CORE_COMPANIONS dans vite.config.ts).
 */
import {
  frDate,
  STORAGE_KEYS,
  NUTRITION_PERIODS,
  buildNutritionPlan,
  toUserMeasurements,
  dayIntake,
  unloggableDates,
  unloggableInRange,
  withUnloggable,
  daySpan,
  estimateMaintenance,
  formatKcal,
  isNutritionDayInRange,
  kcalBuckets,
  localDayDate,
  maintenanceSentence,
  maintenanceTargetSentence,
  nutritionLogDates,
  nutritionRange,
  readMany,
  summarizeIntakes,
  targetStatus,
  weightPoints,
  weightTrend,
  type DayIntake,
  type IntakeSummary,
  type KcalBucket,
  type MaintenanceEstimate,
  type NutritionPeriod,
  type NutritionPlan,
  type NutritionRange,
  type TrendPoint,
  type WeightPoint,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { foodImage, mealImage } from '../lib/food/drawing';
import { loc } from '../lib/num';
import { localIsoDate } from '../lib/widget';
import { smoothPath } from '../lib/smooth-path';
import type { ScrubData } from '../lib/chart-scrub';

/** Jours affichés avant « Tout afficher ». */
export const HISTORY_DAYS_LIMIT = 7;

const LOG_PREFIX = STORAGE_KEYS.NUTRITION_LOG('');

interface Targets {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MacroCell {
  key: 'proteinG' | 'carbsG' | 'fatG';
  label: string;
  /** « 150 / 170 » (ou « 150 » sans objectif), en grammes : l'unité est dans le libellé. */
  value: string;
}

export interface DayRowView {
  date: string;
  label: string;
  kcalText: string;
  /** « −320 kcal », « +250 kcal », « Dans la cible » ; vide sans objectif. */
  chipText: string;
  chipClass: string;
  /** « P 150 · G 250 · L 70 g » */
  macrosText: string;
  macros: MacroCell[];
  meals: Array<{
    mealName: string;
    kcalText: string;
    items: Array<{ key: string; name: string; detail: string }>;
  }>;
  isToday: boolean;
  /**
   * Lien pour corriger ce jour dans la page Nutrition (`/nutrition?date=…`), vide si le
   * jour est hors des jours modifiables (plus d'un an).
   */
  editHref: string;
  editText: string;
}

/** Lien « Modifier » d'un jour de l'historique vers la page Nutrition sur ce jour. */
export function dayEditLink(date: string, today: string): { href: string; text: string } {
  if (date === today) return { href: '/nutrition', text: 'Modifier dans le journal du jour' };
  return isNutritionDayInRange(date, today)
    ? { href: `/nutrition?date=${date}`, text: 'Modifier ce jour' }
    : { href: '', text: '' };
}

function fr1(n: number): string {
  return loc(n.toFixed(1));
}

/** « lun. 3 mars » */
export function dayLabel(iso: string): string {
  const d = localDayDate(iso);
  return d ? frDate(d, { weekday: 'short', day: 'numeric', month: 'short' }) : iso;
}

/** « 3 mars » */
export function shortDate(iso: string): string {
  const d = localDayDate(iso);
  return d ? frDate(d, { day: 'numeric', month: 'short' }) : iso;
}

const STATUS_CLASS = {
  ok: 'bg-kinetic-teal/15 text-kinetic-teal',
  other: 'bg-kinetic-elevated text-gray-400',
};

/** Pastille d'écart à l'objectif kcal : « Dans la cible », « −320 kcal », « +250 kcal ». */
export function kcalChip(kcal: number, target: number | null): { text: string; cls: string } {
  const status = targetStatus(kcal, target);
  if (status === 'none' || !target) return { text: '', cls: '' };
  if (status === 'ok') return { text: 'Dans la cible', cls: STATUS_CLASS.ok };
  const diff = Math.round(kcal - target);
  return {
    text: `${diff > 0 ? '+' : '−'}${formatKcal(Math.abs(diff))} kcal`,
    cls: STATUS_CLASS.other,
  };
}

const MACRO_LABELS: Array<[MacroCell['key'], string, string]> = [
  ['proteinG', 'Protéines (g)', 'P'],
  ['carbsG', 'Glucides (g)', 'G'],
  ['fatG', 'Lipides (g)', 'L'],
];

export function macroCells(day: Targets, targets: Targets | null): MacroCell[] {
  return MACRO_LABELS.map(([key, label]) => {
    const v = Math.round(day[key]);
    const t = targets ? Math.round(targets[key]) : 0;
    return { key, label, value: t > 0 ? `${v} / ${t}` : `${v}` };
  });
}

/** Journée en cours : pas d'écart à l'objectif tant qu'elle n'est pas finie. */
const IN_PROGRESS_CHIP = { text: 'En cours', cls: STATUS_CLASS.other };
/** Jour marqué « impossible à noter » : montré, mais hors moyennes. */
const UNLOGGABLE_CHIP = { text: 'Non comptée', cls: STATUS_CLASS.other };

export function dayRowView(day: DayIntake, targets: Targets | null, today: string): DayRowView {
  const chip = day.unloggable
    ? UNLOGGABLE_CHIP
    : day.date === today
      ? IN_PROGRESS_CHIP
      : kcalChip(day.kcal, targets?.kcal ?? null);
  const edit = dayEditLink(day.date, today);
  return {
    date: day.date,
    label: dayLabel(day.date),
    kcalText: `${formatKcal(day.kcal)} kcal`,
    chipText: chip.text,
    chipClass: chip.cls,
    macrosText: `P ${Math.round(day.proteinG)} · G ${Math.round(day.carbsG)} · L ${Math.round(day.fatG)} g`,
    macros: macroCells(day, targets),
    meals: day.meals.map((m) => ({
      mealName: m.mealName,
      kcalText: `${formatKcal(m.kcal)} kcal`,
      items: m.items.map((it, i) => ({
        key: `${m.mealName}-${i}`,
        name: it.name,
        detail: `${it.grams} g · ${formatKcal(it.kcal)} kcal`,
      })),
    })),
    isToday: day.date === today,
    editHref: edit.href,
    editText: edit.text,
  };
}

// ─── Graphique commun : calories (barres) et tendance du poids (courbe) ──────

export interface CrossChart {
  W: number;
  H: number;
  plotL: number;
  plotR: number;
  plotT: number;
  plotB: number;
  bars: Array<{ x: number; w: number; y: number; bucket: KcalBucket }>;
  /** Points de la tendance du poids dans la période (coordonnées du viewBox). */
  trend: Array<{ x: number; y: number; point: TrendPoint }>;
  kcalMax: number;
  kgLo: number;
  kgHi: number;
  targetY: number | null;
  /** Abscisse du milieu d'un jour. */
  xOf: (iso: string) => number;
  yKcal: (v: number) => number;
  yKg: (v: number) => number;
}

/** Géométrie du graphique (viewBox 320 × 184), partagée par le tracé et le parcours au doigt. */
export function crossChartGeometry(
  range: NutritionRange,
  buckets: readonly KcalBucket[],
  trend: readonly TrendPoint[],
  targetKcal: number | null,
): CrossChart {
  const W = 320,
    H = 184,
    plotL = 34,
    plotR = 290,
    plotT = 10,
    plotB = 152;
  const span = Math.max(1, range.days);
  const unit = (plotR - plotL) / span;
  const xOf = (iso: string) => plotL + (daySpan(range.from, iso) + 0.5) * unit;

  const top = Math.max(0, ...buckets.map((b) => b.kcal ?? 0), targetKcal ?? 0);
  const kcalMax = Math.max(1000, Math.ceil((top * 1.1) / 1000) * 1000);
  const yKcal = (v: number) => plotB - (v / kcalMax) * (plotB - plotT);

  // Échelle kg : tendance ET pesées brutes (les points restent dans la zone de tracé).
  const weights = trend.flatMap((p) => [p.trend, p.weight]);
  let kgLo = Math.floor((weights.length ? Math.min(...weights) : 70) - 0.5);
  let kgHi = Math.ceil((weights.length ? Math.max(...weights) : 70) + 0.5);
  if (kgHi - kgLo < 2) kgHi = kgLo + 2;
  if (!Number.isFinite(kgLo)) kgLo = 0;
  const yKg = (v: number) => plotB - ((v - kgLo) / (kgHi - kgLo)) * (plotB - plotT);

  const bars = buckets
    .filter((b) => b.kcal !== null)
    .map((b) => {
      const days = daySpan(b.from, b.to) + 1;
      const center = (xOf(b.from) + xOf(b.to)) / 2;
      const w = Math.max(1.5, days * unit * 0.72);
      return { x: center - w / 2, w, y: yKcal(b.kcal!), bucket: b };
    });
  return {
    W,
    H,
    plotL,
    plotR,
    plotT,
    plotB,
    bars,
    trend: trend.map((p) => ({ x: xOf(p.date), y: yKg(p.trend), point: p })),
    kcalMax,
    kgLo,
    kgHi,
    targetY: targetKcal && targetKcal > 0 ? yKcal(targetKcal) : null,
    xOf,
    yKcal,
    yKg,
  };
}

/** Graduations kcal rondes (pas de 1 000, 2 000 au-delà de 6 000), du haut vers 0. */
export function kcalTicks(kcalMax: number): number[] {
  const step = kcalMax > 6000 ? 2000 : 1000;
  const out: number[] = [];
  for (let v = Math.floor(kcalMax / step) * step; v >= 0; v -= step) out.push(v);
  return out;
}

/** « 2k », « 0 » : valeurs exactes (graduations multiples de 1 000). */
export function kcalTickLabel(v: number): string {
  return v === 0 ? '0' : `${loc(String(v / 1000))}k`;
}

/** Une phrase terminée par un seul point (« … au 1 déc. » ne prend pas « .. »). */
function sentence(text: string): string {
  return text.endsWith('.') ? text : `${text}.`;
}

/** Tendance du poids à une date (interpolée entre deux pesées), null hors des pesées. */
export function trendAt(trend: readonly TrendPoint[], iso: string): number | null {
  if (trend.length === 0 || iso < trend[0]!.date || iso > trend.at(-1)!.date) return null;
  for (let i = 0; i < trend.length; i++) {
    const p = trend[i]!;
    if (p.date === iso) return p.trend;
    const next = trend[i + 1];
    if (next && p.date < iso && iso < next.date) {
      const t = daySpan(p.date, iso) / daySpan(p.date, next.date);
      return p.trend + t * (next.trend - p.trend);
    }
  }
  return null;
}

export function nutritionHistory() {
  // Mémo hors de l'objet réactif : les getters (résumé, estimation, tendance) sont lus
  // plusieurs fois par rendu ; on ne recalcule que si la clé (période, données) change.
  const memo = new Map<string, unknown>();
  const cached = <T>(name: string, key: string, compute: () => T): T => {
    const k = `${name}|${key}`;
    if (memo.has(k)) return memo.get(k) as T;
    if (memo.size > 64) memo.clear();
    const v = compute();
    memo.set(k, v);
    return v;
  };
  return {
    foodImage,
    mealImage,
    loading: true,
    period: 30 as NutritionPeriod,
    periods: NUTRITION_PERIODS,
    today: localIsoDate(),
    firstLogDate: null as string | null,
    intakes: [] as DayIntake[],
    /** Jours marqués « impossibles à noter » (hors moyennes). */
    unloggable: new Set<string>() as ReadonlySet<string>,
    weights: [] as WeightPoint[],
    targets: null as Targets | null,
    openDays: [] as string[],
    showAll: false,
    _chartCache: '',
    _chartVersion: '',

    async init(): Promise<void> {
      try {
        const { storage } = await getDeps();
        const [keys, plan, profile, weights, marks] = await Promise.all([
          storage.keys(),
          storage.get<NutritionPlan>(STORAGE_KEYS.NUTRITION_PLAN),
          storage.get<Record<string, unknown>>(STORAGE_KEYS.USER_PROFILE),
          storage.get<unknown>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
          storage.get<unknown>(STORAGE_KEYS.NUTRITION_UNLOGGABLE),
        ]);
        // Repas prévus (jours à venir) écartés : ils ne comptent qu'une fois le jour arrivé.
        const dates = nutritionLogDates(keys, LOG_PREFIX, this.today);
        const logs = await readMany<unknown>(
          storage,
          dates.map((d) => LOG_PREFIX + d),
        );
        // Gelés : Alpine ne rend pas réactifs en profondeur des centaines de repas
        // en lecture seule (un objet non extensible n'est pas enveloppé).
        // Jours « impossibles à noter » : logged faux, donc hors moyennes et graphique.
        const off = unloggableDates(marks);
        this.unloggable = Object.freeze(off) as ReadonlySet<string>;
        this.intakes = Object.freeze(
          withUnloggable(
            dates.map((d, i) => dayIntake(d, logs[i])),
            off,
          ).map((d) => Object.freeze(d)),
        ) as DayIntake[];
        this.firstLogDate = this.intakes.find((d) => d.logged || d.unloggable)?.date ?? null;
        this.weights = Object.freeze(weightPoints(weights)) as WeightPoint[];
        this.targets = this._targets(plan, profile);
      } catch (err) {
        console.error('[nutrition-history] init failed:', err);
      } finally {
        this.loading = false;
      }
    },

    /** Objectifs actuels : plan enregistré, sinon calculé du profil (sans l'écrire). */
    _targets(plan: NutritionPlan | null, profile: Record<string, unknown> | null): Targets | null {
      let p = plan;
      const measures = p?.macros ? null : toUserMeasurements(profile);
      if (measures) p = buildNutritionPlan(measures);
      const m = p?.macros;
      return m && m.kcal > 0
        ? { kcal: m.kcal, proteinG: m.proteinG, carbsG: m.carbsG, fatG: m.fatG }
        : null;
    },

    setPeriod(value: NutritionPeriod): void {
      this.period = value;
      this.showAll = false;
    },

    periodPressed(value: NutritionPeriod): string {
      return this.period === value ? 'true' : 'false';
    },

    /** Clé des mémos : période, jour et données chargées. */
    get _key(): string {
      return `${String(this.period)}:${this.today}:${this.firstLogDate ?? ''}:${this.intakes.length}:${this.weights.length}:${this.unloggable.size}`;
    },

    /** Jours complets de la période (jusqu'à hier) : moyennes, barres, estimation. */
    get range(): NutritionRange {
      return nutritionRange(this.period, this.today, this.firstLogDate);
    },

    /** Axe de temps du graphique : la période plus aujourd'hui (pesée du matin). */
    get axisRange(): NutritionRange {
      const from = this.range.from;
      return { from, to: this.today, days: daySpan(from, this.today) + 1 };
    },

    get summary(): IntakeSummary {
      return cached('summary', this._key, () => summarizeIntakes(this.intakes, this.range));
    },

    /** Journal d'aujourd'hui s'il est entamé (montré « en cours », hors moyennes). */
    get todayIntake(): DayIntake | null {
      const d = this.intakes.at(-1);
      return d && d.date === this.today && (d.logged || (d.unloggable && d.kcal > 0)) ? d : null;
    },

    get todayNote(): string {
      return this.todayIntake ? "Aujourd'hui, en cours, n'entre pas dans les moyennes." : '';
    },

    /** Lignes de la liste : aujourd'hui (en cours) puis les jours renseignés de la période. */
    get _listDays(): DayIntake[] {
      const t = this.todayIntake;
      const r = this.range;
      // Jours « impossibles à noter » entamés : montrés (« Non comptée ») parmi les autres.
      const off = this.intakes.filter(
        (d) => d.unloggable && d.kcal > 0 && d.date >= r.from && d.date <= r.to,
      );
      const past = off.length
        ? [...this.summary.logged, ...off].sort((a, b) => (a.date < b.date ? 1 : -1))
        : this.summary.logged;
      return t ? [t, ...past] : past;
    },

    /** Jours marqués « impossibles à noter » dans la période. */
    get unloggableDays(): number {
      return unloggableInRange(this.unloggable, this.range);
    },

    get hasData(): boolean {
      return this.firstLogDate !== null;
    },

    get isEmpty(): boolean {
      return !this.loading && !this.hasData;
    },

    /** « 18 jours renseignés sur 30 » */
    get loggedText(): string {
      const s = this.summary;
      if (s.days === 0) return "Aucun jour complet pour l'instant";
      return `${s.loggedDays} ${s.loggedDays >= 2 ? 'jours renseignés' : 'jour renseigné'} sur ${s.days}`;
    },

    /** « 2 jours impossibles à noter, hors moyennes » ; vide s'il n'y en a pas. */
    get unloggableText(): string {
      const n = this.unloggableDays;
      if (!n) return '';
      return n >= 2
        ? `${n} jours impossibles à noter, hors moyennes`
        : '1 jour impossible à noter, hors moyennes';
    },

    get avgKcalText(): string {
      const a = this.summary.average;
      return a ? formatKcal(a.kcal) : '—';
    },

    get avgTargetText(): string {
      return this.targets ? `Objectif ${formatKcal(this.targets.kcal)} kcal` : 'Aucun objectif';
    },

    get avgChip(): { text: string; cls: string } {
      const a = this.summary.average;
      return a ? kcalChip(a.kcal, this.targets?.kcal ?? null) : { text: '', cls: '' };
    },

    get avgMacros(): MacroCell[] {
      const a = this.summary.average;
      return a ? macroCells(a, this.targets) : [];
    },

    get dayRows(): DayRowView[] {
      const days = this._listDays;
      const shown = this.showAll ? days : days.slice(0, HISTORY_DAYS_LIMIT);
      return shown.map((d) => dayRowView(d, this.targets, this.today));
    },

    get hiddenDays(): number {
      return this.showAll ? 0 : Math.max(0, this._listDays.length - HISTORY_DAYS_LIMIT);
    },

    get showAllLabel(): string {
      return `Tout afficher (${this._listDays.length})`;
    },

    isDayOpen(date: string): boolean {
      return this.openDays.includes(date);
    },

    toggleDay(date: string): void {
      this.openDays = this.isDayOpen(date)
        ? this.openDays.filter((d) => d !== date)
        : [...this.openDays, date];
    },

    // ── Croisement avec le poids ──────────────────────────────────────────────

    /** Groupes de 7 jours au-delà de 30 jours (barres lisibles sur téléphone). */
    get bucketSize(): 1 | 7 {
      return this.range.days > 31 ? 7 : 1;
    },

    get buckets(): KcalBucket[] {
      return cached('buckets', this._key, () =>
        kcalBuckets(this.intakes, this.range, this.bucketSize),
      );
    },

    /** Tendance calculée sur TOUTES les pesées, puis limitée à l'axe (jusqu'à aujourd'hui). */
    get trendInRange(): TrendPoint[] {
      const r = this.axisRange;
      const all = cached('trend', String(this.weights.length), () => weightTrend(this.weights));
      return cached('trendInRange', this._key, () =>
        all.filter((p) => p.date >= r.from && p.date <= r.to),
      );
    },

    get weighInsInRange(): number {
      return this.trendInRange.length;
    },

    /** Légende de la courbe du poids : seulement s'il y a au moins une pesée. */
    get hasWeightLine(): boolean {
      return this.weighInsInRange > 0;
    },

    get hasChart(): boolean {
      return this.summary.loggedDays > 0 || this.trendInRange.length > 0;
    },

    get barsLegend(): string {
      return this.bucketSize === 7 ? 'Calories (moyenne par semaine)' : 'Calories par jour';
    },

    get chartNote(): string {
      const n = this.weighInsInRange;
      if (n === 0)
        return 'Aucune pesée sur la période : seules les calories (barres) sont affichées.';
      if (n === 1)
        return 'Une seule pesée sur la période : pèse-toi régulièrement pour voir la tendance.';
      return '';
    },

    /** Texte alternatif du graphique (résumé chiffré). */
    get chartAlt(): string {
      const r = this.axisRange;
      const s = this.summary;
      const parts = [
        sentence(`Calories et tendance du poids du ${shortDate(r.from)} au ${shortDate(r.to)}`),
      ];
      parts.push(
        s.average
          ? `${formatKcal(s.average.kcal)} kcal par jour en moyenne sur ${this.loggedText}.`
          : 'Aucun jour renseigné.',
      );
      const t = this.trendInRange;
      if (t.length >= 2)
        parts.push(`Tendance du poids de ${fr1(t[0]!.trend)} à ${fr1(t.at(-1)!.trend)} kg.`);
      else if (t.length === 1) parts.push(`Une pesée : ${fr1(t[0]!.weight)} kg.`);
      else parts.push('Aucune pesée.');
      return parts.join(' ');
    },

    _geometry(): CrossChart {
      return crossChartGeometry(
        this.axisRange,
        this.buckets,
        this.trendInRange,
        this.targets?.kcal ?? null,
      );
    },

    chartScrub(): ScrubData | null {
      if (!this.hasChart) return null;
      const g = this._geometry();
      const trend = this.trendInRange;
      const points = this.buckets
        .map((b) => {
          const w = trendAt(trend, b.to) ?? trendAt(trend, b.from);
          if (b.kcal === null && w === null) return null;
          const x = (g.xOf(b.from) + g.xOf(b.to)) / 2;
          const y = w !== null ? g.yKg(w) : g.yKcal(b.kcal ?? 0);
          const kcal = b.kcal !== null ? `${formatKcal(b.kcal)} kcal` : '— kcal';
          const label =
            b.from === b.to ? shortDate(b.from) : `${shortDate(b.from)} – ${shortDate(b.to)}`;
          return { x, y, label, value: w !== null ? `${kcal} · ${fr1(w)} kg` : kcal };
        })
        .filter((p): p is NonNullable<typeof p> => p !== null);
      return points.length ? { w: g.W, h: g.H, top: g.plotT - 4, bottom: g.plotB, points } : null;
    },

    chartSvg(): string {
      if (!this.hasChart) return '';
      const isLight =
        typeof document !== 'undefined' &&
        document.documentElement.getAttribute('data-mode') === 'light';
      const r = this.axisRange;
      const version = `${isLight ? 'l' : 'd'}:${r.from}:${r.to}:${this.intakes.length}:${this.weights.length}:${this.targets?.kcal ?? ''}:${this.summary.average?.kcal ?? ''}`;
      if (this._chartVersion === version && this._chartCache) return this._chartCache;

      const g = this._geometry();
      const { W, H, plotL, plotR, plotB } = g;
      const grid = kcalTicks(g.kcalMax)
        .map((v) => {
          const y = g.yKcal(v).toFixed(1);
          return (
            `<line x1="${plotL}" y1="${y}" x2="${plotR}" y2="${y}" class="text-gray-500" stroke="currentColor" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="2 5" stroke-linecap="round"/>` +
            `<text x="${plotL - 4}" y="${(+y + 4).toFixed(1)}" text-anchor="end" class="text-gray-500" fill="currentColor" font-size="11">${kcalTickLabel(v)}</text>`
          );
        })
        .join('');
      const kgTicks =
        g.trend.length > 0
          ? [g.kgHi, (g.kgHi + g.kgLo) / 2, g.kgLo]
              .map((v) => {
                const y = g.yKg(v);
                const label = Number.isInteger(v) ? String(v) : fr1(v);
                return `<text x="${W - 2}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="text-kinetic-purple" fill="currentColor" font-size="11">${label}</text>`;
              })
              .join('')
          : '';
      const bars = g.bars
        .map(
          (b) =>
            `<rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${Math.max(0, plotB - b.y).toFixed(1)}" rx="${Math.min(3, b.w / 2).toFixed(1)}" class="text-kinetic-neon/100" fill="currentColor" fill-opacity="${isLight ? '0.45' : '0.5'}"/>`,
        )
        .join('');
      const target =
        g.targetY !== null
          ? `<line x1="${plotL}" y1="${g.targetY.toFixed(1)}" x2="${plotR}" y2="${g.targetY.toFixed(1)}" class="text-kinetic-teal" stroke="currentColor" stroke-width="1.25" stroke-dasharray="3 4" stroke-linecap="round"/>`
          : '';
      const coords = g.trend.map((p) => [p.x, p.y] as const);
      const line =
        coords.length >= 2
          ? `<path d="${smoothPath(coords)}" fill="none" class="text-kinetic-surface" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>` +
            `<path d="${smoothPath(coords)}" fill="none" class="text-kinetic-purple" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
          : '';
      const dots = g.trend
        .map(
          (p) =>
            `<circle cx="${p.x.toFixed(1)}" cy="${g.yKg(p.point.weight).toFixed(1)}" r="1.75" class="text-kinetic-purple" fill="currentColor" fill-opacity="0.45"/>`,
        )
        .join('');
      const last = coords.at(-1);
      const lastDot = last
        ? `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4" class="text-kinetic-purple" fill="currentColor"/>`
        : '';
      const svg = `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="${this.chartAlt.replace(/"/g, '')}">
        ${grid}${kgTicks}${bars}${target}${dots}${line}${lastDot}
        <text x="${plotL}" y="${H - 8}" class="text-gray-500" fill="currentColor" font-size="11">${shortDate(r.from)}</text>
        <text x="${plotR}" y="${H - 8}" text-anchor="end" class="text-gray-500" fill="currentColor" font-size="11">${shortDate(r.to)}</text>
      </svg>`;
      this._chartCache = svg;
      this._chartVersion = version;
      return svg;
    },

    // ── Maintenance estimée ───────────────────────────────────────────────────

    get estimate(): MaintenanceEstimate {
      return cached('estimate', this._key, () =>
        estimateMaintenance({
          intakes: this.intakes,
          weights: this.weights,
          range: this.range,
          today: this.today,
          period: this.period,
        }),
      );
    },

    get maintenanceOk(): boolean {
      return this.estimate.ok;
    },

    get maintenanceText(): string {
      const e = this.estimate;
      return e.ok ? maintenanceSentence(e) : '';
    },

    get maintenanceKcalText(): string {
      const e = this.estimate;
      return e.ok ? formatKcal(e.maintenanceKcal) : '';
    },

    get maintenanceTargetText(): string {
      const e = this.estimate;
      return e.ok ? maintenanceTargetSentence(e.maintenanceKcal, this.targets?.kcal) : '';
    },

    get maintenanceWarning(): string {
      const e = this.estimate;
      return e.ok && !e.plausible
        ? 'Résultat peu plausible : vérifie que tes journées sont notées en entier.'
        : '';
    },

    get maintenanceMissing(): string[] {
      const e = this.estimate;
      return e.ok ? [] : e.missing;
    },

    /** Période de l'estimation : « Du 3 mars au 30 mars ». */
    get maintenanceWindow(): string {
      const e = this.estimate;
      return e.ok && e.from && e.to
        ? `Du ${shortDate(e.from)} au ${shortDate(e.to)} · ${e.loggedDays} jours renseignés, ${e.weighIns} pesées`
        : '';
    },
  };
}
