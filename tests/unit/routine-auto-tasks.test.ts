/**
 * Tâches de la routine qui se cochent toutes seules (lib/routine-task.ts), jouées avec les
 * vrais magasins : « Atteindre ton objectif de protéines » suit le journal d'aujourd'hui, et
 * « Boire … d'eau » nomme l'objectif de la personne.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));

import { STORAGE_KEYS, localIsoDay } from '@kinetic/core';
import type { NutritionPlan } from '@kinetic/core';
import { getDeps } from '../../apps/web/src/deps.js';
import { setRoutineTask } from '../../apps/web/src/lib/routine-task.js';
import { nutritionStore } from '../../apps/web/src/stores/nutrition.js';
import { vitaliteStore } from '../../apps/web/src/stores/vitalite.js';
import { InMemoryStorage, SequentialIdGenerator, SpyNotifier } from '../helpers/stubs.js';

const TODAY = '2026-12-31';
const YESTERDAY = '2026-12-30';
const PROTEIN = 'protein-target';
const LOG = STORAGE_KEYS.NUTRITION_LOG;
/** 100 g de protéines pour 100 g : les grammes mangés sont les grammes de protéines. */
const pure = {
  name: 'Protéine',
  kcalPer100: 400,
  proteinPer100: 100,
  carbsPer100: 0,
  fatPer100: 0,
};
const plan = (proteinG: number) =>
  ({
    bmrKcal: 1700,
    tdeeKcal: 2500,
    targetKcal: 2500,
    macros: { kcal: 2500, proteinG, carbsG: 300, fatG: 70, fiberG: 38, waterMl: 2800 },
    notes: [],
    weeklyFatLossG: null,
  }) as unknown as NutritionPlan;
const meal = (grams: number, name = 'Midi') => ({
  id: `m-${name}`,
  mealName: name,
  loggedAt: 'x',
  items: [{ food: pure, grams }],
});

let storage: InMemoryStorage;
let notifier: SpyNotifier;
let routine: ReturnType<typeof vitaliteStore>;
let nutrition: ReturnType<typeof nutritionStore>;
let level: number;
const task = (id = PROTEIN) => routine.tasks.find((t) => t.id === id);
const xp = async () => (await storage.get<{ xp: number }>(STORAGE_KEYS.XP))?.xp ?? 0;
/** Attend la fin des coches en cours (elles passent l'une après l'autre). */
const settled = () => setRoutineTask('aucune', true);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 31, 13, 0));
  storage = new InMemoryStorage();
  notifier = new SpyNotifier();
  vi.mocked(getDeps).mockResolvedValue({
    storage,
    clock: {
      nowIso: () => new Date().toISOString(),
      todayIsoDate: () => localIsoDay(),
      timestamp: () => Date.now(),
    },
    idGen: new SequentialIdGenerator(),
    notifier,
  } as never);
  routine = vitaliteStore();
  nutrition = nutritionStore();
  level = 1;
  const xpStore = {
    get currentLevel() {
      return level;
    },
    reload: async () => undefined,
  };
  const stores: Record<string, unknown> = { vitalite: routine, nutrition, xp: xpStore };
  vi.stubGlobal('window', {
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    Alpine: { store: (name: string) => stores[name] },
  });
  await storage.set(STORAGE_KEYS.NUTRITION_PLAN, plan(150));
  await routine.init(false);
  await nutrition.init();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('protéines : la tâche suit le journal du jour', () => {
  it('cochée quand l’objectif est atteint, décochée quand un aliment retiré repasse dessous', async () => {
    await nutrition.addMealItem('Matin', pure, 100);
    await settled();
    expect(task()!.done).toBe(false);

    await nutrition.addMealItem('Midi', pure, 50);
    await settled();
    expect(task()!.done).toBe(true);
    expect(await xp()).toBe(50);
    expect(notifier.calls.map((n) => n.message)).toEqual([
      '+50 XP — Atteindre ton objectif de protéines ✓',
    ]);
    expect(await storage.get(STORAGE_KEYS.VITALITE_DONE(TODAY))).toEqual([PROTEIN]);

    await nutrition.removeMealItem('Midi', 0);
    await settled();
    expect(task()!.done).toBe(false);
    expect(await xp()).toBe(0); // points rendus : retirer puis remettre ne rapporte rien
  });

  it('niveau 5 (+20 %) : les points annoncés sont ceux qui sont donnés, puis repris', async () => {
    level = 5;
    await nutrition.addMealItem('Midi', pure, 160);
    await settled();
    expect(await xp()).toBe(60);
    await nutrition.removeMealItem('Midi', 0);
    await settled();
    expect(await xp()).toBe(0);
    expect(notifier.calls.map((n) => n.message)).toEqual([
      '+60 XP — Atteindre ton objectif de protéines ✓',
      'Tâche « Atteindre ton objectif de protéines » annulée : 60 XP retirés',
    ]);
  });

  it('« Annuler » juste après l’ajout : la coche en cours finit, puis s’annule', async () => {
    void nutrition.applyDayLog([meal(160)] as never);
    await nutrition.applyDayLog([]);
    await settled();
    expect(task()!.done).toBe(false);
    expect(await xp()).toBe(0);
  });

  it('grammes comparés comme à l’écran : « 150 / 150 g » suffit', async () => {
    await nutrition.applyDayLog([meal(149.4)] as never);
    await settled();
    expect(task()!.done).toBe(false);
    await nutrition.applyDayLog([meal(149.5)] as never);
    await settled();
    expect(task()!.done).toBe(true);
  });

  it('un autre jour noté après coup, ou des repas prévus : rien n’est coché aujourd’hui', async () => {
    await nutrition.showDay(YESTERDAY);
    await nutrition.addMealItem('Midi', pure, 200);
    await nutrition.showDay('2027-01-01');
    await nutrition.addMealItem('Midi', pure, 200);
    await settled();
    expect(task()!.done).toBe(false);
  });

  it('jour déjà rempli la veille : rien n’est coché à l’ouverture', async () => {
    await storage.set(LOG(TODAY), [meal(200)]);
    await nutrition.init();
    await nutrition.showDay(TODAY);
    await settled();
    expect(task()!.done).toBe(false);
  });

  it('coche ou décoche à la main : le repas suivant ne la contredit pas', async () => {
    await routine.complete(PROTEIN);
    await nutrition.addMealItem('Matin', pure, 60); // encore dessous
    await settled();
    expect(task()!.done).toBe(true);

    await nutrition.addMealItem('Midi', pure, 100); // atteint
    await routine.undo(PROTEIN);
    await nutrition.addMealItem('Soir', pure, 30); // toujours au-dessus
    await settled();
    expect(task()!.done).toBe(false);
  });

  it('après minuit : l’objectif atteint la veille ne décoche rien', async () => {
    await nutrition.addMealItem('Midi', pure, 160);
    await settled();
    vi.setSystemTime(new Date(2027, 0, 1, 7, 0));
    await routine.init(false);
    await routine.complete(PROTEIN); // cochée à la main, avant le premier repas
    await nutrition.addMealItem('Matin', pure, 30);
    await settled();
    expect(task()!.done).toBe(true);
    expect(await storage.get(STORAGE_KEYS.VITALITE_DONE(YESTERDAY))).toBeNull();
  });

  it('objectif changé (poids, réglages) : la tâche suit le nouveau chiffre', async () => {
    await nutrition.addMealItem('Midi', pure, 140);
    await settled();
    expect(task()!.done).toBe(false);
    await storage.set(STORAGE_KEYS.USER_PROFILE, {
      sex: 'male',
      ageYears: 30,
      heightCm: 178,
      weightKg: 60,
      activity: 'moderate',
      goal: 'maintain',
    });
    await nutrition.recalculatePlan();
    await settled();
    expect(nutrition.plan!.macros.proteinG).toBeLessThanOrEqual(140);
    expect(task()!.done).toBe(true);
  });

  it('sans plan nutritionnel : aucun objectif, rien n’est coché', async () => {
    await storage.remove(STORAGE_KEYS.NUTRITION_PLAN);
    await nutrition.init();
    await nutrition.addMealItem('Midi', pure, 500);
    await settled();
    expect(task()!.done).toBe(false);
  });

  it('tâche retirée de la routine : elle ne revient pas, aucun point', async () => {
    await routine.hideTask(PROTEIN);
    await nutrition.addMealItem('Midi', pure, 200);
    await settled();
    expect(task()).toBeUndefined();
    expect(await xp()).toBe(0);
  });

  it('renommée avant la 10.23 : son titre reste, elle se coche à la main', async () => {
    await storage.set(STORAGE_KEYS.VITALITE_TASK_EDITS, {
      [PROTEIN]: { title: 'Un shaker après la séance', at: '2026-12-20T08:00:00.000Z' },
    });
    await routine.init(false);
    expect(task()!.title).toBe('Un shaker après la séance');
    await nutrition.addMealItem('Midi', pure, 200);
    await settled();
    expect(task()!.done).toBe(false);
    routine.openEdit(PROTEIN);
    expect(routine.editAutoHint).toBe(''); // titre modifiable
    routine.editTitle = 'Shaker';
    await routine.saveEdit();
    expect(task()!.title).toBe('Shaker');

    // « Revenir à la tâche d'origine » : de nouveau automatique, titre fixe.
    routine.openEdit(PROTEIN);
    await routine.resetEdit();
    routine.openEdit(PROTEIN);
    expect(routine.editAutoHint).toMatch(/objectif de protéines/);
    await nutrition.applyDayLog([]);
    await nutrition.addMealItem('Midi', pure, 200);
    await settled();
    expect(task()!.done).toBe(true);
  });

  it('écriture impossible : la tâche n’est pas annoncée cochée', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(storage, 'set').mockRejectedValueOnce(new Error('plein'));
    expect(await setRoutineTask(PROTEIN, true)).toBe(false);
    expect(task()!.done).toBe(false);
    expect(await setRoutineTask(PROTEIN, true)).toBe(true); // la suivante passe
  });
});

describe('eau : la tâche nomme l’objectif de la personne', () => {
  const title = () => task('hydration')!.title.replace(/\s/g, ' ');

  it('sans réglage : d’après le poids, avec la pesée la plus récente', async () => {
    expect(title()).toBe("Boire 2 L d'eau"); // poids inconnu
    await storage.set(STORAGE_KEYS.USER_PROFILE, { weightKg: 100 });
    await storage.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [
      { date: '2026-12-30', weight: 78 },
      { date: '2026-12-01', weight: 90 },
    ]);
    await routine.init(false);
    expect(title()).toBe("Boire 2,75 L d'eau");
    expect(routine.waterLitres).toBe('2,75');
  });

  it('« 2,75 » et « L » restent sur la même ligne', async () => {
    routine.setWaterGoal(2750);
    expect(task('hydration')!.title).toBe("Boire 2,75\u00a0L d'eau");
  });

  it('objectif réglé : liste, fiche, tâches masquées et historique suivent', async () => {
    await storage.set(STORAGE_KEYS.VITALITE_DONE(YESTERDAY), ['hydration']);
    await routine.loadHistory();
    await storage.set(STORAGE_KEYS.WELLNESS_WATER_PREFS, { goalMl: 3250 });
    await routine.readWater();
    expect(title()).toBe("Boire 3,25 L d'eau");
    routine.openEdit('hydration');
    expect(routine.editTitle).toBe(task('hydration')!.title);
    routine.closeEdit();

    // L'historique déjà lu portait l'ancien chiffre : relu à la prochaine ouverture.
    await routine.toggleHistory();
    expect(routine.historyDays[0]!.tasks[0]!.title).toBe(task('hydration')!.title);
    expect(routine.regularity.find((r) => r.id === 'hydration')!.title).toBe(
      task('hydration')!.title,
    );

    await routine.hideTask('hydration');
    routine.setWaterGoal(750);
    expect(routine.hiddenSpecsList[0]!.title.replace(/\s/g, ' ')).toBe("Boire 750 ml d'eau");
    await routine.unhideTask('hydration');
    expect(title()).toBe("Boire 750 ml d'eau");
  });

  it('coche gardée quand l’objectif change, icône et points choisis aussi', async () => {
    routine.openEdit('hydration');
    routine.editXp = 60;
    await routine.saveEdit();
    await routine.complete('hydration');
    routine.setWaterGoal(3000);
    expect(task('hydration')).toMatchObject({ done: true, xp: 60 });
    expect(title()).toBe("Boire 3 L d'eau");
  });

  it('réglage illisible : le dernier chiffre connu reste', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    routine.setWaterGoal(2500);
    vi.spyOn(storage, 'get').mockRejectedValue(new Error('base fermée'));
    await routine.readWater();
    expect(title()).toBe("Boire 2,5 L d'eau");
  });
});
