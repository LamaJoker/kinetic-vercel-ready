/**
 * Composition corporelle — logique pure des écrans Corps (Mensurations, Poids, Photos).
 *
 * 1. Taux de masse grasse estimé par la méthode de l'US Navy (Hodgdon & Beckett,
 *    1984), à partir des tours de cou, de taille (et de hanches chez la femme)
 *    et de la taille debout, en centimètres :
 *      homme : 495 / (1,0324 − 0,19077·log10(taille − cou) + 0,15456·log10(hauteur)) − 450
 *      femme : 495 / (1,29579 − 0,35004·log10(taille + hanches − cou) + 0,22100·log10(hauteur)) − 450
 *    C'est une estimation : ±3 à 4 points d'écart avec une mesure de référence (DEXA).
 * 2. Comparateur de photos avant / après : paire par défaut et écart lisible
 *    (« 12 semaines · −3,2 kg »).
 */
import { localIsoDay } from './dated-log.domain.js';
import { byTakenAt, defaultComparePose, photoDay, photosOfPose } from './progress-photos.domain.js';

export type BodySex = 'male' | 'female';

/** Marge d'erreur typique de la méthode US Navy, en points de %. */
export const NAVY_MARGIN_PCT = 3.5;

export interface NavyInput {
  sex: BodySex;
  heightCm: number;
  waistCm: number;
  neckCm: number;
  /** Obligatoire pour une femme. */
  hipsCm?: number | null;
}

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const round1 = (v: number): number => Math.round(v * 10) / 10;

/** % de masse grasse estimé (arrondi à 0,1), ou null si les mesures manquent ou sont incohérentes. */
export function navyBodyFatPct(m: NavyInput): number | null {
  if (!ok(m.heightCm) || !ok(m.waistCm) || !ok(m.neckCm)) return null;
  if (m.heightCm < 100 || m.heightCm > 250) return null;
  let denom: number;
  if (m.sex === 'female') {
    if (!ok(m.hipsCm)) return null;
    const girth = m.waistCm + m.hipsCm - m.neckCm;
    if (girth <= 0) return null;
    denom = 1.29579 - 0.35004 * Math.log10(girth) + 0.221 * Math.log10(m.heightCm);
  } else {
    const girth = m.waistCm - m.neckCm;
    if (girth <= 0) return null;
    denom = 1.0324 - 0.19077 * Math.log10(girth) + 0.15456 * Math.log10(m.heightCm);
  }
  const pct = 495 / denom - 450;
  // Hors de la plage physiologique : mesures probablement erronées.
  if (!Number.isFinite(pct) || pct < 2 || pct > 60) return null;
  return round1(pct);
}

export type BodyFatCategoryKey = 'essential' | 'athletic' | 'fitness' | 'average' | 'high';

export interface BodyFatCategory {
  key: BodyFatCategoryKey;
  label: string;
}

/** Seuils indicatifs (American Council on Exercise) : début de chaque catégorie. */
const CATEGORY_BOUNDS: Record<BodySex, readonly number[]> = {
  male: [6, 14, 18, 25],
  female: [14, 21, 25, 32],
};
const CATEGORIES: readonly BodyFatCategory[] = [
  { key: 'essential', label: 'Très sec' },
  { key: 'athletic', label: 'Athlétique' },
  { key: 'fitness', label: 'En forme' },
  { key: 'average', label: 'Moyen' },
  { key: 'high', label: 'Élevé' },
];

/** Catégorie indicative d'un % de masse grasse. */
export function bodyFatCategory(pct: number, sex: BodySex): BodyFatCategory {
  const bounds = CATEGORY_BOUNDS[sex];
  let i = 0;
  while (i < bounds.length && pct >= bounds[i]!) i++;
  return CATEGORIES[i]!;
}

/** Masse grasse et masse maigre (kg, arrondies à 0,1). */
export function bodyFatMasses(weightKg: number, pct: number): { fatKg: number; leanKg: number } {
  const fat = (weightKg * pct) / 100;
  return { fatKg: round1(fat), leanKg: round1(weightKg - fat) };
}

export interface BodyFatMeasurement {
  date: string;
  waist?: number;
  neck?: number;
  hips?: number;
}

export interface BodyWeightPoint {
  date: string;
  weight: number;
}

export interface BodyFatPoint {
  date: string;
  pct: number;
  weightKg: number | null;
  fatKg: number | null;
  leanKg: number | null;
}

const DAY = 86_400_000;
const dayMs = (iso: string): number => Date.parse(iso.slice(0, 10) + 'T12:00:00Z');

/** Pesée la plus proche d'une date (au plus `maxDays` jours d'écart), sinon null. */
export function nearestWeight(
  weights: readonly BodyWeightPoint[],
  date: string,
  maxDays = 10,
): number | null {
  const t = dayMs(date);
  let best: number | null = null;
  let bestGap = Infinity;
  for (const w of weights) {
    if (!ok(w.weight)) continue;
    const gap = Math.abs(dayMs(w.date) - t);
    if (gap < bestGap) {
      bestGap = gap;
      best = w.weight;
    }
  }
  return bestGap <= maxDays * DAY ? best : null;
}

/** Série chronologique du % estimé : une valeur par mesure complète, avec les masses si une pesée est proche. */
export function bodyFatSeries(
  measurements: readonly BodyFatMeasurement[],
  weights: readonly BodyWeightPoint[],
  profile: { sex: BodySex; heightCm: number } | null,
): BodyFatPoint[] {
  if (!profile) return [];
  const out: BodyFatPoint[] = [];
  for (const m of [...measurements].sort((a, b) => a.date.localeCompare(b.date))) {
    const pct = navyBodyFatPct({
      sex: profile.sex,
      heightCm: profile.heightCm,
      waistCm: m.waist ?? 0,
      neckCm: m.neck ?? 0,
      hipsCm: m.hips ?? null,
    });
    if (pct === null) continue;
    const weightKg = nearestWeight(weights, m.date);
    const masses = weightKg === null ? null : bodyFatMasses(weightKg, pct);
    out.push({
      date: m.date,
      pct,
      weightKg,
      fatKg: masses?.fatKg ?? null,
      leanKg: masses?.leanKg ?? null,
    });
  }
  return out;
}

/** Mesures qui manquent pour l'estimation (libellés français), vide si tout est là. */
export function missingNavyInputs(
  latest: BodyFatMeasurement | null,
  profile: { sex: BodySex; heightCm: number } | null,
): string[] {
  const missing: string[] = [];
  if (!profile || !ok(profile.heightCm)) missing.push('ta taille (profil)');
  if (!ok(latest?.neck)) missing.push('le tour de cou');
  if (!ok(latest?.waist)) missing.push('le tour de taille');
  if (profile?.sex === 'female' && !ok(latest?.hips)) missing.push('le tour de hanches');
  return missing;
}

/**
 * Mesures complètes mais inutilisables (taille ≤ cou, taille de profil
 * improbable, résultat hors plage) : message clair, sinon null.
 */
export function navyInputIssue(
  latest: BodyFatMeasurement | null,
  profile: { sex: BodySex; heightCm: number } | null,
): string | null {
  if (!latest || !profile || missingNavyInputs(latest, profile).length) return null;
  const input: NavyInput = {
    sex: profile.sex,
    heightCm: profile.heightCm,
    waistCm: latest.waist!,
    neckCm: latest.neck!,
    hipsCm: latest.hips ?? null,
  };
  if (navyBodyFatPct(input) !== null) return null;
  if (profile.heightCm < 100 || profile.heightCm > 250)
    return `Ta taille de profil (${Math.round(profile.heightCm)} cm) semble incorrecte : corrige-la pour obtenir l'estimation.`;
  const girth = profile.sex === 'female' ? input.waistCm + (input.hipsCm ?? 0) : input.waistCm;
  if (girth <= input.neckCm)
    return 'Le tour de taille doit être plus grand que le tour de cou : vérifie ta dernière mesure.';
  return 'Ta dernière mesure donne un résultat improbable : vérifie le cou et la taille.';
}

// ─── Comparateur de photos ──────────────────────────────────────────────────

export interface ComparablePhoto {
  id: string;
  takenAt: string;
  label?: string;
  bodyweightKg?: number;
}

/**
 * Paire par défaut : la plus ancienne et la plus récente d'une même pose. Avec `pose`
 * (comparaison pose par pose) : celles de cette pose, null s'il y en a moins de deux.
 * Sans : la pose de la dernière photo si elle en a au moins deux, sinon la pose la plus
 * fournie ; à défaut, la plus ancienne et la plus récente toutes poses confondues.
 * Les photos sans pose (ou à pose inconnue) forment le groupe « sans type ».
 */
export function defaultComparePair(
  photos: readonly ComparablePhoto[],
  pose?: string,
): { beforeId: string; afterId: string } | null {
  if (pose !== undefined) {
    const group = photosOfPose(photos, pose);
    return group.length < 2 ? null : { beforeId: group[0]!.id, afterId: group.at(-1)!.id };
  }
  if (photos.length < 2) return null;
  const sorted = byTakenAt(photos);
  const best = defaultComparePose(sorted);
  const group = best === null ? sorted : photosOfPose(sorted, best);
  return { beforeId: group[0]!.id, afterId: group.at(-1)!.id };
}

/** Durée entre deux dates : « 5 jours », « 12 semaines », « 7 mois ». */
export function durationLabel(fromIso: string, toIso: string): string {
  const days = Math.round(Math.abs(dayMs(toIso) - dayMs(fromIso)) / DAY);
  if (days === 0) return 'le même jour';
  if (days < 14) return days === 1 ? '1 jour' : `${days} jours`;
  if (days < 182) return `${Math.round(days / 7)} semaines`;
  const months = Math.round(days / 30.44);
  if (months < 24) return `${months} mois`;
  return `${Math.round(days / 365.25)} ans`;
}

/** Variation signée en français : « −3,2 kg », « +0,4 kg », « 0,0 kg ». */
export function signedKg(delta: number): string {
  const abs = Math.abs(delta).toFixed(1).replace('.', ',');
  if (abs === '0,0') return '0,0 kg';
  return (delta > 0 ? '+' : '−') + abs + ' kg';
}

/**
 * Écart entre deux photos : « 12 semaines · −3,2 kg ». Le poids vient de la
 * photo, sinon de la pesée la plus proche ; absent si l'un des deux manque.
 */
export function photoGapLabel(
  before: ComparablePhoto,
  after: ComparablePhoto,
  weights: readonly BodyWeightPoint[] = [],
): string {
  const parts = [durationLabel(photoDay(before.takenAt), photoDay(after.takenAt))];
  const wOf = (p: ComparablePhoto) =>
    ok(p.bodyweightKg) ? p.bodyweightKg : nearestWeight(weights, photoDay(p.takenAt), 4);
  const wb = wOf(before);
  const wa = wOf(after);
  if (wb !== null && wa !== null) parts.push(signedKg(wa - wb));
  return parts.join(' · ');
}

/** Position du curseur du comparateur (0–100 %) depuis une abscisse dans le cadre. */
export function splitPercent(x: number, left: number, width: number): number {
  if (!(width > 0)) return 50;
  const p = ((x - left) / width) * 100;
  return Math.round(Math.max(0, Math.min(100, p)) * 10) / 10;
}

/** Bornes plausibles d'un poids corporel adulte (pesée comme objectif), en kg. */
export const BODYWEIGHT_MIN_KG = 30;
export const BODYWEIGHT_MAX_KG = 300;

/** Objectif de poids renseigné (nombre > 0) ; vide, nul ou invalide → `null`. */
export function goalWeightValue(goal: unknown): number | null {
  const g = typeof goal === 'number' ? goal : Number.NaN;
  return Number.isFinite(g) && g > 0 ? g : null;
}

/**
 * Objectif de poids hors des bornes plausibles (négatif compris) : message à afficher,
 * sinon `null` (champ vide ou 0 = pas d'objectif).
 * Ex. 15 → « Objectif peu plausible : 15 kg. Vérifie la valeur. »
 */
export function goalWeightIssue(goal: unknown): string | null {
  const g = typeof goal === 'number' && Number.isFinite(goal) && goal !== 0 ? goal : null;
  if (g === null || (g >= BODYWEIGHT_MIN_KG && g <= BODYWEIGHT_MAX_KG)) return null;
  const kg = String(Math.round(g * 10) / 10).replace('.', ',');
  return `Objectif peu plausible : ${kg} kg. Vérifie la valeur.`;
}

// ─── Objectif de poids ──────────────────────────────────────────────────────

export interface GoalProgress {
  /** Avancée 0–100 dans le sens de l'objectif (s'en éloigner donne 0). */
  pct: number;
  /** Objectif atteint (à 0,1 kg près) ou dépassé dans le bon sens. */
  reached: boolean;
  /** Distance à l'objectif (kg, arrondie à 0,1) : reste à faire, ou dépassement si atteint. */
  remainingKg: number;
  /** Une baisse rapproche de l'objectif (objectif sous le poids de départ). */
  goodWhenDown: boolean;
}

/** Tolérance « objectif atteint » (kg). */
const GOAL_TOLERANCE_KG = 0.1;

/**
 * Progression SIGNÉE vers l'objectif : le sens vient de objectif − départ (perte ou prise).
 * Ex. départ 80, objectif 76, actuel 83 → 0 %, pas atteint (on s'éloigne) ;
 * départ 90, objectif 80, actuel 85 → 50 % ; actuel 79 → atteint (dépassé de 1 kg).
 */
export function goalProgress(input: {
  startKg: number;
  latestKg: number;
  goalKg: number;
}): GoalProgress {
  const { startKg, latestKg, goalKg } = input;
  const dir = Math.sign(goalKg - startKg);
  const span = Math.abs(goalKg - startKg);
  const remainingKg = round1(Math.abs(goalKg - latestKg));
  const passed = dir !== 0 && (latestKg - goalKg) * dir >= 0;
  const reached = Math.abs(goalKg - latestKg) <= GOAL_TOLERANCE_KG + 1e-9 || passed;
  const moved = (latestKg - startKg) * dir;
  const pct = reached ? 100 : span > 0 ? Math.max(0, Math.min(100, (moved / span) * 100)) : 0;
  return { pct, reached, remainingKg, goodWhenDown: goalKg < startKg };
}

// ─── Bornes de saisie ───────────────────────────────────────────────────────

/** Bornes plausibles du % de masse grasse saisi. */
export const BODY_FAT_PCT_MIN = 3;
export const BODY_FAT_PCT_MAX = 60;

/** Bornes plausibles de chaque tour mesuré (cm), clés des mensurations. */
export const MEASUREMENT_BOUNDS_CM: Readonly<Record<string, readonly [number, number]>> = {
  neck: [20, 70],
  shoulders: [70, 200],
  chest: [50, 200],
  waist: [40, 200],
  hips: [50, 200],
  leftBicep: [15, 70],
  rightBicep: [15, 70],
  leftThigh: [25, 100],
  rightThigh: [25, 100],
  leftCalf: [15, 70],
  rightCalf: [15, 70],
};

const frNum = (v: number): string => String(Math.round(v * 10) / 10).replace('.', ',');

/**
 * Valeur saisie hors de [min, max] : message en français, sinon null (vide = pas d'erreur).
 * Entier trop grand d'un facteur 10 → on suggère la virgule oubliée (« 776 kg … (77,6 ?) »).
 */
function rangeIssue(value: unknown, min: number, max: number, unit: string): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return null;
  if (value >= min && value <= max) return null;
  const shown = `${frNum(value)}${unit === '%' ? ' %' : ' ' + unit}`;
  const range = `entre ${frNum(min)} et ${frNum(max)} ${unit}`;
  if (value > max) {
    // Virgule oubliée : nombre entier dont le dixième est plausible (776 → 77,6).
    const tenth = value / 10;
    return Number.isInteger(value) && tenth >= min && tenth <= max
      ? `${shown}, c'est beaucoup : vérifie la virgule (${frNum(tenth)} ?)`
      : `${shown}, c'est beaucoup : saisis une valeur ${range}.`;
  }
  return `${shown}, c'est peu : saisis une valeur ${range}.`;
}

/** Poids saisi hors de 30–300 kg : message, sinon null. Ex. 776 → « 776 kg, c'est beaucoup : vérifie la virgule (77,6 ?) ». */
export function bodyweightIssue(kg: unknown): string | null {
  return rangeIssue(kg, BODYWEIGHT_MIN_KG, BODYWEIGHT_MAX_KG, 'kg');
}

/** % de masse grasse saisi hors de 3–60 % : message, sinon null. */
export function bodyFatPctIssue(pct: unknown): string | null {
  return rangeIssue(pct, BODY_FAT_PCT_MIN, BODY_FAT_PCT_MAX, '%');
}

/** Tour mesuré hors de la plage de sa zone : message, sinon null (zone inconnue : null). */
export function measurementIssue(key: string, cm: unknown): string | null {
  const b = MEASUREMENT_BOUNDS_CM[key];
  return b ? rangeIssue(cm, b[0], b[1], 'cm') : null;
}

/** Poids de départ des boutons − / + quand le champ est vide et qu'aucune pesée n'existe. */
const STEP_DEFAULT_KG = 75;

/**
 * Pesée après un appui sur − / + (pas de 0,1 kg, bornée à 30–300 kg).
 * Champ vide, illisible ou hors bornes (776 : virgule oubliée) : on repart de la
 * dernière pesée (sinon 75 kg) au lieu de sauter silencieusement à une borne.
 */
export function stepBodyweight(current: unknown, dir: number, latestKg: number | null): number {
  const cur =
    typeof current === 'number'
      ? current
      : Number(
          String(current ?? '')
            .trim()
            .replace(',', '.'),
        );
  const plausible =
    String(current ?? '').trim() !== '' &&
    Number.isFinite(cur) &&
    cur >= BODYWEIGHT_MIN_KG &&
    cur <= BODYWEIGHT_MAX_KG;
  const base = plausible ? cur : (latestKg ?? STEP_DEFAULT_KG);
  const next = Math.round((base + dir * 0.1) * 10) / 10;
  return Math.max(BODYWEIGHT_MIN_KG, Math.min(BODYWEIGHT_MAX_KG, next));
}

/**
 * Premier jour LOCAL (« AAAA-MM-JJ ») d'une période de `days` jours finissant aujourd'hui :
 * fenêtres « 30 j / 90 j / 1 an » des pages Poids et Mensurations (comparaison de chaînes,
 * juste dans tous les fuseaux et aux changements d'heure).
 */
export function periodStartDay(days: number, now: Date = new Date()): string {
  return localIsoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
}

// ─── Indicateurs ────────────────────────────────────────────────────────────

/** Repère usuel du rapport tour de taille / taille (au-delà : risque cardio-métabolique accru). */
export const WAIST_TO_HEIGHT_MARK = 0.5;

/** Rapport tour de taille / taille, arrondi à 0,01 ; null si une mesure manque. */
export function waistToHeight(waistCm: unknown, heightCm: unknown): number | null {
  if (!ok(waistCm) || !ok(heightCm)) return null;
  return Math.round((waistCm / heightCm) * 100) / 100;
}

/** Évolution de la masse maigre : premier et dernier point qui en ont une (au moins deux). */
export function leanMassChange(
  series: readonly BodyFatPoint[],
): { deltaKg: number; fromDate: string; toDate: string } | null {
  const withLean = series.filter((p) => p.leanKg !== null);
  if (withLean.length < 2) return null;
  const first = withLean[0]!;
  const last = withLean.at(-1)!;
  return {
    deltaKg: round1(last.leanKg! - first.leanKg!),
    fromDate: first.date,
    toDate: last.date,
  };
}
