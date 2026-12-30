/**
 * Programs Catalog — programmes pré-écrits basés sur des protocoles éprouvés.
 *
 * Chaque programme est décrit comme une suite de séances qui prennent un 1RM
 * de référence pour les big lifts et calculent les charges en % 1RM.
 *
 * Sources, vérifiées séance par séance (tests/unit/programs-catalog.test.ts) :
 *   - Jim Wendler — 5/3/1, « Boring But Big »
 *     https://jimwendler.com/blogs/jimwendler-com/101077382-boring-but-big
 *     https://thefitness.wiki/5-3-1-primer/
 *   - Mark Rippetoe — Starting Strength (3rd ed, 2011)
 *     https://barbell-logic.com/starting-strength-novice-linear-progression/
 *     https://legionathletics.com/starting-strength-program
 *     https://liftosaur.com/programs/ss1
 *   - Cody Lefever — GZCLP
 *     https://thefitness.wiki/routines/gzclp/
 *   - Madcow 5x5, d'après Bill Starr : la page d'origine
 *     https://www.oocities.org/elitemadcow1/5x5_Program/Linear_5x5.htm
 *   - nSuns 5/3/1 LP, 4 jours : la feuille d'origine
 *     https://docs.google.com/spreadsheets/d/1O0scKzbV22jNs3yYcNYymon4fsY7b7PQbWPjstorM4o/edit
 *
 * Pur — aucune dépendance, aucun I/O.
 */

// ─── Types ───────────────────────────────────────────────────────────────────

export type LiftKey = 'squat' | 'bench' | 'deadlift' | 'overhead_press' | 'row';

/** Nom affiché de chaque mouvement ; il sert aussi à nommer les séances qui lui sont consacrées. */
export const LIFT_NAMES: Readonly<Record<LiftKey, string>> = {
  squat: 'Squat',
  bench: 'Développé couché',
  deadlift: 'Soulevé de terre',
  overhead_press: 'Développé militaire',
  row: 'Rowing barre',
};

/** Exercice du catalogue (exercises.v1.json) de chaque mouvement de référence. */
export const LIFT_EXERCISES: Readonly<Record<LiftKey, string>> = {
  squat: 'sq',
  bench: 'bp',
  deadlift: 'dl',
  overhead_press: 'ohp',
  row: 'row',
};

export interface ProgramSetSpec {
  /** Fraction de la base du mouvement de référence (1RM × trainingMaxFactor). */
  intensity: number;
  reps: number;
  /** Vrai si l'utilisateur doit pousser jusqu'à l'échec ou +AMRAP (As Many Reps As Possible). */
  amrap?: boolean;
}

export interface ProgramExerciseSpec {
  /** Big lift référence : on calcule la charge à partir du 1RM de cette lift. */
  liftRef: LiftKey;
  /** Variante du mouvement (soulevé sumo, squat avant…), id du catalogue. Absent : lui-même. */
  exerciseId?: string;
  /** Sets prescrits dans l'ordre. */
  sets: ProgramSetSpec[];
}

/** Complément du programme d'origine (tirage, abdominaux, bras) : sans charge calculée. */
export interface ProgramExtraSpec {
  exerciseId: string;
  sets: number;
  reps: number;
  /** Dernière série au maximum de répétitions. */
  amrap?: boolean;
}

export interface ProgramSessionSpec {
  /** Sans jour de la semaine : le planning place la séance, et la déplace au besoin. */
  name: string;
  exercises: ProgramExerciseSpec[];
  extras?: ProgramExtraSpec[];
}

export interface ProgramWeekSpec {
  /** Numéro de semaine (1-indexé). */
  index: number;
  label: string;
  sessions: ProgramSessionSpec[];
  /** Semaine de récupération : ses séances sont allégées, jamais une référence. */
  light?: true;
  /** Madcow : série la plus lourde de la semaine, en part de la base (1.025 ** (semaine − 4)). */
  growth?: number;
}

export interface ProgramCatalogEntry {
  id: string;
  name: string;
  durationWeeks: number;
  daysPerWeek: number;
  level: 'beginner' | 'intermediate' | 'advanced';
  /**
   * Coefficient training-max : 5/3/1 utilise 0.9 × 1RM "vrai" comme base.
   * Starting Strength part du 1RM direct (1.0), Madcow du 5RM (0.86).
   */
  trainingMaxFactor: number;
  /** Le principe en quelques mots, pour la liste ; `description` l'explique. */
  summary: string;
  description: string;
  weeks: ProgramWeekSpec[];
  citation: string;
}

export interface OneRepMaxes {
  squat?: number;
  bench?: number;
  deadlift?: number;
  overhead_press?: number;
  row?: number;
}

// ─── Programmes ─────────────────────────────────────────────────────────────

/**
 * 5/3/1 BBB (Boring But Big) — Jim Wendler, 4 semaines.
 *
 * Cycle : 65/75/85 → 70/80/90 → 75/85/95 → semaine allégée.
 * BBB : 5x10 @ 50% TM en accessoire après les sets principaux (pas en semaine allégée), puis
 * « Lat work 5x10 » les jours de développé et « Abs 5 sets » les jours de squat et de soulevé.
 */
const FIVE_THREE_ONE: ProgramCatalogEntry = {
  id: '531-bbb',
  name: '5/3/1 BBB',
  durationWeeks: 4,
  daysPerWeek: 4,
  level: 'intermediate',
  trainingMaxFactor: 0.9,
  summary: 'Une barre lourde, puis du volume léger',
  description:
    '4 jours/semaine, charges calées sur 90 % de ton vrai 1RM (ton « max d’entraînement »). Série marquée « + » : fais le plus de répétitions possible. Viennent ensuite 5 × 10 légers, pour le volume, puis du tirage ou des abdominaux. À chaque cycle de 4 semaines : +2.5 kg pour les développés, +5 kg pour le squat et le soulevé de terre.',
  citation: 'Jim Wendler — 5/3/1 for Powerlifting (2009)',
  weeks: /* @__PURE__ */ makeBbbWeeks(),
};

function makeBbbWeeks(): ProgramWeekSpec[] {
  const lifts: LiftKey[] = ['overhead_press', 'deadlift', 'bench', 'squat'];
  const light: ProgramSetSpec[] = Array.from({ length: 5 }, () => ({ intensity: 0.5, reps: 10 }));
  /** Trois séries en montant, les mêmes pour chaque mouvement ; `max` : la dernière au maximum. */
  const week = (
    index: number,
    label: string,
    main: readonly (readonly [intensity: number, reps: number])[],
    max = true,
  ): ProgramWeekSpec => ({
    index,
    label: `Semaine ${index} — ${label}`,
    ...(!max && { light: true }),
    sessions: lifts.map((lift) => ({
      name: LIFT_NAMES[lift],
      exercises: [
        oneLift(
          lift,
          main.map(([intensity, reps], i) => ({ intensity, reps, amrap: max && i === 2 })),
        ),
        ...(max ? [oneLift(lift, light)] : []),
      ],
      ...(max && { extras: [extra(upper(lift) ? 'lat' : 'situp', 5, 10)] }),
    })),
  });
  return [
    week(1, '5/5/5+', [
      [0.65, 5],
      [0.75, 5],
      [0.85, 5],
    ]),
    week(2, '3/3/3+', [
      [0.7, 3],
      [0.8, 3],
      [0.9, 3],
    ]),
    week(3, '5/3/1+', [
      [0.75, 5],
      [0.85, 3],
      [0.95, 1],
    ]),
    // Repos actif : technique uniquement, jamais à l'échec.
    week(
      4,
      'Allégée',
      [
        [0.4, 5],
        [0.5, 5],
        [0.6, 5],
      ],
      false,
    ),
  ];
}

/**
 * Starting Strength — 3 jours/semaine, full body alternant A/B.
 * Progression linéaire (program-progress.domain) : +5 livres, soit 2,5 kg, par séance réussie.
 */
const STARTING_STRENGTH: ProgramCatalogEntry = {
  id: 'starting-strength',
  name: 'Starting Strength',
  durationWeeks: 12,
  daysPerWeek: 3,
  level: 'beginner',
  trainingMaxFactor: 1.0,
  summary: 'Corps entier, plus lourd à chaque séance',
  description:
    '3 jours/semaine, corps entier, +2.5 kg à chaque séance réussie, mouvement par mouvement. Répétitions manquées : même charge ; deux séances de suite, −10 %. Idéal pour débuter. Départ à 80 % du 1RM (environ 5 répétitions).',
  citation: 'Mark Rippetoe — Starting Strength (3rd ed, 2011)',
  weeks: /* @__PURE__ */ makeStartingStrengthWeeks(),
};

function makeStartingStrengthWeeks(): ProgramWeekSpec[] {
  // Sur 12 semaines on alterne A (Squat / Bench / Deadlift) et B (Squat / OHP / Power Clean ≈ Row).
  const threeByFive = Array.from({ length: 3 }, () => ({ intensity: 0.8, reps: 5 }));
  const a: ProgramSessionSpec = {
    name: 'Corps entier A',
    exercises: [
      oneLift('squat', threeByFive),
      oneLift('bench', threeByFive),
      oneLift('deadlift', [{ intensity: 0.82, reps: 5 }]),
    ],
  };
  const b: ProgramSessionSpec = {
    name: 'Corps entier B',
    exercises: [
      oneLift('squat', threeByFive),
      oneLift('overhead_press', threeByFive),
      oneLift('row', threeByFive),
    ],
  };
  return Array.from({ length: 12 }, (_, i) => ({
    index: i + 1,
    label: `Semaine ${i + 1}`,
    sessions: i % 2 === 0 ? [a, b, a] : [b, a, b],
  }));
}

/**
 * GZCLP — Cody Lefever, progression linéaire pour débuter (thefitness.wiki, Lift Vault).
 * Tier 1 : 5x3 (T1), Tier 2 : 3x10 (T2), Tier 3 : 3x15 (T3, un tirage : poulie puis haltères).
 */
const GZCLP: ProgramCatalogEntry = {
  id: 'gzclp',
  name: 'GZCLP',
  durationWeeks: 12,
  daysPerWeek: 4,
  level: 'beginner',
  trainingMaxFactor: 0.85,
  summary: 'Un mouvement lourd, un modéré, un léger',
  description:
    'Force et volume : un mouvement lourd en 5 × 3, un second modéré en 3 × 10, puis un tirage léger en 3 × 15. Toutes les répétitions réussies : +5 kg pour le bas du corps, +2.5 kg pour le haut. Sinon, même charge et moins de répétitions par série : 6 × 2 puis 10 × 1, ou 3 × 8 puis 3 × 6.',
  citation: 'Cody Lefever — GZCLP (/r/weightroom, 2013)',
  weeks: /* @__PURE__ */ makeGzclpWeeks(),
};

function makeGzclpWeeks(): ProgramWeekSpec[] {
  // 4 séances/semaine, rotation A1/B1/A2/B2 sur 4 jours
  const day = (t1: LiftKey, t2: LiftKey, t3: string): ProgramSessionSpec => ({
    name: `${LIFT_NAMES[t1]} lourd`,
    exercises: [
      oneLift(t1, [
        { intensity: 0.85, reps: 3 },
        { intensity: 0.85, reps: 3 },
        { intensity: 0.85, reps: 3 },
        { intensity: 0.85, reps: 3 },
        { intensity: 0.85, reps: 3, amrap: true },
      ]),
      oneLift(t2, [
        { intensity: 0.65, reps: 10 },
        { intensity: 0.65, reps: 10 },
        { intensity: 0.65, reps: 10 },
      ]),
    ],
    extras: [extra(t3, 3, 15, true)],
  });
  return Array.from({ length: 12 }, (_, i) => ({
    index: i + 1,
    label: `Semaine ${i + 1}`,
    sessions: [
      day('squat', 'bench', 'lat'),
      day('overhead_press', 'deadlift', 'row_db'),
      day('bench', 'squat', 'lat'),
      day('deadlift', 'overhead_press', 'row_db'),
    ],
  }));
}

/**
 * Madcow 5x5 — Bill Starr (variante intermédiaire), comme la page d'origine l'écrit.
 *
 * Ses pourcentages portent sur la série de 5 la plus lourde du lundi (« top set of 5 »), par
 * sauts de 12,5 %. Le 5RM du moment (≈ 86 % du 1RM, charte RTS) est atteint en semaine 4, puis
 * +2,5 % par semaine : le triple du vendredi est « always the next week's Monday set of 5 ».
 */
const MADCOW: ProgramCatalogEntry = {
  id: 'madcow-5x5',
  name: 'Madcow 5x5',
  durationWeeks: 12,
  daysPerWeek: 3,
  level: 'intermediate',
  trainingMaxFactor: 0.86,
  summary: 'Lourd, léger, puis un record à tenter',
  description:
    'D’après la méthode de Bill Starr, 3 jours/semaine. Jour lourd : 5 séries de 5 en montant. Jour léger : le squat s’arrête plus tôt. Jour de record : une série de 3 à +2.5 %, qui devient ta plus lourde série de 5 la semaine d’après. Tu retrouves ton maximum actuel sur 5 répétitions (86 % du 1RM) en semaine 4 ; ensuite, un record par semaine. Raté : la charge attend que tu réussisses.',
  citation: 'Bill Starr — Strongest Shall Survive (1976) / Madcow (geocities.com/elitemadcow1)',
  weeks: /* @__PURE__ */ makeMadcowWeeks(),
};

function makeMadcowWeeks(): ProgramWeekSpec[] {
  return Array.from({ length: 12 }, (_, i) => {
    /** Série de 5 la plus lourde de la semaine, en part du 5RM de départ. */
    const top = 1.025 ** (i - 3);
    const fives = (...shares: number[]): ProgramSetSpec[] =>
      shares.map((share) => ({ intensity: share * top, reps: 5 }));
    const heavy = fives(0.5, 0.625, 0.75, 0.875, 1);
    const own = fives(0.625, 0.75, 0.875, 1);
    const record = [
      ...heavy.slice(0, 4),
      { intensity: 1.025 * top, reps: 3 },
      { intensity: 0.75 * top, reps: 8 },
    ];
    const main: LiftKey[] = ['squat', 'bench', 'row'];
    return {
      index: i + 1,
      label: `Semaine ${i + 1}`,
      growth: top,
      sessions: [
        {
          name: 'Jour lourd',
          exercises: main.map((lift) => oneLift(lift, heavy)),
          extras: [extra('hyper_ext', 2, 10), extra('situp', 4, 10)],
        },
        {
          name: 'Jour léger',
          exercises: [
            oneLift('squat', fives(0.5, 0.625, 0.75, 0.75)),
            oneLift('overhead_press', own),
            oneLift('deadlift', own),
          ],
          extras: [extra('situp', 3, 10)],
        },
        {
          name: 'Jour de record',
          exercises: main.map((lift) => oneLift(lift, record)),
          extras: [extra('dip', 3, 8), extra('curl_bb', 3, 8), extra('skull', 3, 8)],
        },
      ],
    };
  });
}

/**
 * nSuns 5/3/1 LP, 4 jours — comme la feuille d'origine : 9 séries du mouvement du jour, puis
 * 8 séries plus légères d'un second (« T2 »), en pourcentage du mouvement dont il est proche.
 */
const NSUNS: ProgramCatalogEntry = {
  id: 'nsuns-531-lp',
  name: 'nSuns 5/3/1 LP',
  durationWeeks: 8,
  daysPerWeek: 4,
  level: 'intermediate',
  trainingMaxFactor: 0.9,
  summary: 'Deux mouvements, beaucoup de séries',
  description:
    'Version du 5/3/1 avec bien plus de volume : 9 séries du mouvement du jour, puis 8 plus légères d’un second. Série marquée « + » : le plus de répétitions possible. Celle à 95 % règle la semaine suivante : +2.5 kg dès 2 répétitions, jusqu’à +5 kg pour le développé couché et +7.5 kg pour le squat et le soulevé de terre à partir de 6. Ajoute ce que tu veux de léger : dos, bras, abdominaux.',
  citation: 'reddit.com/r/nSuns — feuille 5/3/1 LP 4 jours, d’après Wendler',
  weeks: /* @__PURE__ */ makeNsunsWeeks(),
};

function makeNsunsWeeks(): ProgramWeekSpec[] {
  /** « 65×8 75×6 85×1+ » → séries. */
  const sets = (text: string): ProgramSetSpec[] =>
    text.split(' ').map((one) => {
      const [percent, reps] = one.split('×') as [string, string];
      return {
        intensity: Number(percent) / 100,
        reps: parseInt(reps, 10),
        ...(reps.endsWith('+') && { amrap: true }),
      };
    });
  const second = '50×6 60×5 70×3 70×5 70×7 70×4 70×6 70×8';
  const sessions: ProgramSessionSpec[] = [
    {
      name: 'Développé couché volume',
      exercises: [
        oneLift('bench', sets('65×8 75×6 85×4 85×4 85×4 80×5 75×6 70×7 65×8+')),
        oneLift('overhead_press', sets(second)),
      ],
    },
    {
      name: LIFT_NAMES.squat,
      exercises: [
        oneLift('squat', sets('75×5 85×3 95×1+ 90×3 85×3 80×3 75×5 70×5 65×5+')),
        oneLift('deadlift', sets(second.replace('6', '5')), 'sumo'),
      ],
    },
    {
      name: 'Développé couché lourd',
      exercises: [
        oneLift('bench', sets('75×5 85×3 95×1+ 90×3 85×5 80×3 75×5 70×3 65×5+')),
        oneLift('bench', sets('40×6 50×5 60×3 60×5 60×7 60×4 60×6 60×8'), 'cgbp'),
      ],
    },
    {
      name: LIFT_NAMES.deadlift,
      exercises: [
        oneLift('deadlift', sets('75×5 85×3 95×1+ 90×3 85×3 80×3 75×3 70×3 65×3+')),
        oneLift('squat', sets('35×5 45×5 55×3 55×5 55×7 55×4 55×6 55×8'), 'fsq'),
      ],
    },
  ];
  return Array.from({ length: 8 }, (_, i) => ({
    index: i + 1,
    label: `Semaine ${i + 1}`,
    sessions,
  }));
}

// ─── Catalogue exposé ────────────────────────────────────────────────────────

export const PROGRAMS_CATALOG: readonly ProgramCatalogEntry[] = [
  FIVE_THREE_ONE,
  STARTING_STRENGTH,
  GZCLP,
  MADCOW,
  NSUNS,
];

export function findProgram(id: string): ProgramCatalogEntry | null {
  return PROGRAMS_CATALOG.find((p) => p.id === id) ?? null;
}

// ─── Helpers internes ────────────────────────────────────────────────────────

function oneLift(
  liftRef: LiftKey,
  sets: ProgramSetSpec[],
  exerciseId?: string,
): ProgramExerciseSpec {
  return { liftRef, ...(exerciseId && { exerciseId }), sets };
}

function extra(exerciseId: string, sets: number, reps: number, amrap = false): ProgramExtraSpec {
  return { exerciseId, sets, reps, ...(amrap && { amrap }) };
}

/** Développés : le haut du corps monte par pas plus petits que le squat et le soulevé. */
function upper(lift: LiftKey): boolean {
  return lift === 'bench' || lift === 'overhead_press';
}
