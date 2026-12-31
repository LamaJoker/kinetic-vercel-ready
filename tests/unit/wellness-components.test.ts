/**
 * Forme du jour, eau et carte de récupération : composants Alpine
 * (components/wellness.ts, components/muscle-map.ts) avec un stockage en mémoire.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS, localDay } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));
const vitalite = {
  tasks: [] as Array<{ id: string; done: boolean }>,
  healthSleep: null as number | null,
  complete: vi.fn(async (id: string) => {
    vitalite.tasks = vitalite.tasks.map((t) => (t.id === id ? { ...t, done: true } : t));
  }),
  undo: vi.fn(async (id: string) => {
    vitalite.tasks = vitalite.tasks.map((t) => (t.id === id ? { ...t, done: false } : t));
  }),
  setWaterGoal: vi.fn(),
};
vi.mock('alpinejs', () => ({ default: { store: vi.fn(() => vitalite), data: vi.fn() } }));

const { getDeps } = await import('../../apps/web/src/deps.js');
const { formCheckin, waterTracker, formHistory, formatHours, checkInSummary, formChartCoords } =
  await import('../../apps/web/src/components/wellness.js');
const { setRoutineTask } = await import('../../apps/web/src/lib/routine-task.js');
const { muscleMap, recoveryLegend } = await import('../../apps/web/src/components/muscle-map.js');

let storage: InMemoryStorage;
const events: Event[] = [];

beforeEach(() => {
  storage = new InMemoryStorage();
  vi.mocked(getDeps).mockResolvedValue({ storage } as never);
  vitalite.tasks = [
    { id: 'sleep-routine', done: false },
    { id: 'journaling', done: false },
    { id: 'hydration', done: false },
  ];
  vitalite.healthSleep = null;
  vitalite.complete.mockClear();
  vitalite.undo.mockClear();
  vitalite.setWaterGoal.mockClear();
  events.length = 0;
  vi.stubGlobal('window', {
    dispatchEvent: (e: Event) => events.push(e),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    Alpine: { store: () => vitalite, raw: <T>(v: T) => v },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('formatage', () => {
  it('heures et résumé', () => {
    expect(formatHours(7)).toBe('7 h');
    expect(formatHours(7.5)).toBe('7 h 30');
    expect(
      checkInSummary({
        date: '2026-11-21',
        sleep: 'good',
        sleepHours: 7.5,
        energy: 4,
        soreness: 'light',
      }),
    ).toBe('Sommeil bon (7 h 30) · énergie 4/5 · courbatures légères');
  });

  it('courbe : un jour sans check-in coupe la courbe', () => {
    const c = formChartCoords([
      { date: 'a', score: 100 },
      { date: 'b', score: null },
      { date: 'c', score: 0 },
    ]);
    expect(c[1]).toBeNull();
    expect(c[0]![1]).toBeLessThan(c[2]![1]);
  });
});

describe('check-in du matin', () => {
  it('3 touches : enregistré, score, tâches sommeil et journal cochées', async () => {
    const f = formCheckin();
    await f.init();
    expect(f.done).toBe(false);
    expect(f.stepsLeft).toContain('3 touches');
    f.pickSleep('good');
    f.pickEnergy(4);
    expect(await storage.get(STORAGE_KEYS.WELLNESS_CHECKINS)).toBeNull();
    f.pickSoreness('none');
    await vi.waitFor(() => expect(f.current).not.toBeNull());
    await vi.waitFor(() => expect(vitalite.complete).toHaveBeenCalledTimes(2));
    expect(f.done).toBe(true);
    expect(f.score).toBeGreaterThanOrEqual(70);
    expect(f.levelLabel).toBe('En forme');
    const log = await storage.get<Record<string, unknown>>(STORAGE_KEYS.WELLNESS_CHECKINS);
    expect(Object.keys(log!)).toEqual([localDay(new Date())]);
    expect(vitalite.complete).toHaveBeenCalledWith('journaling', false);
    expect(vitalite.complete).toHaveBeenCalledWith('sleep-routine', false);
    expect(events.some((e) => e.type === STORAGE_KEYS.EVENT_CHECKIN_SAVED)).toBe(true);
  });

  it('une question à la fois : avance, revient, ignore la 2e touche d’un double-tap', async () => {
    const f = formCheckin();
    await f.init();
    const asked = () => [0, 1, 2].filter((n) => f.asks(n));
    expect(asked()).toEqual([0]);
    f.pickSleep('good');
    expect(asked()).toEqual([1]);
    expect(f.stepsLeft).toBe('Sommeil bon · encore 2 touches');
    f.pickEnergy(5, 2);
    expect(f.energy).toBe(0);
    expect(asked()).toEqual([1]);

    // Erreur de touche : « Précédent », on corrige, puis on repart.
    f.previous();
    f.pickSleep('bad');
    f.pickEnergy(2);
    expect(asked()).toEqual([2]);
    f.pickSoreness('light');
    await vi.waitFor(() => expect(f.done).toBe(true));
    expect(f.current).toMatchObject({ sleep: 'bad', energy: 2, soreness: 'light' });
    f.edit();
    expect(asked()).toEqual([0, 1, 2]);
  });

  it('préciser les heures ne change pas de question ; « Suivant » oui', async () => {
    const f = formCheckin();
    await f.init();
    f.toggleHours();
    f.bumpHours(0.5);
    f.bumpHours(0.5);
    expect(f.asks(0)).toBe(true);
    expect(f.hours).toBe(8);
    f.next();
    expect(f.asks(1)).toBe(true);
    expect(f.sleep).toBe('good');
  });

  it('« Modifier » puis « Préciser les heures » : réponse gardée, heures affichées enregistrées', async () => {
    const f = formCheckin();
    await f.init();
    f.pickSleep('bad');
    f.pickEnergy(3);
    f.pickSoreness('none');
    await vi.waitFor(() => expect(f.done).toBe(true));
    f.edit();
    f.toggleHours();
    // Ouvrir les heures ne transforme pas « Mauvais » en « Bon ».
    expect(f.sleep).toBe('bad');
    expect(f.hours).toBeLessThan(6);
    const shown = f.hours;
    f.finish();
    // « OK » sans autre touche : le résultat est bien ce qui était affiché.
    await vi.waitFor(() => expect(f.current).toMatchObject({ sleep: 'bad', sleepHours: shown }));
    const log = await storage.get<Record<string, unknown>>(STORAGE_KEYS.WELLNESS_CHECKINS);
    expect(log![localDay(new Date())]).toMatchObject({ sleep: 'bad', sleepHours: shown });

    f.edit();
    f.pickSleep('ok'); // incohérent avec les heures : elles s'effacent
    f.toggleHours();
    f.toggleHours();
    expect(f.sleep).toBe('ok');
  });

  it('modifiable dans la journée ; sommeil court : pas de tâche sommeil', async () => {
    const f = formCheckin();
    await f.init();
    f.toggleHours();
    f.bumpHours(-1.5); // 5 h 30
    expect(f.sleep).toBe('bad');
    f.pickEnergy(1);
    f.pickSoreness('heavy');
    await vi.waitFor(() => expect(f.current).not.toBeNull());
    expect(f.current!.sleepHours).toBe(5.5);
    expect(f.level).toBe('low');
    expect(vitalite.complete).not.toHaveBeenCalledWith('sleep-routine', false);

    f.edit();
    expect(f.editing).toBe(true);
    f.pickEnergy(5);
    await vi.waitFor(() => expect(f.current!.energy).toBe(5));
    f.finish();

    const again = formCheckin();
    await again.init();
    expect(again.done).toBe(true);
    expect(again.current!.energy).toBe(5);
  });

  it('sommeil corrigé sous 7 h : la tâche sommeil se décoche', async () => {
    const f = formCheckin();
    await f.init();
    f.pickSleep('good');
    f.pickEnergy(3);
    f.pickSoreness('none');
    await vi.waitFor(() => expect(vitalite.complete).toHaveBeenCalledWith('sleep-routine', false));
    f.edit();
    f.pickSleep('bad');
    await vi.waitFor(() => expect(vitalite.undo).toHaveBeenCalledWith('sleep-routine'));
    expect(vitalite.tasks.find((t) => t.id === 'journaling')!.done).toBe(true);
  });

  it('touche pendant l’enregistrement : la dernière valeur est enregistrée', async () => {
    const f = formCheckin();
    await f.init();
    f.pickSleep('ok');
    f.pickEnergy(2);
    f.pickSoreness('none'); // enregistrement en cours…
    f.pickEnergy(5); // …touche suivante, pas perdue
    await vi.waitFor(async () => {
      const log = await storage.get<Record<string, { energy: number }>>(
        STORAGE_KEYS.WELLNESS_CHECKINS,
      );
      expect(log![localDay(new Date())]!.energy).toBe(5);
    });
  });

  it('Health Connect pré-remplit les heures', async () => {
    vitalite.healthSleep = 450;
    const f = formCheckin();
    await f.init();
    expect(f.hours).toBe(7.5);
    expect(f.sleep).toBe('good');
  });

  describe('nuit mesurée reçue après l’affichage de la carte (démarrage à froid)', () => {
    /** Carte affichée avant la fin de la lecture Santé ; `arrive` : la mesure arrive ensuite. */
    async function shown() {
      const f = formCheckin();
      const watched = new Map<string, () => void>();
      f.$watch = (path, cb) => void watched.set(path, cb);
      const init = f.init();
      const arrive = (min: number | null) => {
        vitalite.healthSleep = min;
        watched.get('$store.vitalite.healthSleep')!();
      };
      return { f, init, arrive };
    }

    it('pré-remplit les heures sans changer de question sous le doigt', async () => {
      const { f, init, arrive } = await shown();
      await init;
      expect(f.hours).toBeNull();
      arrive(450);
      expect(f.hours).toBe(7.5);
      expect(f.sleep).toBe('good');
      expect(f.showHours).toBe(true);
      expect(f.asks(0)).toBe(true);
      // La montre finit de se synchroniser : la valeur non retouchée suit.
      arrive(480);
      expect(f.hours).toBe(8);
      f.next();
      f.pickEnergy(4);
      f.pickSoreness('none');
      await vi.waitFor(() =>
        expect(f.current).toMatchObject({ sleepHours: 8, sleepFrom: 'montre' }),
      );
      // Check-in enregistré : une mesure tardive ne le modifie plus.
      arrive(300);
      expect(f.hours).toBe(8);
    });

    it('réponse déjà donnée au doigt : gardée', async () => {
      const { f, init, arrive } = await shown();
      await init;
      f.pickSleep('bad');
      arrive(450);
      expect(f.sleep).toBe('bad');
      expect(f.hours).toBeNull();
    });

    it('arrivée pendant la lecture du stockage : le check-in du jour déjà fait est gardé', async () => {
      await storage.set(STORAGE_KEYS.WELLNESS_CHECKINS, {
        [localDay(new Date())]: {
          date: localDay(new Date()),
          sleep: 'bad',
          energy: 2,
          soreness: 'light',
        },
      });
      const { f, init, arrive } = await shown();
      arrive(450);
      await init;
      expect(f.sleep).toBe('bad');
      expect(f.hours).toBeNull();
      expect(f.done).toBe(true);
    });
  });

  it('heures de la montre gardées telles quelles : marquées « montre » ; corrigées : déclarées', async () => {
    vitalite.healthSleep = 450;
    const f = formCheckin();
    await f.init();
    f.pickEnergy(4);
    f.pickSoreness('none');
    await vi.waitFor(async () => {
      const log = await storage.get<Record<string, Record<string, unknown>>>(
        STORAGE_KEYS.WELLNESS_CHECKINS,
      );
      expect(log![localDay(new Date())]).toMatchObject({ sleepHours: 7.5, sleepFrom: 'montre' });
    });
    // Rouvert dans la journée : la marque reste tant que les heures ne changent pas.
    const again = formCheckin();
    await again.init();
    again.edit();
    again.pickEnergy(3);
    await vi.waitFor(async () => {
      const log = await storage.get<Record<string, Record<string, unknown>>>(
        STORAGE_KEYS.WELLNESS_CHECKINS,
      );
      expect(log![localDay(new Date())]).toMatchObject({ energy: 3, sleepFrom: 'montre' });
    });
    // Heures corrigées à la main : c'est une déclaration.
    again.bumpHours(-0.5);
    await vi.waitFor(async () => {
      const log = await storage.get<Record<string, Record<string, unknown>>>(
        STORAGE_KEYS.WELLNESS_CHECKINS,
      );
      expect(log![localDay(new Date())]!.sleepHours).toBe(7);
      expect(log![localDay(new Date())]).not.toHaveProperty('sleepFrom');
    });
  });

  it('sans nuit mesurée : heures saisies sans marque « montre »', async () => {
    const f = formCheckin();
    await f.init();
    f.toggleHours();
    f.bumpHours(0.5);
    f.pickEnergy(4);
    f.pickSoreness('none');
    await vi.waitFor(async () => {
      const log = await storage.get<Record<string, Record<string, unknown>>>(
        STORAGE_KEYS.WELLNESS_CHECKINS,
      );
      expect(log![localDay(new Date())]!.sleepHours).toBe(7.5);
      expect(log![localDay(new Date())]).not.toHaveProperty('sleepFrom');
    });
  });
});

describe('eau', () => {
  it('objectif d’après le poids, + 1 verre, annuler, tâche cochée à l’objectif', async () => {
    await storage.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ weight: 60 }]);
    await storage.set(STORAGE_KEYS.WELLNESS_WATER_PREFS, { glassMl: 500 });
    const w = waterTracker();
    await w.init();
    expect(w.goal).toBe(2000); // 60 × 35 = 2 100 → 2 000
    expect(w.glassesLabel).toBe('0 verre sur 4');
    for (let i = 0; i < 3; i++) await w.add();
    expect(w.totalLabel).toBe('1,5 L');
    expect(vitalite.complete).not.toHaveBeenCalled();
    await w.undo();
    expect(w.total).toBe(1000);
    await w.add();
    await w.add();
    expect(w.reached).toBe(true);
    expect(vitalite.complete).toHaveBeenCalledWith('hydration', false);
    expect(w.history).toHaveLength(7);
    expect(w.history.at(-1)!.reached).toBe(true);
    const log = await storage.get<Record<string, number[]>>(STORAGE_KEYS.WELLNESS_WATER);
    expect(log![localDay(new Date())]).toEqual([500, 500, 500, 500]);
    // Annuler repasse sous l'objectif : la tâche cochée par l'eau se décoche.
    await w.undo();
    expect(vitalite.undo).toHaveBeenCalledWith('hydration');
    expect(vitalite.tasks.find((t) => t.id === 'hydration')!.done).toBe(false);
  });

  it('réglages : objectif choisi puis retour au conseillé', async () => {
    const w = waterTracker();
    await w.init();
    expect(w.goalAuto).toBe(true);
    // La tâche de la routine nomme l'objectif affiché ici, dès la lecture puis à chaque réglage.
    expect(vitalite.setWaterGoal).toHaveBeenLastCalledWith(2000);
    expect(w.routineNote).toContain("« Boire 2\u00a0L d'eau »");
    w.bumpGoal(500);
    expect(vitalite.setWaterGoal).toHaveBeenLastCalledWith(2500);
    expect(w.routineNote).toContain("« Boire 2,5\u00a0L d'eau »");
    expect(w.goal).toBe(2500);
    expect(w.goalAuto).toBe(false);
    w.setGlass(330);
    expect(w.glass).toBe(330);
    w.useAutoGoal();
    expect(w.goal).toBe(2000);
    await vi.waitFor(async () =>
      expect(await storage.get(STORAGE_KEYS.WELLNESS_WATER_PREFS)).toEqual({
        glassMl: 330,
        goalMl: null,
      }),
    );
  });
});

describe('objectif d’eau changé dans la feuille', () => {
  const done = () => vitalite.tasks.find((t) => t.id === 'hydration')!.done;

  it('baissé sous ce qui est bu : la tâche se coche ; remonté au-dessus : elle se décoche', async () => {
    await storage.set(STORAGE_KEYS.WELLNESS_WATER_PREFS, { goalMl: 2500, glassMl: 500 });
    const w = waterTracker();
    await w.init();
    for (let i = 0; i < 4; i++) await w.add();
    expect(w.reached).toBe(false);

    w.openSettings();
    w.bumpGoal(-250);
    w.bumpGoal(-250);
    expect(vitalite.complete).not.toHaveBeenCalled(); // réglage en cours : rien ne bouge
    w.closeSettings();
    await vi.waitFor(() => expect(done()).toBe(true));

    w.openSettings();
    w.bumpGoal(1000);
    w.closeSettings();
    await vi.waitFor(() => expect(done()).toBe(false));
  });

  it('état inchangé, ou Échap sans feuille ouverte : une coche à la main reste', async () => {
    const w = waterTracker();
    await w.init();
    vitalite.tasks = vitalite.tasks.map((t) => ({ ...t, done: true }));
    w.openSettings();
    w.bumpGoal(250);
    w.closeSettings();
    w.closeSettings();
    await setRoutineTask('aucune', true); // fin des coches en cours
    expect(done()).toBe(true);
    expect(vitalite.undo).not.toHaveBeenCalled();
  });
});

describe('historique de forme', () => {
  it('30 jours, moyenne et courbe', async () => {
    const today = localDay(new Date());
    await storage.set(STORAGE_KEYS.WELLNESS_CHECKINS, {
      [today]: { date: today, sleep: 'good', energy: 5, soreness: 'none' },
    });
    const h = formHistory();
    await h.init();
    expect(h.points).toHaveLength(30);
    expect(h.hasData).toBe(true);
    expect(h.countLabel).toBe('1 jour noté sur 30');
    expect(h.chartSvg()).toContain('<circle');
    expect(h.chartScrub()!.points).toHaveLength(1);
  });
});

describe('carte des muscles : mode récupération', () => {
  it('corps coloré par état, phrase au toucher', async () => {
    const now = new Date();
    const m = muscleMap();
    m.sync(
      [
        {
          id: 's',
          name: 'Push',
          startedAt: now.toISOString(),
          entries: [
            {
              exerciseId: 'bp',
              sets: Array.from({ length: 10 }, (_, i) => ({
                setIndex: i,
                reps: 8,
                weightKg: 80,
                rpe: 8,
                performedAt: now.toISOString(),
              })),
            },
          ],
        },
      ],
      [
        {
          id: 'bp',
          name: 'Développé couché',
          muscles: ['chest'],
          equipment: 'barbell',
          incrementKg: 2.5,
        },
      ],
    );
    m.setView('recovery');
    expect(m.isRecovery).toBe(true);
    // Même échelle de couleurs que la légende : récupéré, en cours, fatigué.
    expect(m.body()).toMatchObject({ tones: { chest: 4, quads: 1 } });
    expect(m.body().label).toMatch(/^Carte de récupération des muscles\. Muscles frais : .*jambes/);
    expect(m.legend.map((l) => l.cls)).toEqual([
      'k-mm-key k-mm-l1',
      'k-mm-key k-mm-l3',
      'k-mm-key k-mm-l4',
    ]);
    expect(m.freshLabel()).toContain('jambes');
    m.select('chest');
    expect(m.recoveryDetail!.sentence).toMatch(/^Pectoraux : récupérés à ~0 %/);
    expect(m.listTitle).toBe('Fatigue estimée par zone');
    expect(m.rows()[0]).toMatchObject({ key: 'chest', value: '100 %', barCls: 'k-mm-bar k-mm-l4' });
    expect(recoveryLegend().map((l) => l.label)).toEqual(['Récupéré', 'En cours', 'Fatigué']);
    m.setView('volume');
    expect(m.listTitle).toBe('Séries effectives par zone');
    expect(m.rows()[0]).toMatchObject({ key: 'chest', value: '10', barCls: 'k-mm-bar k-mm-l3' });
    expect(m.body().tones.chest).toBe(3);
    expect(m.legend.map((l) => l.label)).toEqual(['0', '1-3', '4-9', '10-19', '20+']);
  });
});
