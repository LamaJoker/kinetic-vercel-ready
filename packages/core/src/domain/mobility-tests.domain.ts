/**
 * Mobility Tests — suivi des tests d'amplitude, programmes de plusieurs semaines et
 * compteur de minutes d'étirement par muscle (Récup › Mobilité).
 *
 * Rangé avec mobility.domain dans le lot à la demande « core-mobility »
 * (LAZY_CORE_COMPANIONS) : uniquement des littéraux au chargement. Les tests eux-mêmes
 * (ROM_TESTS : protocole, repères) sont dans mobility-library.domain.ts, avec le reste
 * du contenu vérifié par validateMobilityLibrary().
 *
 * Pur — aucune dépendance, aucun I/O.
 */

import {
  getMobilityRoutine,
  getRomTest,
  routineHoldSecByRegion,
  type MobilityJoint,
  type MobilityLogEntry,
  type MobilityPattern,
  type MobilityRegion,
  type MobilitySourceKey,
  type RomTest,
  type RomTestEntry,
} from './mobility.domain.js';

// ─── Saisies ─────────────────────────────────────────────────────────────────

/** Plafond des saisies synchronisées. */
export const ROM_ENTRIES_MAX = 300;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Saisies lues depuis le stockage : valides seulement, de la plus récente à la plus ancienne. */
export function normalizeRomEntries(raw: unknown): RomTestEntry[] {
  if (!Array.isArray(raw)) return [];
  const ok = raw.filter((e): e is RomTestEntry => {
    if (!e || typeof e !== 'object') return false;
    const x = e as RomTestEntry;
    return (
      typeof x.id === 'string' &&
      typeof x.testId === 'string' &&
      typeof x.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(x.date) &&
      (isNum(x.value) || isNum(x.left) || isNum(x.right))
    );
  });
  return sortEntries(ok);
}

function sortEntries(list: readonly RomTestEntry[]): RomTestEntry[] {
  return [...list].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.updatedAt < b.updatedAt ? 1 : -1,
  );
}

/** Ajoute (ou remplace, même id) une saisie ; tri décroissant, plafonné. */
export function appendRomEntry(
  list: readonly RomTestEntry[],
  entry: RomTestEntry,
  max = ROM_ENTRIES_MAX,
): RomTestEntry[] {
  return sortEntries([...list.filter((e) => e.id !== entry.id), entry]).slice(0, Math.max(0, max));
}

/** Valeur d'une saisie pour comparer : la valeur unique, sinon le côté le moins bon. */
export function romValue(entry: RomTestEntry, test: RomTest): number | null {
  if (isNum(entry.value)) return entry.value;
  const sides = [entry.left, entry.right].filter(isNum);
  if (sides.length === 0) return null;
  const higher = test.measure.kind === 'grade' ? true : test.measure.higherIsBetter;
  return higher ? Math.min(...sides) : Math.max(...sides);
}

/** Écart gauche/droite d'une saisie, signalé au-delà du repère du test (indicatif). */
export function romAsymmetry(
  entry: RomTestEntry,
  test: RomTest | null = getRomTest(entry.testId),
): { diff: number; flagged: boolean } | null {
  if (!isNum(entry.left) || !isNum(entry.right)) return null;
  const diff = Math.round(Math.abs(entry.left - entry.right) * 10) / 10;
  const limit = test?.asymmetryCm;
  return { diff, flagged: limit !== undefined ? diff > limit : diff > 0 };
}

export interface RomTrend {
  /** Saisies du test, de la plus ancienne à la plus récente. */
  points: RomTestEntry[];
  /** Variation entre la première et la dernière saisie (dans le sens « mieux » = positif). */
  change: number | null;
  direction: 'mieux' | 'moins bien' | 'stable' | null;
}

/** Tendance d'un test : saisies dans l'ordre, et sens de la variation. */
export function romTrend(entries: readonly RomTestEntry[], testId: string): RomTrend {
  const test = getRomTest(testId);
  // Chronologique ; même jour : départagé par l'heure de saisie (updatedAt).
  const points = sortEntries(entries.filter((e) => e.testId === testId)).reverse();
  if (!test || points.length < 2) return { points, change: null, direction: null };
  const a = romValue(points[0]!, test);
  const b = romValue(points[points.length - 1]!, test);
  if (a === null || b === null) return { points, change: null, direction: null };
  const higher = test.measure.kind === 'grade' ? true : test.measure.higherIsBetter;
  const change = Math.round((higher ? b - a : a - b) * 10) / 10;
  return {
    points,
    change,
    direction: change > 0 ? 'mieux' : change < 0 ? 'moins bien' : 'stable',
  };
}

function daysBetween(isoDay: string, now: Date): number {
  const [y, m, d] = isoDay.split('-').map(Number);
  const a = Date.UTC(y!, m! - 1, d!);
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((b - a) / 86_400_000);
}

export interface RetestStatus {
  /** Date de la dernière saisie, ou null. */
  last: string | null;
  /** Jours depuis la dernière saisie. */
  days: number | null;
  /** Dans la fenêtre de retest (14 à 28 j). */
  window: boolean;
  /** Au-delà de la fenêtre : « à refaire ». */
  due: boolean;
}

/** Faut-il refaire le test ? Fenêtre conseillée [14, 28] jours, « à refaire » au-delà. */
export function dueForRetest(
  entries: readonly RomTestEntry[],
  testId: string,
  now: Date,
): RetestStatus {
  const test = getRomTest(testId);
  const last = entries
    .filter((e) => e.testId === testId)
    .reduce<string | null>((m, e) => (m === null || e.date > m ? e.date : m), null);
  if (!test || last === null) return { last, days: null, window: false, due: false };
  const days = daysBetween(last, now);
  const [min, max] = test.retestDays;
  return { last, days, window: days >= min && days <= max, due: days > max };
}

/** Message affiché avec les tests : à quoi s'attendre (konrad2024, freitas2018). */
export const ROM_PROGRESS_NOTE =
  'Les premiers gains viennent surtout de la tolérance à l’étirement. Compte 2 à 4 semaines pour un gain mesurable et 6 à 12 pour un gain net.';

/** Seuil « à travailler » des tests en cm (repère indicatif, non vérifié). */
const WORK_BELOW_CM: Readonly<Record<string, number>> = { 'knee-to-wall': 10 };

/**
 * Résultat « à travailler » : sous le repère indicatif d'un test en cm (genou au mur
 * < 10 cm), ou sous la meilleure note d'un test à notes. Null si le test n'a pas de repère.
 */
export function romNeedsWork(entry: RomTestEntry, test: RomTest): boolean | null {
  const v = romValue(entry, test);
  if (v === null) return null;
  if (test.measure.kind === 'grade') {
    return v < Math.max(...test.measure.grades.map((g) => g.value));
  }
  const limit = WORK_BELOW_CM[test.id];
  return limit === undefined ? null : v < limit;
}

/**
 * Moyennes publiées des tests en degrés, pour situer une mesure : angle du tibia en
 * fente ≈ 30° ± 5° chez de jeunes adultes (banwell2019), élévation du bras ≈ 160° chez
 * l'adulte (gill2020). Un repère, pas un diagnostic.
 */
export const ROM_ANGLE_REFERENCE: Readonly<
  Record<string, { mean: number; sd?: number; who: string }>
> = {
  'fente-angle-tibia': { mean: 30, sd: 5, who: 'jeunes adultes en bonne santé' },
  'flexion-epaule-angle': { mean: 160, who: 'adultes' },
};

/**
 * Situe un angle par rapport à la moyenne publiée : « dans la moyenne des jeunes adultes
 * en bonne santé (≈ 30°) », « 12° sous la moyenne des adultes (≈ 160°) ». Null si le test
 * n'a pas de repère ou si la valeur n'est pas un nombre.
 */
export function romReferenceText(testId: string, deg: number): string | null {
  const ref = ROM_ANGLE_REFERENCE[testId];
  if (!ref || !isNum(deg)) return null;
  const band = ref.sd ?? 5;
  const diff = Math.round(deg - ref.mean);
  const where = `la moyenne des ${ref.who} (≈ ${ref.mean}°)`;
  if (Math.abs(diff) <= band) return `Dans ${where}.`;
  return diff < 0 ? `${-diff}° sous ${where}.` : `${diff}° au-dessus de ${where}.`;
}

/** Schémas de mouvement que chaque test concerne (pour l'échauffement suggéré). */
export const ROM_TEST_PATTERNS: Readonly<Record<string, readonly MobilityPattern[]>> = {
  'knee-to-wall': ['squat', 'fente'],
  'squat-profond': ['squat'],
  'toe-touch': ['hinge'],
  'flexion-epaule-mur': ['poussee-v', 'tirage-v'],
  'fente-angle-tibia': ['squat', 'fente'],
  'flexion-epaule-angle': ['poussee-v', 'tirage-v'],
  'rotation-thoracique': ['poussee-v'],
  'thomas-modifie': ['fente', 'hip-thrust'],
};

/**
 * Articulations qui limitent la séance : dernière saisie d'un test « à travailler » ET
 * schéma concerné dans la séance (ex. genou au mur < 10 cm + squat → cheville).
 */
export function limitingJointsFrom(
  entries: readonly RomTestEntry[],
  patterns: readonly MobilityPattern[],
): MobilityJoint[] {
  const out: MobilityJoint[] = [];
  for (const [testId, concerned] of Object.entries(ROM_TEST_PATTERNS)) {
    const test = getRomTest(testId);
    if (!test || !concerned.some((p) => patterns.includes(p))) continue;
    const last = sortEntries(entries.filter((e) => e.testId === testId))[0];
    if (last && romNeedsWork(last, test) === true && !out.includes(test.joint)) {
      out.push(test.joint);
    }
  }
  return out;
}

// ─── Minutes d'étirement par muscle ──────────────────────────────────────────

/** Repères de volume hebdomadaire par muscle (thomas2018, ingram2025). */
export const STRETCH_WEEKLY_MIN = 5;
export const STRETCH_WEEKLY_PLATEAU = 10;
export const STRETCH_PLATEAU_NOTE =
  'Au-delà de 10 min par semaine : bénéfice supplémentaire faible.';

export interface StretchMinutes {
  region: MobilityRegion;
  minutes: number;
  /** Repère de 5 min atteint. */
  reached: boolean;
  /** Au-delà de 10 min : bénéfice supplémentaire faible. */
  beyond: boolean;
}

/**
 * Minutes de maintien étiré par muscle sur les 7 derniers jours (aujourd'hui compris),
 * calculées depuis les doses des routines faites (par côté), au prorata des étapes faites.
 * `regions` vide → tous les muscles travaillés, du plus au moins étiré.
 */
export function weeklyStretchMinutes(
  log: readonly MobilityLogEntry[],
  regions: readonly MobilityRegion[],
  now: Date,
): StretchMinutes[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
  const sec = new Map<MobilityRegion, number>();
  for (const e of log) {
    const t = new Date(e.doneAt).getTime();
    if (Number.isNaN(t) || t < start || t > now.getTime()) continue;
    const r = getMobilityRoutine(e.routineId);
    if (!r) continue;
    const ratio = e.stepsTotal > 0 ? Math.min(1, Math.max(0, e.stepsDone / e.stepsTotal)) : 1;
    for (const [region, s] of routineHoldSecByRegion(r, e.version)) {
      sec.set(region, (sec.get(region) ?? 0) + s * ratio);
    }
  }
  const keys = regions.length
    ? [...regions]
    : [...sec.keys()].sort((a, b) => (sec.get(b) ?? 0) - (sec.get(a) ?? 0) || (a < b ? -1 : 1));
  return keys.map((region) => {
    const minutes = Math.round(((sec.get(region) ?? 0) / 60) * 10) / 10;
    return {
      region,
      minutes,
      reached: minutes >= STRETCH_WEEKLY_MIN,
      beyond: minutes > STRETCH_WEEKLY_PLATEAU,
    };
  });
}

// ─── Programmes sur plusieurs semaines ───────────────────────────────────────

export interface MobilityProgramPhase {
  /** Semaines couvertes [première, dernière], 1 = première semaine. */
  weeks: [number, number];
  /** Consigne de la phase. */
  text: string;
  /** Séances par semaine [min, max]. */
  sessions: [number, number];
  /** Minutes par muscle et par semaine visées, si pertinent. */
  minutes?: [number, number];
  /** Refaire le test en fin de phase. */
  retest?: boolean;
}

export interface MobilityProgram {
  id: string;
  name: string;
  /** Objectif de la liste où le programme est proposé. */
  goal: 'amplitude' | 'souplesse';
  weeks: number;
  intro: string;
  /** Routines qui comptent comme une séance du programme. */
  routineIds: string[];
  phases: MobilityProgramPhase[];
  /** Tests à refaire aux semaines marquées `retest`. */
  testIds: string[];
  /** Après le programme. */
  after: string;
  sources: MobilitySourceKey[];
}

export const MOBILITY_PROGRAMS: readonly MobilityProgram[] = [
  {
    id: 'souplesse-8-semaines',
    name: 'Souplesse 8 semaines',
    goal: 'souplesse',
    weeks: 8,
    intro:
      'On monte le volume peu à peu : c’est le total de minutes par muscle et par semaine qui compte.',
    routineIds: ['souplesse-bas', 'souplesse-haut', 'souplesse-pnf', 'calme-jambes'],
    phases: [
      {
        weeks: [1, 2],
        text: 'Environ 5 min par muscle et par semaine, tension douce (4 à 5 sur 10).',
        sessions: [3, 3],
        minutes: [5, 5],
      },
      {
        weeks: [3, 4],
        text: '6 à 8 min par muscle et par semaine.',
        sessions: [3, 4],
        minutes: [6, 8],
      },
      {
        weeks: [5, 6],
        text: '8 à 10 min par muscle et par semaine.',
        sessions: [4, 5],
        minutes: [8, 10],
      },
      {
        weeks: [7, 8],
        text: '10 min par muscle et par semaine, puis refais tes tests.',
        sessions: [4, 5],
        minutes: [10, 10],
        retest: true,
      },
    ],
    testIds: ['toe-touch', 'thomas-modifie', 'flexion-epaule-mur'],
    after:
      'Ensuite, entretien : 3 à 5 min par muscle sur 1 à 2 séances par semaine (extrapolation, repère indicatif).',
    sources: ['thomas2018', 'ingram2025', 'konrad2024', 'konrad2025', 'garber2011'],
  },
  {
    id: 'squat-profond-6-semaines',
    name: 'Squat profond 6 semaines',
    goal: 'amplitude',
    weeks: 6,
    intro: 'Chevilles et hanches, 3 à 5 fois par semaine, après la séance ou un autre jour.',
    routineIds: ['amplitude-squat'],
    phases: [
      {
        weeks: [1, 3],
        text: 'Routine « Squat plus profond » 3 à 5 fois par semaine. Refais tes tests en fin de semaine 3.',
        sessions: [3, 5],
        retest: true,
      },
      {
        weeks: [4, 6],
        text: 'Même routine, version complète si tu as le temps. Refais tes tests en fin de semaine 6.',
        sessions: [3, 5],
        retest: true,
      },
    ],
    testIds: ['knee-to-wall', 'squat-profond'],
    after:
      'Ensuite, garde 1 à 2 séances par semaine et descends en amplitude complète sur tes squats.',
    sources: ['konrad2024', 'kay2023', 'afonso2021', 'konrad2025'],
  },
];

export function getMobilityProgram(id: string): MobilityProgram | null {
  return MOBILITY_PROGRAMS.find((p) => p.id === id) ?? null;
}

/** Programme suivi (clé MOBILITY_PROGRAM, dernière écriture gagne). */
export interface MobilityProgramState {
  programId: string;
  /** AAAA-MM-JJ. */
  startedAt: string;
  updatedAt: string;
}

export function normalizeProgramState(raw: unknown): MobilityProgramState | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as MobilityProgramState;
  if (typeof s.programId !== 'string' || !getMobilityProgram(s.programId)) return null;
  if (typeof s.startedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.startedAt)) return null;
  return { programId: s.programId, startedAt: s.startedAt, updatedAt: String(s.updatedAt ?? '') };
}

export interface ProgramProgress {
  program: MobilityProgram;
  /** Semaine en cours (1 = première), bornée à la durée du programme. */
  week: number;
  phase: MobilityProgramPhase;
  /** Séances du programme faites cette semaine de programme. */
  done: number;
  /** Programme terminé (au-delà de la dernière semaine). */
  finished: boolean;
  /** Semaine de retest (fin de phase marquée). */
  retestWeek: boolean;
}

/** Avancement : semaine courante depuis la date de début, séances faites cette semaine-là. */
export function programProgress(
  state: MobilityProgramState,
  log: readonly MobilityLogEntry[],
  now: Date,
): ProgramProgress | null {
  const program = getMobilityProgram(state.programId);
  if (!program) return null;
  const days = Math.max(0, daysBetween(state.startedAt, now));
  const raw = Math.floor(days / 7) + 1;
  const week = Math.min(raw, program.weeks);
  const phase =
    program.phases.find((p) => week >= p.weeks[0] && week <= p.weeks[1]) ??
    program.phases[program.phases.length - 1]!;
  const [y, m, d] = state.startedAt.split('-').map(Number);
  // Bornes en jours civils locaux (une semaine d'heure d'été/hiver ne fait pas 7 × 24 h).
  const from = new Date(y!, m! - 1, d! + (week - 1) * 7).getTime();
  const to = new Date(y!, m! - 1, d! + week * 7).getTime();
  const done = log.filter((e) => {
    const t = new Date(e.doneAt).getTime();
    return program.routineIds.includes(e.routineId) && t >= from && t < to;
  }).length;
  return {
    program,
    week,
    phase,
    done,
    finished: raw > program.weeks,
    retestWeek: !!phase.retest && week === phase.weeks[1],
  };
}
