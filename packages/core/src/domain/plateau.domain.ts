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
import { trainsToFailure } from './load-progression.domain.js';
import { isStackEquipment, snapToUsedLoad, usedLoadsOf } from './used-loads.domain.js';

type PlateauSet = LoadedSet & TimedFields & { rpe?: number };
export interface PlateauSession {
  startedAt: string;
  /** Séance ou semaine allégée : ni progrès, ni stagnation (ignorée). */
  lightened?: boolean | undefined;
  entries: ReadonlyArray<{ exerciseId: string; sets: readonly PlateauSet[] }>;
}

export type PlateauSuggestionId =
  | 'deload'
  | 'reps-range'
  | 'micro-load'
  | 'volume'
  | 'intensify'
  | 'reserve'
  | 'variant'
  | 'sleep'
  | 'food'
  | 'effort'
  | 'frequency';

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
  /** Reps en recul net (2 et plus) deux séances de suite à la même charge. */
  declining: boolean;
  /** En recul, ou effort moyen élevé et inhabituel (pas l'échec par habitude). */
  tired: boolean;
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
  /** Séries par semaine du muscle principal (14 jours, muscle-map.domain). */
  weeklySets?: number | undefined;
  /** Charge maximale disponible : aucune piste plus lourde une fois atteinte. */
  maxKg?: number | undefined;
}

/** Contexte de l'exercice pour les pistes (voir `PlateauOptions`). */
export interface PlateauProfile {
  equipment?: string | undefined;
  lowerBody?: boolean | undefined;
  /** Séries de travail par séance pendant le plateau (médiane), 0 si inconnu. */
  workSets?: number | undefined;
  /** Séries par semaine du muscle principal, tous exercices : ajouter ou non du volume. */
  weeklySets?: number | undefined;
  /** Dégressives ou rest-pause déjà notées pendant le plateau. */
  usedIntensity?: boolean | undefined;
  /** Charges déjà notées sur la poulie / machine (plaques de 4-5 kg) : vide sinon. */
  loads?: readonly number[] | undefined;
  /** Va à l'échec par habitude : un effort élevé n'est alors pas un signe de fatigue. */
  failureHabit?: boolean | undefined;
  /** Reps en recul deux séances de suite : fatigue, même en allant à l'échec d'habitude. */
  declining?: boolean | undefined;
  /** Déjà à la charge maximale disponible. */
  atMaxKg?: boolean | undefined;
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
/** Même charge et mêmes reps avec un point d'effort de moins (RPE notée) : un progrès. */
const EASIER_RPE = 1;
/** Arrêt de l'exercice qui remet tout à zéro : on ne compare pas à la force d'avant. */
const PAUSE_DAYS = 21;
/** Recul net : au moins 2 reps de moins que la meilleure, deux séances de suite. */
const DECLINE_REPS = 2;
/** Effort noté plus bas : la série a été écourtée exprès, ce n'est pas un recul. */
const DECLINE_MIN_RPE = 8;
/** RPE moyen à partir duquel l'effort est élevé. */
const HARD_RPE = 8.5;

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
    /** RPE notée de la meilleure série (undefined : non notée). */
    rpe: number | undefined;
    rpes: number[];
    count: number;
    intensity: boolean;
  }> = [];
  let previous = 0;
  for (const s of [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const t = Date.parse(s.startedAt);
    if (!(t >= now - WINDOW_DAYS * DAY && t <= now)) continue;
    const all = s.entries
      .filter((e) => e.exerciseId === exerciseId)
      .flatMap((e) => workSetsOf(e.sets).filter((x) => !isTimedSet(x) && x.reps >= 1));
    // Mini-séries dégressives / rest-pause : ni record, ni RPE moyen (souvent 10).
    const sets = all.filter((x) => !isIntensitySet(x));
    if (sets.length === 0) continue;
    if (previous > 0 && t - previous >= PAUSE_DAYS * DAY) perSession.length = 0;
    previous = t;
    if (s.lightened === true) continue;
    notedSets.push(...sets);
    let e1 = 0,
      kg = -1,
      reps = 0,
      rpe: number | undefined;
    for (const x of sets) {
      e1 = Math.max(e1, e1rm(x.weightKg, x.reps));
      if (x.weightKg > kg || (x.weightKg === kg && x.reps > reps))
        [kg, reps, rpe] = [x.weightKg, x.reps, Number(x.rpe) > 0 ? Number(x.rpe) : undefined];
    }
    perSession.push({
      at: s.startedAt,
      e1,
      kg,
      reps,
      rpe,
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
    const easier =
      s.kg === best.kg &&
      s.reps >= best.reps &&
      s.rpe !== undefined &&
      best.rpe !== undefined &&
      s.rpe <= best.rpe - EASIER_RPE;
    const progressed =
      s.e1 > best.e1 * (1 + TOLERANCE) ||
      s.kg > best.kg ||
      (s.kg === best.kg && s.reps > best.reps) ||
      easier;
    if (i > 0 && progressed) {
      const heavier = s.kg > best.kg || (s.kg === best.kg && s.reps > best.reps) || easier;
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
  const failureHabit = trainsToFailure(perSession.map((s) => s.rpe));
  const declining = flat
    .slice(-2)
    .every(
      (s) =>
        s.kg === best.kg &&
        s.reps <= best.reps - DECLINE_REPS &&
        (s.rpe === undefined || s.rpe >= DECLINE_MIN_RPE),
    );
  const report: PlateauReport = {
    exerciseId,
    sessions: flat.length,
    since: perSession[start]!.at,
    bestE1rm: best.e1,
    topKg: best.kg,
    topReps: best.reps,
    lastKg: last.kg,
    avgRpe,
    declining,
    tired: declining || ((avgRpe ?? 0) >= HARD_RPE && !failureHabit),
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
      weeklySets: opts.weeklySets,
      usedIntensity: flat.some((s) => s.intensity),
      loads: isStackEquipment(opts.equipment) ? usedLoadsOf(notedSets) : [],
      failureHabit,
      declining,
      atMaxKg: Number(opts.maxKg) > 0 && last.kg >= Number(opts.maxKg) - 1e-9,
    },
  );
  return report;
}

/** Effort de la stagnation : élevé, signe de fatigue ou non, et la phrase qui l'explique. */
function effortOf(
  avgRpe: number | null,
  profile: PlateauProfile,
): { hard: boolean; tired: boolean; fatigue: string } {
  if (profile.declining) {
    const fatigue =
      'Tes reps reculent depuis deux séances : la fatigue masque sans doute ta force. ';
    return { hard: true, tired: true, fatigue };
  }
  const hard = (avgRpe ?? 0) >= HARD_RPE;
  const tired = hard && !profile.failureHabit;
  const fatigue = tired
    ? `RPE moyen ${fmt(avgRpe ?? 0)} : la fatigue masque sans doute ta force. `
    : '';
  return { hard, tired, fatigue };
}

/** Muscle peu travaillé : le volume passe devant, c'est là que le gain est le plus grand. */
function volumeOf(hard: boolean, p: PlateauProfile) {
  const volume = hard ? null : volumeSuggestion(p.workSets ?? 0, p.weeklySets);
  return { volume, volumeFirst: (p.weeklySets ?? Infinity) < LOW_WEEKLY_SETS };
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
  const { hard, tired, fatigue } = effortOf(p.avgRpe, profile);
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
  if (hard && !tired && profile.failureHabit) out.push(RESERVE);
  const { volume, volumeFirst } = volumeOf(hard, profile);
  if (volume && volumeFirst) out.push(volume);

  const sorted = [...topReps].sort((a, b) => a - b);
  const usual = sorted.length ? sorted[sorted.length >> 1]! : 8;
  if (loaded) {
    const heavy = usual >= 7;
    const [lo, hi] = heavy ? [4, 6] : [8, 10];
    const kgAt = roundTo(p.bestE1rm / (1 + (heavy ? 5 : 9) / 30), inc);
    if (!(profile.atMaxKg && heavy))
      out.push({
        id: 'reps-range',
        title: `Passe à ${lo}–${hi} reps`,
        detail: `Tu tournes autour de ${usual} reps. Trois ou quatre semaines en ${lo}–${hi} reps (≈ ${fmt(kgAt)} kg) changent le stimulus${heavy ? ' et font travailler la force' : ' et ajoutent du volume utile'}.`,
      });
    const micro = Math.max(0.5, roundTo(inc / 2, 0.25));
    if (!profile.atMaxKg)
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
  if (!hard) {
    if (volume && !volumeFirst) out.push(volume);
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

/** Séries par semaine et par muscle : peu en dessous de 10, assez à partir de 20. */
const LOW_WEEKLY_SETS = 10;
const HIGH_WEEKLY_SETS = 20;

/**
 * Tout à l'échec, tout le temps : aller à l'échec ne fait pas mieux que s'arrêter juste
 * avant (Refalo et al. 2022 ; Robinson et al. 2024 : l'important est d'en être proche) et
 * coûte des reps sur les séries suivantes.
 */
const RESERVE: PlateauSuggestion = {
  id: 'reserve',
  title: 'Garde 1 à 2 reps en réserve',
  detail:
    'Tu vas à l’échec à presque chaque série. Arrête-toi 1 à 2 reps avant sur les premières et garde l’échec pour la dernière : autant de muscle, moins de fatigue, et des reps gagnées sur les séries suivantes.',
};

/**
 * +1 série par séance : la prise de muscle monte avec les séries de la semaine, de moins en
 * moins vite (Schoenfeld, Ogborn & Krieger 2017 ; Pelland et al. 2024). Seulement sans
 * fatigue notée, jusqu'à 5 séries, et jamais quand le muscle a déjà 20 séries par semaine.
 */
function volumeSuggestion(workSets: number, weeklySets?: number): PlateauSuggestion | null {
  const n = Math.round(workSets);
  if (!(n >= 1 && n <= 5) || (weeklySets ?? 0) >= HIGH_WEEKLY_SETS) return null;
  if (weeklySets !== undefined && weeklySets > 0 && weeklySets < LOW_WEEKLY_SETS)
    return {
      id: 'volume',
      title: `Passe à ${n + 1} séries`,
      detail: `Ce muscle reçoit environ ${fmt(Math.round(weeklySets))} séries par semaine, sous les 10 conseillées : une série de plus à chaque séance est ce qui peut rapporter le plus.`,
    };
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

// ─── Vérifier les bases avant de changer l'exercice ─────────────────────────

/** Ce que l'app sait autour de l'exercice ; tout champ absent est ignoré. */
export interface PlateauFacts {
  /** Sommeil moyen des 14 derniers jours (h). */
  sleepHours?: number | null | undefined;
  /** Variation du poids de corps (% par semaine). */
  weightPctPerWeek?: number | null | undefined;
  /** Apports notés sur 14 jours : part de l'objectif calorique, protéines en g/kg. */
  kcalShare?: number | null | undefined;
  proteinPerKg?: number | null | undefined;
  /** Muscle principal : séries par semaine, séances par semaine. */
  weeklySets?: number | undefined;
  perWeek?: number | undefined;
  /** Faux : palier de volume déjà pris, ou séance déjà pleine pour ce muscle. */
  volumeOk?: boolean | undefined;
}

/** Pistes montrées au plus quand une vérification s'ajoute. */
const MAX_SUGGESTIONS = 5;

/** « 6 h 20 » */
function hoursLabel(h: number): string {
  const min = Math.round((h * 60) / 5) * 5;
  const rest = min % 60;
  return `${Math.floor(min / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`;
}

/** Sommeil, alimentation, effort noté, fréquence : dans cet ordre, seulement ce qui cloche. */
function basicChecks(avgRpe: number | null, f: PlateauFacts): PlateauSuggestion[] {
  const out: PlateauSuggestion[] = [];
  const sleep = f.sleepHours ?? null;
  if (sleep !== null && sleep < 7)
    out.push({
      id: 'sleep',
      title: 'Commence par dormir plus',
      detail: `Environ ${hoursLabel(sleep)} par nuit ces deux dernières semaines. Vise 7 h ou plus avant de changer ton entraînement.`,
    });
  const w = f.weightPctPerWeek ?? null;
  if (w !== null && w <= -0.25)
    out.push({
      id: 'food',
      title: 'Tu perds du poids : c’est normal de plafonner',
      detail: `Environ −${fmt(Math.round(-w * 10) / 10)} % par semaine. Garder tes charges est déjà une réussite ; assure au moins 1,6 g de protéines par kg de poids.`,
    });
  else if ((f.kcalShare ?? 1) < 0.85)
    out.push({
      id: 'food',
      title: 'Mange plus près de ton objectif',
      detail: `Tu notes environ ${Math.round((f.kcalShare ?? 1) * 100)} % de tes calories prévues. Sans assez d’énergie, les charges plafonnent : vois Nutrition avant de changer l’exercice.`,
    });
  else if ((f.proteinPerKg ?? 2) < 1.5)
    out.push({
      id: 'food',
      title: 'Monte tes protéines',
      detail: `Environ ${fmt(Math.round((f.proteinPerKg ?? 0) * 10) / 10)} g par kg de poids et par jour. Vise au moins 1,6 g avant de changer l’exercice.`,
    });
  if (avgRpe !== null && avgRpe <= 7)
    out.push({
      id: 'effort',
      title: 'Va un peu plus près de l’échec',
      detail: `RPE moyen ${fmt(avgRpe)} : il te reste 3 reps ou plus. Arrête tes séries 1 à 2 reps avant l’échec, sans changer la charge.`,
    });
  if ((f.weeklySets ?? 0) >= 6 && f.perWeek !== undefined && f.perWeek < 1.5)
    out.push({
      id: 'frequency',
      title: 'Travaille ce muscle deux fois par semaine',
      detail: `${fmt(Math.round(f.weeklySets ?? 0))} séries sur un seul jour : coupe-les en deux séances, tes dernières séries seront plus fraîches.`,
    });
  return out;
}

/**
 * Pistes d'une stagnation, une fois les bases vérifiées dans l'ordre conseillé par Helms,
 * Morgan & Valdez : sommeil, alimentation, effort noté, fréquence, puis seulement volume,
 * reps ou variante. Sans rien à signaler, les pistes ne bougent pas.
 */
export function refineSuggestions(
  p: Pick<PlateauReport, 'avgRpe' | 'suggestions'>,
  facts: PlateauFacts,
): PlateauSuggestion[] {
  const list = p.suggestions.filter((s) => s.id !== 'volume' || facts.volumeOk !== false);
  const checks = basicChecks(p.avgRpe, facts);
  if (checks.length === 0) return list;
  const variant = list.filter((s) => s.id === 'variant');
  const others = list.filter((s) => s.id !== 'variant');
  const room = Math.max(1, MAX_SUGGESTIONS - checks.length - variant.length);
  return [...checks, ...others.slice(0, room), ...variant];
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
