/**
 * Alerte de stagnation par exercice : plateau détecté quand ni l'e1RM ni la
 * meilleure série (charge la plus lourde, puis reps à cette charge) n'ont
 * progressé depuis plusieurs séances. Échauffements, séries chronométrées et
 * séances de plus de 8 semaines ignorés. Pur, zéro I/O.
 */
import { e1rm } from './progression.domain.js';
import {
  isIntensitySet,
  isTimedSet,
  workSetsOf,
  type LoadedSet,
  type TimedFields,
} from './workout-sets.domain.js';
import { isStackEquipment, snapToUsedLoad, usedLoadsOf } from './used-loads.domain.js';

type PlateauSet = LoadedSet & TimedFields & { rpe?: number };
export interface PlateauSession {
  startedAt: string;
  entries: ReadonlyArray<{ exerciseId: string; sets: readonly PlateauSet[] }>;
}

export type PlateauSuggestionId =
  | 'deload'
  | 'reps-range'
  | 'micro-load'
  | 'volume'
  | 'intensify'
  | 'variant';

export interface PlateauSuggestion {
  id: PlateauSuggestionId;
  title: string;
  detail: string;
}

export interface PlateauReport {
  exerciseId: string;
  /** Séances au même niveau, celle du meilleur résultat comprise (≥ 4). */
  sessions: number;
  /** Séance du meilleur résultat (début du plateau). */
  since: string;
  bestE1rm: number;
  topKg: number;
  topReps: number;
  /** Charge la plus lourde de la DERNIÈRE séance : base de la semaine plus légère. */
  lastKg: number;
  /** RPE moyen des séries de travail du plateau (null si non saisi). */
  avgRpe: number | null;
  suggestions: PlateauSuggestion[];
}

export interface PlateauOptions {
  now: number;
  /** Pas de charge de l'exercice (défaut 2,5 kg). */
  incrementKg?: number;
  /** Séances sans progrès pour parler de plateau, meilleure comprise (défaut 4). */
  minSessions?: number;
  /** Matériel de l'exercice (choix de la technique d'intensification). */
  equipment?: string | undefined;
  /** Squat, soulevé de terre, presse : pas de technique d'intensification. */
  lowerBody?: boolean | undefined;
}

/** Contexte de l'exercice pour les pistes (voir `PlateauOptions`). */
export interface PlateauProfile {
  equipment?: string | undefined;
  lowerBody?: boolean | undefined;
  /** Séries de travail par séance pendant le plateau (médiane), 0 si inconnu. */
  workSets?: number | undefined;
  /** Dégressives ou rest-pause déjà notées pendant le plateau. */
  usedIntensity?: boolean | undefined;
  /** Charges déjà notées sur la poulie / machine (plaques de 4-5 kg) : vide sinon. */
  loads?: readonly number[] | undefined;
}

const DAY = 86_400_000;
/** Séances plus anciennes ignorées. */
const WINDOW_DAYS = 56;
/** Dernière séance plus ancienne : pas d'alerte (reprise après une pause). */
const STALE_DAYS = 28;
/** Durée minimale du plateau (première → dernière séance au même niveau). */
const MIN_SPAN_DAYS = 10;
/** Gain d'e1RM sous lequel on parle de bruit (1 %). */
const TOLERANCE = 0.01;

const fmt = (n: number): string =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, ' ');
const roundTo = (n: number, step: number): number => Math.round(n / step) * step;

/**
 * Environ −10 % de `base`, arrondi au pas de charge et toujours STRICTEMENT plus
 * léger que `base` (0 si impossible : on parle alors de séries en moins).
 */
export function lighterKg(base: number, step: number): number {
  if (!(base > 0)) return 0;
  let kg = roundTo(base * 0.9, step);
  if (kg >= base) kg = Math.floor((base - 1e-9) / step) * step;
  return kg > 0 ? Math.round(kg * 100) / 100 : 0;
}

/** Plateau en cours sur l'exercice, ou null. */
export function detectPlateau(
  sessions: readonly PlateauSession[],
  exerciseId: string,
  opts: PlateauOptions,
): PlateauReport | null {
  const { now, incrementKg = 2.5, minSessions = 4 } = opts;
  const notedSets: Array<{ weightKg: number }> = [];
  const perSession: Array<{
    at: string;
    e1: number;
    kg: number;
    reps: number;
    rpes: number[];
    count: number;
    intensity: boolean;
  }> = [];
  for (const s of [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const t = Date.parse(s.startedAt);
    if (!(t >= now - WINDOW_DAYS * DAY && t <= now)) continue;
    const all = s.entries
      .filter((e) => e.exerciseId === exerciseId)
      .flatMap((e) => workSetsOf(e.sets).filter((x) => !isTimedSet(x) && x.reps >= 1));
    // Mini-séries dégressives / rest-pause : ni record, ni RPE moyen (souvent 10).
    const sets = all.filter((x) => !isIntensitySet(x));
    if (sets.length === 0) continue;
    notedSets.push(...sets);
    let e1 = 0,
      kg = -1,
      reps = 0;
    for (const x of sets) {
      e1 = Math.max(e1, e1rm(x.weightKg, x.reps));
      if (x.weightKg > kg || (x.weightKg === kg && x.reps > reps))
        [kg, reps] = [x.weightKg, x.reps];
    }
    perSession.push({
      at: s.startedAt,
      e1,
      kg,
      reps,
      rpes: sets.map((x) => Number(x.rpe)),
      count: sets.length,
      intensity: sets.length < all.length,
    });
  }
  const last = perSession.at(-1);
  if (perSession.length < minSessions || !last || Date.parse(last.at) < now - STALE_DAYS * DAY)
    return null;

  let best = perSession[0]!;
  let start = 0;
  perSession.forEach((s, i) => {
    const progressed =
      s.e1 > best.e1 * (1 + TOLERANCE) ||
      s.kg > best.kg ||
      (s.kg === best.kg && s.reps > best.reps);
    if (i > 0 && progressed) {
      const heavier = s.kg > best.kg || (s.kg === best.kg && s.reps > best.reps);
      best = { ...(heavier ? s : best), e1: Math.max(s.e1, best.e1) };
      start = i;
    }
  });
  const flat = perSession.slice(start);
  // Plusieurs séances le même jour ou presque ne font pas un plateau : au moins 10 jours.
  if (
    flat.length < minSessions ||
    Date.parse(last.at) - Date.parse(flat[0]!.at) < MIN_SPAN_DAYS * DAY
  )
    return null;

  const rpes = flat.flatMap((s) => s.rpes).filter((r) => r >= 5 && r <= 10);
  const avgRpe = rpes.length
    ? Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10
    : null;
  const report: PlateauReport = {
    exerciseId,
    sessions: flat.length,
    since: perSession[start]!.at,
    bestE1rm: best.e1,
    topKg: best.kg,
    topReps: best.reps,
    lastKg: last.kg,
    avgRpe,
    suggestions: [],
  };
  const counts = flat.map((s) => s.count).sort((a, b) => a - b);
  report.suggestions = plateauSuggestions(
    report,
    incrementKg,
    flat.map((s) => s.reps),
    {
      equipment: opts.equipment,
      lowerBody: opts.lowerBody,
      workSets: counts[counts.length >> 1] ?? 0,
      usedIntensity: flat.some((s) => s.intensity),
      loads: isStackEquipment(opts.equipment) ? usedLoadsOf(notedSets) : [],
    },
  );
  return report;
}

/** Pistes concrètes et argumentées, de la plus pertinente à la moins. */
export function plateauSuggestions(
  p: Pick<PlateauReport, 'bestE1rm' | 'topKg' | 'sessions' | 'avgRpe'> & { lastKg?: number },
  incrementKg = 2.5,
  topReps: readonly number[] = [],
  profile: PlateauProfile = {},
): PlateauSuggestion[] {
  const inc = incrementKg > 0 ? incrementKg : 2.5;
  const loaded = p.topKg > 0;
  const out: PlateauSuggestion[] = [];
  const tired = (p.avgRpe ?? 0) >= 8.5;
  const fatigue = tired
    ? `RPE moyen ${fmt(p.avgRpe!)} : la fatigue masque sans doute ta force. `
    : '';
  // −10 % de la charge ACTUELLE (dernière séance), jamais du record : sinon un record
  // ancien à 36 kg proposerait « 32,5 kg » à qui travaille déjà à 32 kg.
  const base = p.lastKg !== undefined && p.lastKg > 0 ? p.lastKg : p.topKg;
  const loads = profile.loads ?? [];
  const lighter = snapToUsedLoad(lighterKg(base, inc), base, loads);
  const pct = Math.round((1 - lighter / base) * 100);
  const deload: PlateauSuggestion = {
    id: 'deload',
    title: 'Semaine plus légère',
    detail:
      loaded && lighter > 0
        ? `${fatigue}Une semaine vers ${fmt(lighter)} kg au lieu de ${fmt(base)} kg (−${pct} %), mêmes reps, puis reprends : on repart souvent plus haut.`
        : `${fatigue}Une semaine avec un tiers de séries en moins, puis reprends : on repart souvent plus haut.`,
  };
  if (tired) out.push(deload);

  const sorted = [...topReps].sort((a, b) => a - b);
  const usual = sorted.length ? sorted[sorted.length >> 1]! : 8;
  if (loaded) {
    const heavy = usual >= 7;
    const [lo, hi] = heavy ? [4, 6] : [8, 10];
    const kgAt = roundTo(p.bestE1rm / (1 + (heavy ? 5 : 9) / 30), inc);
    out.push({
      id: 'reps-range',
      title: `Passe à ${lo}–${hi} reps`,
      detail: `Tu tournes autour de ${usual} reps. Trois ou quatre semaines en ${lo}–${hi} reps (≈ ${fmt(kgAt)} kg) changent le stimulus${heavy ? ' et font travailler la force' : ' et ajoutent du volume utile'}.`,
    });
    const micro = Math.max(0.5, roundTo(inc / 2, 0.25));
    out.push(
      isStackEquipment(profile.equipment)
        ? {
            id: 'micro-load',
            title: 'Une rep de plus avant la plaque suivante',
            detail:
              'Sur une poulie ou une machine, les plaques sautent souvent de 4-5 kg : gagne une rep par séance jusqu’au haut de ta fourchette avant de passer à la plaque suivante (ou ajoute un petit poids aimanté si tu en as un).',
          }
        : {
            id: 'micro-load',
            title: `Micro-charges : +${fmt(micro)} kg`,
            detail: `Plutôt que +${fmt(inc)} kg d'un coup, ajoute ${fmt(micro)} kg (micro-disques, haltères intermédiaires) ou une rep par séance : des petits pas que le corps suit.`,
          },
    );
  } else {
    out.push({
      id: 'micro-load',
      title: 'Ajoute un lest léger',
      detail: `Tu plafonnes à ${usual} reps au poids du corps : un lest de 2,5 à 5 kg, ou une rep de plus par séance, relance la progression.`,
    });
  }
  if (!tired) {
    const volume = volumeSuggestion(profile.workSets ?? 0);
    if (volume) out.push(volume);
    const technique = intensifySuggestion(profile, loaded);
    if (technique) out.push(technique);
  }
  out.push({
    id: 'variant',
    title: 'Change de variante quelques semaines',
    detail:
      'Une variante proche (autre prise, autre matériel) travaille les mêmes muscles sous un autre angle, puis tu reviens plus fort sur l’exercice de base.',
  });
  if (!tired) out.push(deload);
  return out;
}

/**
 * +1 série par séance : le volume est le premier levier de l'hypertrophie
 * (Schoenfeld, Ogborn & Krieger 2017, relation dose-réponse). Seulement sans
 * fatigue notée et jusqu'à 5 séries (au-delà, le gain par série devient faible).
 */
function volumeSuggestion(workSets: number): PlateauSuggestion | null {
  const n = Math.round(workSets);
  if (!(n >= 1 && n <= 5)) return null;
  return {
    id: 'volume',
    title: `Passe à ${n + 1} séries`,
    detail: `Tu fais ${n} série${n > 1 ? 's' : ''} de travail : une de plus pendant 3 à 4 semaines, si tu récupères bien. Le volume est le premier levier de la prise de muscle.`,
  };
}

/**
 * Technique d'intensification sur la DERNIÈRE série, sans fatigue notée :
 * dégressive à la machine ou à la poulie (on change la goupille en 5 s),
 * rest-pause aux haltères, au kettlebell et au poids du corps. Jamais à la
 * barre ni sur les gros mouvements du bas du corps (fatigue, sécurité sans
 * pareur). Efficaces surtout pour gagner du temps à volume égal (Schoenfeld &
 * Grgic 2018 ; Prestes et al. 2019 pour le rest-pause).
 */
function intensifySuggestion(profile: PlateauProfile, loaded: boolean): PlateauSuggestion | null {
  const eq = profile.equipment ?? '';
  if (profile.lowerBody || profile.usedIntensity || eq === 'barbell') return null;
  const log =
    'Note-les via « Technique » : elles comptent dans le volume, pas dans la progression.';
  if (loaded && (eq === 'machine' || eq === 'cable')) {
    return {
      id: 'intensify',
      title: 'Dernière série en dégressive',
      detail: `Dernière série à 1 rep de l’échec, puis −20 à 25 % de charge sans repos, une ou deux fois. ${log}`,
    };
  }
  if (eq === 'dumbbell' || eq === 'kettlebell' || eq === 'bodyweight') {
    return {
      id: 'intensify',
      title: 'Dernière série en rest-pause',
      detail: `Dernière série à 1 rep de l’échec, 15 à 20 s de pause, puis 2 ou 3 mini-séries à la même charge. ${log}`,
    };
  }
  return null;
}

// ─── « Masquer pour cet exercice » ──────────────────────────────────────────

/** Exercice → date (ISO) jusqu'à laquelle l'alerte reste masquée. */
export type PlateauDismissals = Record<string, string>;

/** Durée du masquage (semaines). */
export const PLATEAU_SNOOZE_WEEKS = 3;

export function isPlateauDismissed(
  dismissals: PlateauDismissals | null | undefined,
  exerciseId: string,
  now: number,
): boolean {
  const until = Date.parse(dismissals?.[exerciseId] ?? '');
  return Number.isFinite(until) && until > now;
}

/** Masque l'alerte de l'exercice quelques semaines ; retire les masquages expirés. */
export function dismissPlateau(
  dismissals: PlateauDismissals | null | undefined,
  exerciseId: string,
  now: number,
): PlateauDismissals {
  const next: PlateauDismissals = {};
  for (const [id, until] of Object.entries(dismissals ?? {}))
    if (Date.parse(until) > now) next[id] = until;
  next[exerciseId] = new Date(now + PLATEAU_SNOOZE_WEEKS * 7 * DAY).toISOString();
  return next;
}
