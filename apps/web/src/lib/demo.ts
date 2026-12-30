/**
 * demo.ts — jeu de données de démonstration (app encore vide, sans compte).
 *
 * Permet d'explorer Kinetic « rempli » sans rien saisir : 8 semaines de
 * Poussée / Tirage / Jambes avec surcharge progressive (sauf un plateau au développé
 * militaire), objectifs de force, pesées, mensurations, XP et série.
 * Déterministe (PRNG à graine fixe) et réversible : ce qu'elle écrit, et ce que l'app en
 * déduit, est listé dans `DEMO_MANIFEST` ; `clearDemoData()` le retire. Tant que cette liste
 * existe : ni sauvegarde automatique, ni rappel, ni envoi vers un compte.
 */
import {
  STORAGE_KEYS,
  autoChallenges,
  demoKeyTest,
  evaluateChallenge,
  isAutomaticKey,
  periodRange,
  recordCompleted,
  streakFromDays,
  suggestedChallenges,
  weekKey,
  type ChallengeData,
  type ChallengeDef,
  type StoragePort,
  type StorageKey,
  localIsoDay,
} from '@kinetic/core';
import type { WorkoutSession, SetEntry } from './training/types';
import { DEFAULT_TEMPLATES } from './training/seed';
import { EXERCISE_NAMES_FR } from './training/exercise-names-fr';
import { sessionStorageKey } from './training/storage';
import { setCelebrationsMuted } from './celebration';
import { batchWrites } from './write-journal';

const DEMO_PHOTO_PREFIX = 'demo-photo-';
/** Préfixe des clés de séance (une clé par séance, cf. training/storage.ts). */
const SESSION_KEY_PREFIX = STORAGE_KEYS.TRAINING_SESSION_PREFIX;

/** Charges de départ (kg) et incrément toutes les 2 semaines. */
const START_KG: Record<string, [number, number]> = {
  bp: [72.5, 2.5],
  ohp: [45, 1.25],
  dip: [0, 2.5],
  row: [65, 2.5],
  lat: [55, 2.5],
  curl: [14, 1],
  sq: [90, 5],
  legpress: [160, 10],
  dl: [120, 5],
  ibp: [60, 2.5],
  dbbp: [28, 2],
  fly: [15, 1.25],
  latraise: [9, 1],
  triext: [25, 1.25],
  pullup: [0, 2.5],
  cableRow: [55, 2.5],
  facepull: [20, 1.25],
  hammercurl: [16, 1],
  rdl: [90, 5],
  legcurl: [40, 2.5],
  calfraise: [80, 5],
  hipthrust: [100, 5],
  db_ohp: [18, 1],
  inclinecurl: [10, 1],
  ohtriext: [18, 1],
  rear_cable: [7.5, 1.25],
  legext: [45, 2.5],
  seatedcalf: [40, 2.5],
};

/** Exercices jamais rendus « difficiles » pour le coach (objectifs, plateau). */
const DEMO_COACH_KEEP = new Set(['bp', 'sq', 'dl', 'row', 'ohp']);

/** Charge figée (plateau) : le développé militaire stagne, pour montrer l'alerte de plateau. */
const PLATEAU_IDS = new Set(['ohp']);

const ROTATION = [
  'tpl-push-a',
  'tpl-pull-a',
  'tpl-legs-a',
  'tpl-push-b',
  'tpl-pull-b',
  'tpl-legs-b',
];
/** Jours d'entraînement : lundi, mardi, jeudi, samedi (0 = lundi). */
const TRAINING_WEEKDAYS = [0, 1, 3, 5];
const WEEKS = 8;
const DEMO_DAY_LABELS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const DEMO_MUSCLES: Record<'push' | 'pull' | 'legs', string[]> = {
  push: ['pectoraux', 'épaules', 'triceps'],
  pull: ['dos', 'biceps', 'trapèzes'],
  legs: ['quadriceps', 'ischio', 'mollets', 'fessiers'],
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundTo(x: number, step: number): number {
  return Math.round(x / step) * step;
}

export interface DemoDataset {
  sessions: WorkoutSession[];
  values: Array<[StorageKey, unknown]>;
}

/** Construit le jeu de données, sans rien écrire. `now` = référence temporelle. */
export function buildDemoData(now: Date = new Date()): DemoDataset {
  const rand = mulberry32(20260927);
  const templates = new Map(DEFAULT_TEMPLATES.map((t) => [t.id, t]));

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const mondayThisWeek = new Date(today);
  mondayThisWeek.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const firstMonday = new Date(mondayThisWeek);
  firstMonday.setDate(mondayThisWeek.getDate() - 7 * (WEEKS - 1));

  const sessions: WorkoutSession[] = [];
  let rotationIndex = 0;

  /** Rang dans la rotation au lundi de la semaine en cours (programme de démo). */
  let weekStartRotation = 0;

  for (let w = 0; w < WEEKS; w++) {
    if (w === WEEKS - 1) weekStartRotation = rotationIndex;
    for (const wd of TRAINING_WEEKDAYS) {
      const day = new Date(firstMonday);
      day.setDate(firstMonday.getDate() + w * 7 + wd);
      if (day >= today) continue; // rien aujourd'hui ni dans le futur
      if (w > 0 && rand() < 0.08) continue; // une séance manquée de temps en temps

      const tpl = templates.get(ROTATION[rotationIndex % ROTATION.length]!)!;
      rotationIndex++;
      const hour = wd === 5 ? 10 : 18;
      const start = new Date(day);
      start.setHours(hour, Math.floor(rand() * 40), 0, 0);
      let t = start.getTime() + 5 * 60_000;

      const entries = tpl.exercises.map((ex) => {
        const [base, inc] = START_KG[ex.exerciseId] ?? [20, 2.5];
        const load = PLATEAU_IDS.has(ex.exerciseId) ? base : base + inc * Math.floor(w / 2);
        const sets: SetEntry[] = [];
        for (let i = 0; i < ex.sets; i++) {
          const fatigue = i >= ex.sets - 1 ? 1 : 0;
          // Poids du corps : la progression passe par les reps (+1 toutes les 3 semaines).
          const extra = base === 0 ? Math.floor(w / 3) : 0;
          const reps = Math.max(3, ex.targetReps + extra - fatigue - (rand() < 0.2 ? 1 : 0));
          t += (90 + Math.floor(rand() * 60)) * 1000;
          sets.push({
            setIndex: i,
            reps,
            weightKg: base === 0 ? 0 : roundTo(load, inc >= 1 ? 0.5 : 0.25),
            rpe: Math.min(10, 7 + fatigue + (rand() < 0.3 ? 0.5 : 0)),
            performedAt: new Date(t).toISOString(),
          });
        }
        return { exerciseId: ex.exerciseId, sets };
      });
      const end = new Date(t + 4 * 60_000);
      sessions.push({
        id: `demo-${localIsoDay(day)}`,
        name: tpl.name,
        templateId: tpl.id,
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
        entries,
        durationMin: Math.round((end.getTime() - start.getTime()) / 60_000),
      });
    }
  }

  // Coach transversal (accueil, Récupération) : un exercice d'assistance de la dernière
  // séance qui en a un est difficile (même charge, 4 reps de moins, RPE 10) → charge estimée
  // en baisse une seule fois, « à confirmer ». Avec l'énergie basse des deux derniers
  // check-ins (demoWellness) : deux signaux faibles, niveau « piste », aucune adaptation
  // proposée. Exercices des objectifs et du plateau jamais touchés.
  // Sans tirage aléatoire.
  const hard = sessions
    .flatMap((s) => s.entries)
    .filter((e) => !DEMO_COACH_KEEP.has(e.exerciseId) && (START_KG[e.exerciseId]?.[0] ?? 0) > 0)
    .at(-1);
  for (const set of hard?.sets ?? []) {
    set.reps -= 4;
    set.rpe = 10;
  }

  // Quelques notes de séries (historique, bilan PDF) : sans tirage aléatoire,
  // pour ne rien changer au reste du jeu de données.
  const notes: Array<[number, string]> = [
    [2, 'Dernière série dure, garder la charge la prochaine fois'],
    [6, 'Descente plus lente : technique bien plus propre'],
    [11, 'Petite gêne au genou droit à l’échauffement, disparue ensuite'],
  ];
  for (const [back, note] of notes) {
    const set = sessions[sessions.length - back]?.entries[0]?.sets[1];
    if (set) set.note = note;
  }

  // Pesées : 3 par semaine, de ~79,4 kg vers ~77,6 kg
  // Marquées `demo` (les pesées n'ont pas d'identifiant) : une vraie pesée saisie pendant
  // la démo est gardée quand on la quitte.
  const bodyweight: Array<{
    date: string;
    weight: number;
    bodyFatPct: number | null;
    note: string | null;
    demo: true;
  }> = [];
  for (let d = WEEKS * 7; d >= 0; d -= 2) {
    const day = new Date(today);
    day.setDate(today.getDate() - d);
    const progress = 1 - d / (WEEKS * 7);
    const weight = 79.4 - 1.8 * progress + (rand() - 0.5) * 0.6;
    bodyweight.push({
      date: localIsoDay(day),
      weight: Math.round(weight * 10) / 10,
      bodyFatPct: d % 14 === 0 ? Math.round((17.5 - 1.5 * progress) * 10) / 10 : null,
      note: null,
      demo: true,
    });
  }
  const lightWeek = bodyweight[bodyweight.length - 4];
  if (lightWeek) lightWeek.note = 'Semaine de décharge, sommeil un peu court';

  // Mensurations toutes les 2 semaines : cou + taille (+ hanches) donnent la courbe
  // de masse grasse estimée (méthode US Navy) dans Mensurations et Poids.
  const measurements = [WEEKS * 7, 42, 28, 14, 0].map((d, i) => {
    const day = new Date(today);
    day.setDate(today.getDate() - d);
    const r = (x: number) => Math.round(x * 10) / 10;
    return {
      id: `demo-m${i}`,
      date: localIsoDay(day),
      neck: r(37.6 + i * 0.1),
      chest: r(101 + i * 0.4),
      waist: r(84.6 - i * 0.6),
      hips: r(97 - i * 0.2),
      leftBicep: r(36 + i * 0.2),
      rightBicep: r(36.3 + i * 0.2),
      shoulders: r(118 + i * 0.35),
      leftThigh: r(58 + i * 0.15),
      rightThigh: r(58.2 + i * 0.15),
    };
  });

  // Photos de progrès (silhouettes) : 2 poses, pour le comparateur avant / après.
  const demoPhotos = (
    [
      [WEEKS * 7, 'front', 56],
      [WEEKS * 7 - 1, 'side', 56],
      [28, 'front', 50],
      [0, 'front', 45],
    ] as const
  ).map(([d, label, waist], i) => {
    const day = new Date(today);
    day.setDate(today.getDate() - d);
    day.setHours(8, 0, 0, 0);
    return {
      id: `${DEMO_PHOTO_PREFIX}${i}`,
      takenAt: day.toISOString(),
      label,
      dataUrl: demoPhotoDataUrl(waist, label),
    };
  });

  const nowIso = now.toISOString();
  const food = (name: string, kcal: number, p: number, c: number, f: number) => ({
    name,
    kcalPer100: kcal,
    proteinPer100: p,
    carbsPer100: c,
    fatPer100: f,
  });
  const meal = (
    id: string,
    mealName: string,
    hour: number,
    items: Array<[ReturnType<typeof food>, number]>,
    day: Date = today,
  ) => {
    const at = new Date(day);
    at.setHours(hour, 15, 0, 0);
    return {
      id,
      mealName,
      loggedAt: at.toISOString(),
      items: items.map(([f, grams]) => ({ food: f, grams })),
    };
  };
  const oats = food("Flocons d'avoine", 372, 13.5, 58.7, 7);
  const skyr = food('Skyr nature', 63, 11, 4, 0.2);
  const banana = food('Banane', 89, 1.1, 22.8, 0.3);
  const rice = food('Riz basmati cuit', 130, 2.7, 28, 0.3);
  const chicken = food('Blanc de poulet', 110, 23, 0, 1.5);
  const oil = food("Huile d'olive", 884, 0, 0, 100);
  const whey = food('Whey protéine', 380, 78, 8, 5);
  const eggs = food('Œufs entiers', 143, 12.6, 0.7, 9.5);
  const milk = food('Lait demi-écrémé', 46, 3.3, 4.8, 1.6);
  const todayMeals = [
    meal('demo-meal-1', 'Matin', 8, [
      [oats, 80],
      [skyr, 250],
      [banana, 120],
    ]),
    meal('demo-meal-2', 'Déjeuner', 13, [
      [rice, 220],
      [chicken, 180],
      [oil, 10],
    ]),
  ];
  // Hier : de quoi « Copier le repas d'hier » (collation et dîner pas encore notés aujourd'hui).
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayMeals = [
    meal(
      'demo-meal-y1',
      'Matin',
      8,
      [
        [oats, 80],
        [skyr, 250],
        [banana, 120],
      ],
      yesterday,
    ),
    meal(
      'demo-meal-y2',
      'Déjeuner',
      13,
      [
        [rice, 200],
        [chicken, 160],
      ],
      yesterday,
    ),
    meal(
      'demo-meal-y3',
      'Collation',
      17,
      [
        [whey, 30],
        [milk, 250],
      ],
      yesterday,
    ),
    meal(
      'demo-meal-y4',
      'Dîner',
      20,
      [
        [eggs, 180],
        [rice, 150],
        [oil, 10],
      ],
      yesterday,
    ),
  ];
  // Six semaines de journaux (historique nutrition, maintenance estimée) : environ
  // 2 400 kcal/j, cohérent avec la baisse de poids de la démo (~0,2 kg/sem) et la
  // dépense théorique du profil. Quelques jours non notés, comme dans la vraie vie.
  // Générateur à part : la suite de `rand` (séances, pesées) reste identique.
  const nutritionHistory = demoNutritionHistory(today, {
    oats,
    skyr,
    banana,
    rice,
    chicken,
    oil,
    whey,
    eggs,
    milk,
    pasta: food('Pâtes cuites', 157, 5.8, 30.6, 0.9),
    salmon: food('Saumon', 208, 20, 0, 13.4),
    bread: food('Pain complet', 247, 13, 41, 3.4),
    almonds: food('Amandes', 579, 21, 22, 50),
  });
  // Récents (dernière quantité), favoris épinglés et deux recettes.
  const usedAt = (daysAgo: number, hour: number) => {
    const at = new Date(today);
    at.setDate(today.getDate() - daysAgo);
    at.setHours(hour, 15, 0, 0);
    return at.toISOString();
  };
  const nutritionRecents = [
    { food: chicken, grams: 180, usedAt: usedAt(0, 13) },
    { food: rice, grams: 220, usedAt: usedAt(0, 13) },
    { food: oil, grams: 10, usedAt: usedAt(0, 13) },
    { food: banana, grams: 120, usedAt: usedAt(0, 8) },
    { food: skyr, grams: 250, usedAt: usedAt(0, 8) },
    { food: oats, grams: 80, usedAt: usedAt(0, 8) },
    { food: eggs, grams: 180, usedAt: usedAt(1, 20) },
    { food: milk, grams: 250, usedAt: usedAt(1, 17) },
    { food: whey, grams: 30, usedAt: usedAt(1, 17) },
  ];
  const nutritionFavorites = [skyr, whey, chicken];
  const nutritionRecipes = [
    {
      id: 'demo-recipe-bowl',
      name: 'Bowl poulet riz',
      servings: 2,
      ingredients: [
        { food: chicken, grams: 300 },
        { food: rice, grams: 400 },
        { food: oil, grams: 15 },
      ],
      updatedAt: usedAt(6, 19),
    },
    {
      id: 'demo-recipe-porridge',
      name: 'Porridge protéiné',
      servings: 1,
      ingredients: [
        { food: oats, grams: 70 },
        { food: milk, grams: 250 },
        { food: whey, grams: 30 },
        { food: banana, grams: 100 },
      ],
      updatedAt: usedAt(3, 8),
    },
  ];
  const lastTrained = sessions[sessions.length - 1];
  const trainedDays = sessions.map((s) => localIsoDay(new Date(s.startedAt)));
  const mobilityLog = demoMobilityLog(today);

  // Objectifs de force : en route (date estimée), tendance plate (plateau), atteint.
  const goalsSince = new Date(today);
  goalsSince.setDate(today.getDate() - 35);
  const createdAt = goalsSince.toISOString();
  const dlDone = sessions
    .flatMap((s) => s.entries.filter((e) => e.exerciseId === 'dl').flatMap((e) => e.sets))
    .find((set) => set.weightKg >= 130)?.performedAt;
  const strengthGoals = [
    { id: 'demo-goal-sq', exerciseId: 'sq', kind: 'weight', targetKg: 140, createdAt },
    { id: 'demo-goal-bp', exerciseId: 'bp', kind: 'reps', targetKg: 85, targetReps: 8, createdAt },
    { id: 'demo-goal-ohp', exerciseId: 'ohp', kind: 'e1rm', targetKg: 65, createdAt },
    {
      id: 'demo-goal-dl',
      exerciseId: 'dl',
      kind: 'weight',
      targetKg: 130,
      createdAt: new Date(firstMonday).toISOString(),
      ...(dlDone ? { achievedAt: dlDone } : {}),
    },
  ];
  // Programme suivi (semaine qui s'adapte) : les 4 jours de la démo, dans l'ordre de la
  // rotation. Le prochain jour d'entraînement (après aujourd'hui) est marqué indisponible : sa séance est
  // déplacée, pour montrer le planning de l'accueil et de /program.
  const todayIdx = (today.getDay() + 6) % 7;
  const programSchedule = [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const slot = TRAINING_WEEKDAYS.indexOf(d);
    const tpl = templates.get(ROTATION[(weekStartRotation + slot) % ROTATION.length]!);
    const label = DEMO_DAY_LABELS[d]!;
    const dayOfWeek = (d + 1) % 7;
    if (slot < 0 || !tpl)
      return { dayOfWeek, label, focus: 'Repos', muscleGroups: [], restDay: true };
    const kind = tpl.id.includes('push') ? 'push' : tpl.id.includes('pull') ? 'pull' : 'legs';
    return { dayOfWeek, label, focus: tpl.name, muscleGroups: DEMO_MUSCLES[kind], restDay: false };
  });
  // Jamais aujourd'hui : la « Séance du jour » de l'accueil reste faisable.
  const nextSlot = TRAINING_WEEKDAYS.find((d) => d > todayIdx);
  const values: Array<[StorageKey, unknown]> = [
    [
      STORAGE_KEYS.USER_PROFILE,
      {
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        sex: 'male',
        ageYears: 29,
        heightCm: 180,
        weightKg: bodyweight[bodyweight.length - 1]!.weight,
        activity: 'moderate',
        goal: 'recomp',
      },
    ],
    [STORAGE_KEYS.BODYWEIGHT_ENTRIES, bodyweight],
    [STORAGE_KEYS.BODYWEIGHT_GOAL, 76],
    [STORAGE_KEYS.STRENGTH_GOALS, strengthGoals],
    [STORAGE_KEYS.MEASUREMENTS_ENTRIES, measurements],
    [STORAGE_KEYS.PROGRESS_PHOTOS, demoPhotos],
    [STORAGE_KEYS.XP, { xp: 2350 }],
    // Bonus de la semaine déjà compté : pas de « +100 XP » en arrivant, sans avoir rien fait.
    [
      STORAGE_KEYS.GOALS_WEEKLY,
      {
        targetSessions: 3,
        targetTonnageKg: 0,
        xpAwardedWeek: weekKey(now),
        planTarget: TRAINING_WEEKDAYS.length,
      },
    ],
    [
      STORAGE_KEYS.PROGRAM_ACTIVE,
      {
        id: 'demo-program',
        name: 'Poussée\u00a0/ Tirage\u00a0/ Jambes',
        splitType: 'ppl',
        daysPerWeek: TRAINING_WEEKDAYS.length,
        goal: 'hypertrophie',
        schedule: programSchedule,
        createdAt: firstMonday.toISOString(),
        active: true,
      },
    ],
    [
      STORAGE_KEYS.PROGRAM_WEEK_PLAN,
      {
        week: localIsoDay(mondayThisWeek),
        programId: 'demo-program',
        moves: {},
        skipped: [],
        unavailable: nextSlot === undefined ? [] : [nextSlot],
      },
    ],
    [STORAGE_KEYS.NUTRITION_LOG(localIsoDay(today)), todayMeals],
    [STORAGE_KEYS.NUTRITION_LOG(localIsoDay(yesterday)), yesterdayMeals],
    ...nutritionHistory,
    [STORAGE_KEYS.NUTRITION_RECENTS, nutritionRecents],
    [STORAGE_KEYS.NUTRITION_FAVORITES, nutritionFavorites],
    [STORAGE_KEYS.NUTRITION_RECIPES, nutritionRecipes],
    // Minuteurs HIIT : deux préréglages prêts à lancer (page Minuteurs)
    [
      STORAGE_KEYS.TIMER_PRESETS,
      [
        {
          id: 'demo-timer-tabata',
          name: 'Tabata burpees',
          config: {
            mode: 'tabata',
            workSec: 20,
            restSec: 10,
            rounds: 8,
            warmupSec: 0,
            cooldownSec: 0,
          },
        },
        {
          id: 'demo-timer-emom',
          name: 'EMOM kettlebell 12 min',
          config: {
            mode: 'emom',
            workSec: 60,
            restSec: 0,
            rounds: 12,
            warmupSec: 0,
            cooldownSec: 0,
          },
        },
      ],
    ],
    // Mobilité : trois routines faites ces derniers jours (Récup › Mobilité, historique)
    [STORAGE_KEYS.MOBILITY_LOG, mobilityLog],
    // Test genou au mur fait deux fois (tendance, « à refaire » au-delà de 28 jours)
    [STORAGE_KEYS.MOBILITY_ROM_TESTS, demoRomTests(today)],
    // Apple Santé (raccourci iPhone) : 14 jours de pas, sommeil, FC repos, VFC (Récup)
    ...demoHealth(today, lastTrained),
    // Telle que l'app la recompte (lib/streak.ts) : elle ne change pas sous les yeux.
    [
      STORAGE_KEYS.STREAK,
      streakFromDays(
        { count: 4, best: 12, lastActiveDate: trainedDays.at(-1) ?? null },
        [...trainedDays, ...mobilityLog.map((e) => localIsoDay(new Date(e.doneAt)))],
        localIsoDay(today),
      ),
    ],
  ];

  values.push(...demoWellness(today));
  values.push(demoChallenges(sessions, values, now));
  return { sessions, values };
}

/**
 * Données Santé de démo (comme importées par le raccourci) : 14 jours plausibles, et les
 * mesures de la montre sur la dernière séance. Sans tirage aléatoire (le reste de la
 * démo ne bouge pas).
 */
function demoHealth(
  today: Date,
  lastSession: WorkoutSession | undefined,
): Array<[StorageKey, unknown]> {
  const at = today.toISOString();
  const days: Record<string, unknown> = {};
  for (let i = 0; i < 14; i++) {
    const day = new Date(today);
    day.setDate(today.getDate() - i);
    const w = (i * 7) % 5; // variation régulière, de 0 à 4
    const sleepMin = 400 + w * 15;
    days[localIsoDay(day)] = {
      steps: i === 0 ? 4200 : 6500 + w * 900,
      kcal: i === 0 ? 210 : 380 + w * 60,
      exMin: i === 0 ? 12 : 22 + w * 6,
      sleepMin,
      sleep: {
        deep: 55 + w * 4,
        core: sleepMin - 150 - w * 4,
        rem: 95,
        awake: 18,
        asleep: 0,
      },
      rhr: (i < 7 ? 57 : 59) + (w % 2),
      hrv: (i < 7 ? 48 : 44) + w,
      // Body Battery et stress moyen (Garmin) : récupération qui s'améliore.
      bb: (i < 7 ? 72 : 66) + w,
      stress: (i < 7 ? 28 : 33) + w,
      at,
      // Marque de la démo : un vrai import remplace le jour, la sortie de démo ne retire qu'elle.
      demo: true,
    };
  }
  const values: Array<[StorageKey, unknown]> = [[STORAGE_KEYS.HEALTH_DAYS, days]];
  if (lastSession)
    values.push([
      STORAGE_KEYS.HEALTH_SESSION_METRICS,
      { [lastSession.id]: { kcal: 318, hrAvg: 126, at } },
    ]);
  return values;
}

/** Journal de mobilité de démo (durées réelles des routines, sans charger leur contenu). */
function demoMobilityLog(today: Date): Array<{ doneAt: string }> {
  const rows: Array<[string, string, 'courte' | 'complete', number, number, number, number]> = [
    ['demo-mob-1', 'echauffer-squat', 'courte', 1, 18, 330, 8],
    ['demo-mob-2', 'souplesse-bas', 'complete', 2, 20, 1400, 22],
    ['demo-mob-3', 'calme-general', 'complete', 4, 19, 300, 4],
  ];
  return rows.map(([id, routineId, version, daysAgo, hour, durationSec, steps]) => {
    const at = new Date(today);
    at.setDate(today.getDate() - daysAgo);
    at.setHours(hour, 10, 0, 0);
    const iso = at.toISOString();
    return {
      id,
      routineId,
      version,
      doneAt: iso,
      durationSec,
      stepsDone: steps,
      stepsTotal: steps,
      updatedAt: iso,
    };
  });
}

/** Deux tests genou au mur (cm), le plus récent d'abord : 31 et 45 jours plus tôt. */
function demoRomTests(today: Date): unknown[] {
  const rows: Array<[string, number, number, number]> = [
    ['demo-rom-2', 31, 8.5, 10],
    ['demo-rom-1', 45, 7, 9.5],
  ];
  return rows.map(([id, daysAgo, left, right]) => {
    const at = new Date(today);
    at.setDate(today.getDate() - daysAgo);
    const date = localIsoDay(at);
    return { id, testId: 'knee-to-wall', date, left, right, updatedAt: `${date}T18:00:00.000Z` };
  });
}

type DemoFood = {
  name: string;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
};

/** Jours de démo notés avant hier (hier et aujourd'hui sont écrits à part). */
export const DEMO_NUTRITION_DAYS = 42;

/**
 * Journaux des jours J-2 à J-42 : repas variés, quantités +0 à +20 %, ~1 jour sur 8 non noté.
 * Identifiants `demo-…` : retirés avec la démo, une vraie saisie du même jour est gardée.
 */
function demoNutritionHistory(
  today: Date,
  f: Record<
    | 'oats'
    | 'skyr'
    | 'banana'
    | 'rice'
    | 'chicken'
    | 'oil'
    | 'whey'
    | 'eggs'
    | 'milk'
    | 'pasta'
    | 'salmon'
    | 'bread'
    | 'almonds',
    DemoFood
  >,
): Array<[StorageKey, unknown]> {
  const rand = mulberry32(20261201);
  const breakfasts: Array<Array<[DemoFood, number]>> = [
    [
      [f.oats, 80],
      [f.skyr, 250],
      [f.banana, 120],
    ],
    [
      [f.bread, 90],
      [f.eggs, 120],
      [f.milk, 250],
    ],
  ];
  const lunches: Array<Array<[DemoFood, number]>> = [
    [
      [f.rice, 230],
      [f.chicken, 180],
      [f.oil, 10],
    ],
    [
      [f.pasta, 250],
      [f.salmon, 140],
      [f.oil, 5],
    ],
  ];
  const snacks: Array<Array<[DemoFood, number]>> = [
    [
      [f.whey, 30],
      [f.milk, 250],
      [f.almonds, 25],
    ],
    [
      [f.skyr, 200],
      [f.banana, 120],
      [f.almonds, 20],
    ],
  ];
  const dinners: Array<Array<[DemoFood, number]>> = [
    [
      [f.eggs, 180],
      [f.rice, 180],
      [f.oil, 10],
      [f.bread, 60],
    ],
    [
      [f.pasta, 230],
      [f.chicken, 160],
      [f.oil, 10],
    ],
  ];
  const out: Array<[StorageKey, unknown]> = [];
  for (let d = 2; d <= DEMO_NUTRITION_DAYS; d++) {
    const day = new Date(today);
    day.setDate(today.getDate() - d);
    if (rand() < 0.12) continue; // jour non noté
    const scale = 1 + rand() * 0.2;
    const pick = <T>(list: T[]): T => list[Math.floor(rand() * list.length)]!;
    const plan: Array<[string, number, Array<[DemoFood, number]>]> = [
      ['Matin', 8, pick(breakfasts)],
      ['Déjeuner', 13, pick(lunches)],
      ['Collation', 17, pick(snacks)],
      ['Dîner', 20, pick(dinners)],
    ];
    const iso = localIsoDay(day);
    const meals = plan.map(([mealName, hour, items], i) => {
      const at = new Date(day);
      at.setHours(hour, 15, 0, 0);
      return {
        id: `demo-meal-${iso}-${i}`,
        mealName,
        loggedAt: at.toISOString(),
        items: items.map(([food, grams]) => ({
          food,
          grams: Math.round((grams * scale) / 5) * 5,
        })),
      };
    });
    out.push([STORAGE_KEYS.NUTRITION_LOG(iso), meals]);
  }
  return out;
}

/**
 * Forme du jour et eau : check-ins des 29 derniers jours (pas aujourd'hui, pour
 * que l'accueil propose le check-in en 3 touches) avec un creux il y a 4 jours,
 * et l'eau de la semaine (objectif atteint la plupart des jours, 3 verres ce matin).
 */
function demoWellness(today: Date): Array<[StorageKey, unknown]> {
  const rand = mulberry32(20261121);
  const sleeps = ['bad', 'ok', 'good'] as const;
  const checkins: Record<string, unknown> = {};
  for (let d = 29; d >= 1; d--) {
    if (d % 9 === 5) continue; // un oubli de temps en temps
    const day = new Date(today);
    day.setDate(today.getDate() - d);
    const dip = d === 4 || d === 5; // nuit courte et grosses courbatures
    const hours = dip ? 5.5 : Math.round((6.5 + rand() * 2) * 4) / 4;
    const energy = dip ? 2 : 3 + Math.floor(rand() * 3);
    checkins[localIsoDay(day)] = {
      date: localIsoDay(day),
      sleep: sleeps[hours < 6 ? 0 : hours < 7 ? 1 : 2],
      sleepHours: hours,
      // Coach : énergie basse les deux derniers jours (même tirage, le reste ne bouge pas).
      energy: d <= 2 ? 2 : energy,
      soreness: dip ? 'heavy' : rand() < 0.35 ? 'light' : 'none',
    };
  }
  const water: Record<string, number[]> = {};
  for (let d = 6; d >= 0; d--) {
    const day = new Date(today);
    day.setDate(today.getDate() - d);
    const glasses = d === 0 ? 3 : d === 3 ? 7 : 11 + Math.floor(rand() * 2);
    water[localIsoDay(day)] = Array.from({ length: glasses }, () => 250);
  }
  return [
    [STORAGE_KEYS.WELLNESS_CHECKINS, checkins],
    [STORAGE_KEYS.WELLNESS_WATER, water],
  ];
}

/**
 * Défis : médailles des défis automatiques réussis ces dernières semaines et
 * ces derniers mois, et le défi « check-ins d'affilée » relevé ce mois-ci.
 * Les défis déjà réussis de la période en cours sont enregistrés comme tels :
 * pas de célébration en rafale à l'ouverture de la démo.
 */
function demoChallenges(
  sessions: readonly WorkoutSession[],
  values: ReadonlyArray<[StorageKey, unknown]>,
  now: Date,
): [StorageKey, unknown] {
  const read = (key: StorageKey) => values.find(([k]) => k === key)?.[1];
  const checkins = (read(STORAGE_KEYS.WELLNESS_CHECKINS) ?? {}) as Record<string, unknown>;
  const data: ChallengeData = {
    sessions,
    checkinDays: Object.keys(checkins),
    water: (read(STORAGE_KEYS.WELLNESS_WATER) ?? {}) as Record<string, number[]>,
  };
  const nameOf = (id: string): string => EXERCISE_NAMES_FR[id]?.[1] ?? id;
  const ctx = { data, now, nameOf };
  const accepted = suggestedChallenges(ctx, autoChallenges(ctx)).filter(
    (d) => d.metric === 'checkinStreak',
  );
  const defs = new Map<string, ChallengeDef>(accepted.map((d) => [d.id, d]));
  for (let w = 0; w <= 5; w++) {
    const at = new Date(now);
    at.setDate(now.getDate() - 7 * w);
    for (const d of autoChallenges({ ...ctx, now: at })) defs.set(d.id, d);
  }
  for (let m = 1; m <= 2; m++) {
    const at = new Date(now.getFullYear(), now.getMonth() - m, 15, 12);
    for (const d of autoChallenges({ ...ctx, now: at })) defs.set(d.id, d);
  }
  const progress = [...defs.values()].map((d) => evaluateChallenge(d, data, now));
  const { store } = recordCompleted({ accepted, completed: [] }, progress, now.toISOString());
  // Date de réussite : fin de la période (ou maintenant pour la période en cours).
  const completed = store.completed.map((c) => {
    const end = periodRange(c.period, c.periodKey).end;
    const [y, m, d] = end.split('-').map(Number);
    const at = new Date(y!, m! - 1, d!, 19);
    return { ...c, completedAt: (at < now ? at : now).toISOString() };
  });
  return [STORAGE_KEYS.CHALLENGES, { ...store, completed }];
}

/**
 * Photo de progrès de démo : silhouette SVG (aucune vraie photo), plus fine à
 * la taille au fil des semaines. Stockée en data URL : lib/photos.ts la migre
 * vers son store d'images à la première lecture, comme une ancienne photo.
 */
export function demoPhotoDataUrl(waist: number, pose: 'front' | 'side'): string {
  const w = pose === 'side' ? waist * 0.62 : waist;
  const sh = pose === 'side' ? 44 : 78;
  const hip = pose === 'side' ? w + 6 : w + 10;
  const arms =
    pose === 'side'
      ? '<rect x="138" y="118" width="24" height="120" rx="12"/>'
      : `<rect x="${150 - sh - 20}" y="118" width="24" height="125" rx="12" transform="rotate(8 ${150 - sh} 118)"/>` +
        `<rect x="${150 + sh - 4}" y="118" width="24" height="125" rx="12" transform="rotate(-8 ${150 + sh} 118)"/>`;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3f55"/>' +
    '<stop offset="1" stop-color="#171a26"/></linearGradient></defs>' +
    '<rect width="300" height="400" fill="url(#g)"/><ellipse cx="150" cy="388" rx="90" ry="8" fill="#000" opacity=".35"/>' +
    '<g fill="#d9a48a"><circle cx="150" cy="62" r="27"/><rect x="138" y="84" width="24" height="26" rx="8"/>' +
    `<path d="M${150 - sh} 112 Q150 100 ${150 + sh} 112 L${150 + w} 230 L${150 + hip} 268 L${150 - hip} 268 L${150 - w} 230 Z"/>` +
    arms +
    `<rect x="${150 - hip + 2}" y="262" width="${hip - 6}" height="122" rx="16"/>` +
    `<rect x="154" y="262" width="${hip - 6}" height="122" rx="16"/></g>` +
    `<path d="M${150 - w - 3} 240 L${150 + w + 3} 240 L${150 + hip + 2} 292 L${150 - hip - 2} 292 Z" fill="#2b3350"/></svg>`;
  return 'data:image/svg+xml;base64,' + btoa(svg);
}

/**
 * Ce que l'app calcule à partir de la démo, ou règle pour elle, pendant qu'on la parcourt : badges,
 * niveau du jour, objectifs caloriques, programme suivi… Une entrée finie par « : » vaut pour toute
 * la famille. Absent avant la démo : inscrit dans sa liste, et parti avec elle.
 */
const FOLLOWS_DEMO: readonly string[] = [
  STORAGE_KEYS.ACHIEVEMENTS_UNLOCKED,
  STORAGE_KEYS.ACTIVE_PROGRAM,
  STORAGE_KEYS.AWARDED_IDS,
  STORAGE_KEYS.BODYWEIGHT_GOAL_SINCE,
  STORAGE_KEYS.COACH_HISTORY,
  STORAGE_KEYS.COMPLETED_KEYS,
  STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS,
  STORAGE_KEYS.MOBILITY_PROGRAM,
  STORAGE_KEYS.NUTRITION_PLAN,
  STORAGE_KEYS.NUTRITION_UNLOGGABLE,
  STORAGE_KEYS.PENDING_TASK_MUTATION,
  STORAGE_KEYS.PLATEAU_DISMISSED,
  STORAGE_KEYS.PROGRAM_GENERATED_COUNT,
  STORAGE_KEYS.PROGRAM_ONE_RMS,
  STORAGE_KEYS.REWARDS_FREEZE_TOKENS,
  STORAGE_KEYS.REWARDS_FREEZE_WEEK,
  STORAGE_KEYS.REWARDS_THEME,
  STORAGE_KEYS.REWARDS_UNLOCKED,
  STORAGE_KEYS.STATS,
  STORAGE_KEYS.STRENGTH_SCORE_PROFILE,
  STORAGE_KEYS.VITALITE_INTERVAL_LAST_DONE,
  STORAGE_KEYS.PROGRAM_COMPLETED_DAYS(''),
  STORAGE_KEYS.PROGRAM_TODO_STATUS(''),
  STORAGE_KEYS.VITALITE_DONE_PREFIX,
  STORAGE_KEYS.XP_EARNED_PREFIX,
];

/**
 * Gardé hors de la base (localStorage) et lié à la démo : semaine allégée, séance adaptée, bilan de
 * l'année déjà vu, filtres sur ses séances, date d'un export de données fictives…
 */
const DEVICE_LEFTOVERS: readonly string[] = [
  STORAGE_KEYS.BACKUP_LAST_AT,
  STORAGE_KEYS.DELOAD_WEEK,
  STORAGE_KEYS.EXERCISE_SESSION_FILTER,
  STORAGE_KEYS.FORM_LIGHTEN,
  STORAGE_KEYS.HEALTH_AUTO_OFF,
  STORAGE_KEYS.HOME_TOP,
  STORAGE_KEYS.ONBOARDED_HINT,
  STORAGE_KEYS.YEAR_STORY_SEEN,
];

/**
 * Écrit le jeu de démo en un seul lot, avec la liste de ce qu'il faudra retirer : app fermée au
 * milieu, il n'y a rien. Jamais par-dessus de vraies données : une séance, ou une seule des clés
 * qu'elle écrit, est déjà là → rien n'est écrit. Renvoie le nombre de séances (0 : refusée).
 */
export async function loadDemoData(storage: StoragePort, now: Date = new Date()): Promise<number> {
  const { sessions, values } = buildDemoData(now);
  const all = [...values, ...sessions.map((s) => [sessionStorageKey(s.id), s] as const)];
  const written = all.map(([key]) => key);
  const before = await storage.keys();
  if (before.some((k) => k.startsWith(SESSION_KEY_PREFIX) || written.includes(k))) return 0;
  const follows = FOLLOWS_DEMO.filter((entry) => !before.some(demoKeyTest([entry])));
  // Pas de pluie de records / niveaux pendant l'écriture des 8 semaines de démo.
  setCelebrationsMuted(true);
  try {
    await storage.setMany([
      ...all.map(([key, value]) => ({ key, value })),
      { key: STORAGE_KEYS.DEMO_MANIFEST, value: [...written, ...follows] },
    ]);
  } finally {
    setCelebrationsMuted(false);
  }
  return sessions.length;
}

export async function isDemoActive(storage: StoragePort): Promise<boolean> {
  return Array.isArray(await storage.get(STORAGE_KEYS.DEMO_MANIFEST));
}

/** Identifiants des photos de démo (silhouettes SVG). */
export function isDemoPhotoId(id: unknown): id is string {
  return typeof id === 'string' && id.startsWith(DEMO_PHOTO_PREFIX);
}

/**
 * Élément d'une liste écrit par la démo : identifiant `demo-…`, ou pesée marquée `demo`
 * (sans identifiant). Un élément sans identifiant d'une autre liste (récents, favoris)
 * est considéré comme venant de la démo.
 */
function isDemoItem(key: StorageKey, item: unknown, flagged: boolean): boolean {
  if (!item || typeof item !== 'object') return true;
  if (key === STORAGE_KEYS.BODYWEIGHT_ENTRIES) {
    // Démo chargée par une version antérieure (pesées non marquées) : toutes en viennent.
    return !flagged || (item as { demo?: unknown }).demo === true;
  }
  const id = (item as { id?: unknown }).id;
  return typeof id !== 'string' || id.startsWith('demo-');
}

/**
 * Retire une clé de la démo. Pour une liste (pesées, mensurations, repas, photos,
 * recettes…), seuls les éléments de la démo partent : ce que l'utilisateur a ajouté
 * pendant la démo (sa vraie pesée, son repas du jour) est gardé (audit F10). Les autres
 * valeurs (profil, niveau, série, programme) sont celles de la démo et partent entières.
 */
async function removeDemoKey(storage: StoragePort, key: StorageKey): Promise<void> {
  const value = await storage.get<unknown>(key);
  // Données Santé par jour ou par séance : seules celles de la démo partent (un vrai
  // import fait pendant la démo est gardé).
  if (
    (key === STORAGE_KEYS.HEALTH_DAYS || key === STORAGE_KEYS.HEALTH_SESSION_METRICS) &&
    value &&
    typeof value === 'object' &&
    !Array.isArray(value)
  ) {
    const kept = Object.entries(value).filter(
      ([k, v]) => !k.startsWith('demo-') && (v as { demo?: unknown } | null)?.demo !== true,
    );
    if (kept.length > 0) {
      await storage.set(key, Object.fromEntries(kept));
      return;
    }
  }
  if (Array.isArray(value)) {
    const flagged = value.some(
      (item: unknown) => !!item && (item as { demo?: unknown }).demo === true,
    );
    const kept = value.filter((item: unknown) => !isDemoItem(key, item, flagged));
    if (kept.length > 0) {
      await storage.set(key, kept);
      return;
    }
  }
  await storage.remove(key);
}

/** Le stockage tel qu'il sera sans la démo ; rien n'est retiré avant `commit`. */
export interface DemoExit {
  readonly storage: StoragePort;
  /** Tout part en un seul lot, avec ce qui a été écrit entre-temps dans `storage`. */
  commit(): Promise<void>;
}

/**
 * Sortie de la démo : ce qu'elle a écrit, ce que l'app en a déduit (`FOLLOWS_DEMO`), la séance
 * commencée sur ses modèles et les images de ses photos. Ce que la personne a saisi elle-même est
 * gardé (`removeDemoKey`), sauf si elle demande de tout effacer. Sans démo, rien n'est fait.
 */
export async function demoExit(storage: StoragePort, everything = false): Promise<DemoExit> {
  const manifest = await storage.get<string[]>(STORAGE_KEYS.DEMO_MANIFEST);
  if (!Array.isArray(manifest)) return { storage, commit: async () => undefined };
  const batch = batchWrites(storage);
  const left = batch.storage;
  // Images des photos : la liste est lue avant d'effacer les métadonnées.
  const photos = await storage.get<Array<{ id?: unknown }>>(STORAGE_KEYS.PROGRESS_PHOTOS);
  const photoIds = (Array.isArray(photos) ? photos : [])
    .map((p) => p?.id)
    .filter((id): id is string => (everything ? typeof id === 'string' : isDemoPhotoId(id)));
  const follows = demoKeyTest(manifest.filter((entry) => FOLLOWS_DEMO.includes(entry)));
  // L'app écrit pendant ce tri (succès débloqués à la première ouverture) : relu tant qu'il y a du
  // nouveau, sans quoi ce qu'elle déduit de la démo passerait pour une saisie.
  const sorted = new Set<StorageKey>();
  const unsorted = async () => (await storage.keys()).filter((key) => !sorted.has(key));
  for (let keys = await unsorted(); keys.length > 0; keys = await unsorted()) {
    for (const key of keys) {
      sorted.add(key);
      if (key === STORAGE_KEYS.DEMO_MANIFEST || (everything && isAutomaticKey(key))) continue;
      if (everything || follows(key)) await left.remove(key);
      else if (manifest.includes(key)) await removeDemoKey(left, key);
    }
  }
  await left.remove(STORAGE_KEYS.TRAINING_ACTIVE_SESSION);
  // Démo chargée par une version antérieure, dont la liste ne dit rien de ce qui en a été déduit :
  // sans aucune séance restante, un masquage d'alerte de plateau ne vient que d'elle.
  if (!manifest.some((entry) => FOLLOWS_DEMO.includes(entry))) {
    const trained = (await left.keys()).some((k) => k.startsWith(SESSION_KEY_PREFIX));
    if (!trained) await left.remove(STORAGE_KEYS.PLATEAU_DISMISSED);
  }
  // En dernier : tant que la liste est là, ce qui reste est reconnu comme fictif.
  await left.remove(STORAGE_KEYS.DEMO_MANIFEST);
  return {
    storage: left,
    async commit() {
      if (photoIds.length > 0) {
        try {
          const { deletePhotoBlobs } = await import('./photos');
          await deletePhotoBlobs(storage, photoIds);
        } catch (err) {
          console.warn('[demo] images des photos de démo non effacées :', err);
        }
      }
      await batch.commit([]);
      try {
        for (const key of DEVICE_LEFTOVERS) localStorage.removeItem(key);
      } catch {
        /* localStorage indisponible : il n'y a rien à retirer */
      }
    },
  };
}

export async function clearDemoData(storage: StoragePort, everything = false): Promise<void> {
  await (await demoExit(storage, everything)).commit();
}
