/**
 * Séries par muscle et par semaine, comparées à une plage visée (Progression › Volume).
 *
 * La prise de muscle croît avec le nombre de séries « dures » par muscle et par semaine,
 * avec des rendements décroissants (Schoenfeld, Ogborn & Krieger 2017 ; Pelland et al.
 * 2024). La plage visée vient de l'objectif du profil (goal-guide.domain) ; sans objectif,
 * 10 à 20 séries, la plage la plus citée pour l'hypertrophie.
 *
 * Comptage : celui de la carte des muscles (muscle-map.domain) — séries de travail, 1 pour
 * le muscle principal d'un exercice, ½ pour les secondaires — en moyenne sur 14 jours,
 * plus stable qu'une semaine calendaire (un lundi n'affiche pas « rien cette semaine »).
 * Un groupe réunit des zones de la silhouette (Dos = grands dorsaux + haut du dos) : il
 * prend la plus travaillée, pour ne pas compter deux fois un rowing.
 */
import { goalGuide } from './goal-guide.domain.js';
import type { MuscleMap, MuscleRegion, RegionRhythm } from './muscle-map.domain.js';

/** Fenêtre de calcul (jours) : la moyenne hebdomadaire porte sur 2 semaines. */
export const WEEKLY_VOLUME_DAYS = 14;

/** Plage visée sans objectif connu (séries dures / muscle / semaine). */
export const DEFAULT_WEEKLY_SETS: readonly [number, number] = [10, 20];

/**
 * Au-delà de 10 séries d'un muscle dans une séance, mieux vaut les répartir sur un jour de
 * plus (consensus IUSCA, Schoenfeld et al. 2021).
 */
export const MAX_SESSION_SETS = 10;

/** Durée d'un palier de volume avant de refaire le point (semaines). */
export const VOLUME_CYCLE_WEEKS = 4;

/**
 * Séries à ajouter au plus par palier de 4 semaines : 20 % du volume actuel (même consensus),
 * 2 au minimum — une série de plus sur un exercice fait deux fois par semaine.
 */
export function volumeStep(setsPerWeek: number): number {
  return Math.max(2, Math.floor((Number(setsPerWeek) || 0) * 0.2));
}

export type VolumeZone = 'none' | 'low' | 'ok' | 'high';

export interface VolumeGroup {
  readonly key: string;
  readonly label: string;
  readonly regions: readonly MuscleRegion[];
  /** Exemples d'exercices, pour le conseil « ajoute des séries ». */
  readonly examples: string;
}

/** Les grands groupes suivis (avant-bras, trapèzes, lombaires : travaillés indirectement). */
export const VOLUME_GROUPS: readonly VolumeGroup[] = [
  { key: 'chest', label: 'Pectoraux', regions: ['chest'], examples: 'développé, pompes, écarté' },
  {
    key: 'back',
    label: 'Dos',
    regions: ['lats', 'upper_back'],
    examples: 'tractions, rowing, tirage',
  },
  {
    key: 'shoulders',
    label: 'Épaules',
    regions: ['shoulders', 'rear_delts'],
    examples: 'développé militaire, élévations latérales',
  },
  { key: 'biceps', label: 'Biceps', regions: ['biceps'], examples: 'curl, tractions supination' },
  {
    key: 'triceps',
    label: 'Triceps',
    regions: ['triceps'],
    examples: 'dips, extensions, barre au front',
  },
  { key: 'quads', label: 'Quadriceps', regions: ['quads'], examples: 'squat, presse, fentes' },
  {
    key: 'hamstrings',
    label: 'Ischios',
    regions: ['hamstrings'],
    examples: 'soulevé de terre jambes tendues, leg curl',
  },
  { key: 'glutes', label: 'Fessiers', regions: ['glutes'], examples: 'hip thrust, squat, fentes' },
  { key: 'calves', label: 'Mollets', regions: ['calves'], examples: 'mollets debout ou assis' },
  { key: 'core', label: 'Abdos', regions: ['core'], examples: 'gainage, relevés de jambes' },
];

export interface VolumeRow {
  key: string;
  label: string;
  /** Séries par semaine (moyenne de la fenêtre), arrondies à 0,5. */
  setsPerWeek: number;
  zone: VolumeZone;
  /** Largeurs en % de l'échelle commune : barre, et début / fin de la plage visée. */
  fillPct: number;
  bandStartPct: number;
  bandEndPct: number;
  advice: string;
}

export interface WeeklyVolumeReport {
  target: readonly [number, number];
  /** Libellé de la plage (« 10 à 20 séries / semaine · Prise de muscle »). */
  targetLabel: string;
  rows: VolumeRow[];
  counts: Record<VolumeZone, number>;
  /** Résumé d'une ligne (« 6 dans la plage · 3 en dessous · 1 au-dessus »). */
  summary: string;
  /** Au moins une série de travail localisée dans la fenêtre. */
  hasData: boolean;
}

const half = (n: number): number => Math.round(n * 2) / 2;
const fmt = (n: number): string => String(n).replace('.', ',');

export function volumeZone(setsPerWeek: number, [lo, hi]: readonly [number, number]): VolumeZone {
  if (!(setsPerWeek > 0)) return 'none';
  if (setsPerWeek < lo) return 'low';
  if (setsPerWeek > hi) return 'high';
  return 'ok';
}

function adviceFor(
  group: VolumeGroup,
  v: number,
  zone: VolumeZone,
  [lo, hi]: readonly [number, number],
  maxSession: number,
): string {
  if (zone === 'none') return `Pas travaillé ces 2 semaines (ex. : ${group.examples}).`;
  if (zone === 'low') {
    const missing = Math.max(1, Math.ceil(lo - v));
    const n = Math.min(missing, volumeStep(v));
    const then = n < missing ? `, puis refais le point dans ${VOLUME_CYCLE_WEEKS} semaines` : '';
    return `Ajoute ${n} série${n > 1 ? 's' : ''} par semaine${then} (ex. : ${group.examples}).`;
  }
  if (maxSession > MAX_SESSION_SETS)
    return `Une séance monte à ${fmt(half(maxSession))} séries : au-delà de ${MAX_SESSION_SETS}, répartis-les sur un jour de plus.`;
  if (zone === 'high')
    return `Au-dessus de ${hi} : si la récupération ou les charges baissent, retire quelques séries.`;
  return 'Dans la plage visée.';
}

/**
 * Rapport par groupe musculaire, à partir d'une carte des muscles calculée sur
 * WEEKLY_VOLUME_DAYS jours (buildMuscleMap) et de l'objectif du profil.
 */
export function weeklyVolumeReport(
  map: MuscleMap,
  goal?: unknown,
  rhythm?: ReadonlyMap<MuscleRegion, RegionRhythm>,
): WeeklyVolumeReport {
  const guide = goalGuide(goal);
  const target = guide?.weeklySets ?? DEFAULT_WEEKLY_SETS;
  const values = VOLUME_GROUPS.map((g) =>
    half(Math.max(0, ...g.regions.map((r) => map.regions[r]?.setsPerWeek ?? 0))),
  );
  // Échelle commune : la plage visée tient aux ¾, une valeur plus haute élargit l'échelle.
  const scale = Math.max(target[1] / 0.75, ...values);
  const pct = (n: number): number => Math.round(Math.min(100, (n / scale) * 100) * 10) / 10;
  const counts: Record<VolumeZone, number> = { none: 0, low: 0, ok: 0, high: 0 };
  const rows = VOLUME_GROUPS.map((g, i): VolumeRow => {
    const v = values[i]!;
    const zone = volumeZone(v, target);
    counts[zone] += 1;
    return {
      key: g.key,
      label: g.label,
      setsPerWeek: v,
      zone,
      fillPct: pct(v),
      bandStartPct: pct(target[0]),
      bandEndPct: pct(target[1]),
      advice: adviceFor(
        g,
        v,
        zone,
        target,
        Math.max(0, ...g.regions.map((r) => rhythm?.get(r)?.maxSession ?? 0)),
      ),
    };
  });
  const below = counts.none + counts.low;
  const parts = [`${counts.ok} dans la plage`];
  if (below) parts.push(`${below} en dessous`);
  if (counts.high) parts.push(`${counts.high} au-dessus`);
  return {
    target,
    targetLabel: `${fmt(target[0])} à ${fmt(target[1])} séries / semaine${guide ? ` · ${guide.label}` : ''}`,
    rows,
    counts,
    summary: parts.join(' · '),
    hasData: map.totalSets - map.unmappedSets > 0,
  };
}
