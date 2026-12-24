/**
 * Store `nutrition` — jour affiché : chaque écriture vise un jour explicite (le jour
 * affiché par défaut), `todayLog` reste le journal d'aujourd'hui, et noter après coup
 * n'écrit RIEN d'autre que le journal de ce jour (ni XP, ni tâches, ni série).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => (stored.has(k) ? structuredClone(stored.get(k)) : null)),
  set: vi.fn(async (k: string, v: unknown) => void stored.set(k, structuredClone(v))),
  remove: vi.fn(),
  keys: vi.fn(async () => [...stored.keys()]),
  clear: vi.fn(),
};

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/openfoodfacts.js', () => ({
  normalizeBarcode: (raw: string) => raw,
  fetchFoodByBarcode: vi.fn(),
}));

import {
  STORAGE_KEYS,
  domainMergeRegistry,
  mealSections,
  resolveSyncConflict,
} from '@kinetic/core';
import { nutritionStore, type LoggedMeal } from '../../apps/web/src/stores/nutrition.js';

const TODAY = '2026-12-02';
const YESTERDAY = '2026-12-01';
const TOMORROW = '2026-12-03';
const LOG = STORAGE_KEYS.NUTRITION_LOG;

const egg = { name: 'Œuf', kcalPer100: 150, proteinPer100: 12, carbsPer100: 1, fatPer100: 10 };
const rice = { name: 'Riz', kcalPer100: 130, proteinPer100: 3, carbsPer100: 28, fatPer100: 0.3 };

function meal(name: string, food = egg, grams = 100): LoggedMeal {
  return { id: `m-${name}`, mealName: name, loggedAt: 'x', items: [{ food, grams }] };
}

beforeEach(() => {
  stored.clear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 2, 10, 0)); // 2 déc. 2026, 10 h (heure locale)
});

afterEach(() => {
  vi.useRealTimers();
});

describe('jour affiché', () => {
  it('init : aujourd’hui ; showDay charge un autre jour sans toucher todayLog', async () => {
    stored.set(LOG(TODAY), [meal('Midi')]);
    stored.set(LOG(YESTERDAY), [meal('Soir', rice, 200)]);
    const s = nutritionStore();
    await s.init();
    expect(s.day).toBe('');
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Midi']);
    expect(s.consumed.kcal).toBe(150);

    await s.showDay(YESTERDAY);
    expect(s.day).toBe(YESTERDAY);
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Soir']);
    // Les totaux suivent le jour affiché…
    expect(s.consumed.kcal).toBe(260);
    // …mais le journal d'aujourd'hui reste celui d'aujourd'hui.
    expect(s.todayLog.map((m) => m.mealName)).toEqual(['Midi']);

    await s.showDay(TODAY);
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Midi']);
    expect(s.consumed.kcal).toBe(150);
  });

  it('deux jours demandés vite : le dernier l’emporte (réponse lente ignorée)', async () => {
    stored.set(LOG(YESTERDAY), [meal('Hier')]);
    stored.set(LOG(TOMORROW), [meal('Demain')]);
    const s = nutritionStore();
    const slow = s.showDay(YESTERDAY);
    const fast = s.showDay(TOMORROW);
    await Promise.all([slow, fast]);
    expect(s.day).toBe(TOMORROW);
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Demain']);
  });

  it('erreur de lecture : pas d’exception, le jour reste choisi', async () => {
    storage.get.mockRejectedValueOnce(new Error('idb'));
    const s = nutritionStore();
    await expect(s.showDay(YESTERDAY)).resolves.toBeUndefined();
    expect(s.day).toBe(YESTERDAY);
  });
});

describe('écritures sur le jour choisi', () => {
  it('addMealItem va au jour affiché (hier), jamais à aujourd’hui', async () => {
    stored.set(LOG(TODAY), [meal('Midi')]);
    const s = nutritionStore();
    await s.init();
    await s.showDay(YESTERDAY);
    expect(await s.addMealItem('Soir', rice, 150)).toBe(true);
    expect((stored.get(LOG(YESTERDAY)) as LoggedMeal[])[0]!.items[0]!.grams).toBe(150);
    expect(stored.get(LOG(TODAY))).toEqual([meal('Midi')]);
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Soir']);
    expect(s.todayLog.map((m) => m.mealName)).toEqual(['Midi']);
  });

  it('date explicite : écrit ce jour-là même si un autre est affiché', async () => {
    const s = nutritionStore();
    await s.init();
    await s.showDay(TOMORROW);
    await s.addMealItem('Matin', egg, 50, YESTERDAY);
    expect(stored.has(LOG(YESTERDAY))).toBe(true);
    expect(stored.has(LOG(TOMORROW))).toBe(false);
    // Le jour affiché (demain) n'a pas bougé à l'écran.
    expect(s.dayLog).toEqual([]);
  });

  it('applyDayLog et removeMealItem visent le jour affiché ou la date donnée', async () => {
    stored.set(LOG(TODAY), [meal('Midi')]);
    stored.set(LOG(YESTERDAY), [meal('Soir', rice), meal('Matin')]);
    const s = nutritionStore();
    await s.init();
    await s.showDay(YESTERDAY);

    await s.removeMealItem('Soir', 0);
    expect((stored.get(LOG(YESTERDAY)) as LoggedMeal[]).map((m) => m.mealName)).toEqual(['Matin']);
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Matin']);

    expect(await s.applyDayLog([meal('Collation')])).toBe(true);
    expect((stored.get(LOG(YESTERDAY)) as LoggedMeal[])[0]!.mealName).toBe('Collation');

    // Annulation d'un ajout fait aujourd'hui, alors qu'hier est affiché.
    expect(await s.applyDayLog([], TODAY)).toBe(true);
    expect(stored.get(LOG(TODAY))).toEqual([]);
    expect(s.todayLog).toEqual([]);
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Collation']);

    await s.removeMealItem('Collation', 0, YESTERDAY);
    expect(stored.get(LOG(YESTERDAY))).toEqual([]);
  });

  it('« Midi » noté sur deux appareils : après la synchro, un ajout et un retrait ne touchent qu’un aliment', async () => {
    // Chaque appareil a créé son « Midi » : la fusion garde les deux repas (union par id).
    const merged = resolveSyncConflict(domainMergeRegistry, {
      key: LOG(TODAY),
      local: { deleted: false, value: [{ ...meal('Midi', rice, 200), id: 'telephone' }] },
      server: { deleted: false, value: [{ ...meal('Midi', egg, 100), id: 'ordinateur' }] },
      serverVersion: '2026-12-02T09:00:00.000000Z',
      pending: { op: 'set', seed: false, origin: 'app' },
      now: '2026-12-02T09:00:01.000Z',
      ancestor: { deleted: true },
    }).result;
    stored.set(LOG(TODAY), merged.deleted ? [] : merged.value);
    const s = nutritionStore();
    await s.init();
    // Lignes de l'écran : un seul titre « Midi », aliments numérotés à la suite.
    const lines = (): string[] =>
      mealSections(s.dayLog, ['Midi'], 0)[0]!.items.map(
        (i) => `${i.idx} ${i.food.name} ${i.grams}`,
      );
    expect(lines()).toEqual(['0 Œuf 100', '1 Riz 200']);

    await s.addMealItem('Midi', rice, 50);
    expect(lines()).toEqual(['0 Œuf 100', '1 Riz 50', '2 Riz 200']);
    expect(s.consumed.kcal).toBe(150 + 65 + 260);

    await s.removeMealItem('Midi', 2);
    expect(lines()).toEqual(['0 Œuf 100', '1 Riz 50']);
    await s.removeMealItem('Midi', 0);
    expect(lines()).toEqual(['0 Riz 50']);
  });

  it('jour à venir (repas prévus) : enregistré sous sa date', async () => {
    const s = nutritionStore();
    await s.init();
    await s.showDay(TOMORROW);
    await s.addMealItem('Midi', rice, 200);
    expect(stored.has(LOG(TOMORROW))).toBe(true);
    expect(s.todayLog).toEqual([]);
  });

  it('gamification honnête : noter hier n’écrit que le journal d’hier (ni XP, ni tâches, ni série)', async () => {
    const s = nutritionStore();
    await s.init();
    await s.showDay(YESTERDAY);
    storage.set.mockClear();
    await s.addMealItem('Soir', rice, 150);
    await s.applyDayLog([meal('Soir', rice, 300)]);
    await s.removeMealItem('Soir', 0);
    const keys = storage.set.mock.calls.map((c) => c[0]);
    expect(new Set(keys)).toEqual(new Set([LOG(YESTERDAY)]));
  });

  it('minuit passé, jour affiché resté explicite : l’écran garde ce jour et y écrit', async () => {
    stored.set(LOG(TODAY), [meal('Midi')]);
    const s = nutritionStore();
    await s.init();
    await s.showDay(TODAY);
    vi.setSystemTime(new Date(2026, 11, 3, 0, 1)); // 3 déc., 0 h 01
    // Le journal affiché est toujours celui du 2 (pas un journal vide du 3)…
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Midi']);
    // …et un ajout fait sur cet écran va au 2, pas au 3 en douce.
    await s.addMealItem('Soir', rice, 100);
    expect((stored.get(LOG(TODAY)) as LoggedMeal[]).map((m) => m.mealName)).toEqual([
      'Midi',
      'Soir',
    ]);
    expect(stored.has(LOG(TOMORROW))).toBe(false);
  });

  it('minuit passé sur « Demain » devenu aujourd’hui : le journal affiché reste celui de ce jour', async () => {
    stored.set(LOG(TODAY), [meal('Midi')]);
    stored.set(LOG(TOMORROW), [meal('Dîner', rice, 100)]);
    const s = nutritionStore();
    await s.init();
    await s.showDay(TOMORROW);
    vi.setSystemTime(new Date(2026, 11, 3, 0, 1)); // le 3 devient aujourd'hui
    // Pas le journal de la veille (encore dans todayLog) : celui du 3, affiché.
    expect(s.dayLog.map((m) => m.mealName)).toEqual(['Dîner']);
    expect(s.consumed.kcal).toBe(130);
  });

  it('changement de jour en cours de lecture : rien de l’ancien jour n’est montré sous le nouveau', async () => {
    stored.set(LOG(TODAY), [meal('Midi')]);
    stored.set(LOG(YESTERDAY), [meal('Midi', rice, 100)]);
    const s = nutritionStore();
    await s.init();
    await s.showDay(TODAY);
    const pending = s.showDay(YESTERDAY);
    // Lecture d'hier pas encore revenue : liste vide (rien à retirer par erreur).
    expect(s.day).toBe(YESTERDAY);
    expect(s.dayLog).toEqual([]);
    await pending;
    expect(s.dayLog.map((m) => m.items[0]?.food.name)).toEqual(['Riz']);
    // Recharger le même jour (tirer pour rafraîchir) ne vide pas l'écran.
    const again = s.showDay(YESTERDAY);
    expect(s.dayLog.map((m) => m.items[0]?.food.name)).toEqual(['Riz']);
    await again;
  });
});

describe('journée « impossible à noter »', () => {
  const KEY = STORAGE_KEYS.NUTRITION_UNLOGGABLE;

  it('marque le jour affiché, puis la démarque (gardée pour la synchro)', async () => {
    stored.set(LOG(YESTERDAY), [meal('Midi')]);
    const s = nutritionStore();
    await s.init();
    expect(s.dayUnloggable).toBe(false);
    await s.showDay(YESTERDAY);
    expect(await s.setDayUnloggable(true)).toBe(true);
    expect(s.dayUnloggable).toBe(true);
    expect(stored.get(KEY)).toEqual({
      [YESTERDAY]: { off: true, at: new Date(2026, 11, 2, 10, 0).toISOString() },
    });
    // Le journal du jour n'est pas touché : ses aliments restent.
    expect(stored.get(LOG(YESTERDAY))).toHaveLength(1);
    await s.showDay(TODAY);
    expect(s.dayUnloggable).toBe(false);
    await s.showDay(YESTERDAY);
    await s.setDayUnloggable(false);
    expect(s.dayUnloggable).toBe(false);
    expect((stored.get(KEY) as Record<string, { off: boolean }>)[YESTERDAY]!.off).toBe(false);
  });

  it('init relit les marques (synchro) ; les autres jours marqués sont gardés', async () => {
    stored.set(KEY, { [TODAY]: { off: true, at: 'a' }, [YESTERDAY]: { off: true, at: 'b' } });
    const s = nutritionStore();
    await s.init();
    expect(s.dayUnloggable).toBe(true);
    await s.setDayUnloggable(false);
    expect(stored.get(KEY)).toMatchObject({ [YESTERDAY]: { off: true, at: 'b' } });
  });

  it('écriture refusée : false, rien ne change à l’écran', async () => {
    const s = nutritionStore();
    await s.init();
    storage.set.mockRejectedValueOnce(new Error('quota'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await s.setDayUnloggable(true)).toBe(false);
    expect(s.dayUnloggable).toBe(false);
    err.mockRestore();
  });
});
