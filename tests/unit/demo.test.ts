import { afterEach, describe, it, expect, vi } from 'vitest';
import { InMemoryStorage } from '../helpers/stubs.js';
import {
  buildDemoData,
  loadDemoData,
  clearDemoData,
  isDemoActive,
} from '../../apps/web/src/lib/demo.js';
import { loadSessions } from '../../apps/web/src/lib/training/storage.js';
import { syncStreak } from '../../apps/web/src/lib/streak.js';
import { buildTrainingSnapshot } from '../../apps/web/src/lib/training/next-session.js';
import { DEFAULT_TEMPLATES } from '../../apps/web/src/lib/training/seed.js';
import {
  STORAGE_KEYS,
  buildPlayerSteps,
  dueForRetest,
  getMobilityRoutine,
  normalizeRomEntries,
  romTrend,
  routineDurationSec,
} from '@kinetic/core';

const NOW = new Date(2026, 8, 27, 12, 0); // dimanche

afterEach(() => vi.useRealTimers());

describe('données de démo', () => {
  it('est déterministe', () => {
    expect(buildDemoData(NOW)).toEqual(buildDemoData(NOW));
  });

  it('génère ~8 semaines de séances terminées, jamais dans le futur', () => {
    const { sessions } = buildDemoData(NOW);
    expect(sessions.length).toBeGreaterThanOrEqual(26);
    expect(sessions.length).toBeLessThanOrEqual(32);
    for (const s of sessions) {
      expect(Date.parse(s.startedAt)).toBeLessThan(NOW.getTime());
      expect(s.endedAt).toBeDefined();
      expect(s.entries.every((e) => e.sets.length > 0)).toBe(true);
    }
  });

  it('montre une surcharge progressive au développé couché', () => {
    const { sessions } = buildDemoData(NOW);
    const bench = sessions
      .flatMap((s) => s.entries)
      .filter((e) => e.exerciseId === 'bp')
      .map((e) => e.sets[0]!.weightKg);
    expect(bench[bench.length - 1]!).toBeGreaterThan(bench[0]!);
  });

  it('sa série est celle que l’app recompte : le chiffre ne bouge pas après l’ouverture', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    for (let day = 0; day < 14; day++) {
      vi.setSystemTime(new Date(2026, 11, 25 + day, 12));
      const storage = new InMemoryStorage();
      await loadDemoData(storage, new Date());
      const shown = await storage.get<{ count: number }>(STORAGE_KEYS.STREAK);
      expect(shown!.count).toBeGreaterThanOrEqual(4);
      expect(await syncStreak(storage)).toBe(shown);
    }
  });

  it('se charge puis se retire sans toucher aux autres données', async () => {
    const storage = new InMemoryStorage();
    await storage.set('kinetic:settings', { theme: 'dark' });

    const count = await loadDemoData(storage, NOW);
    expect(await isDemoActive(storage)).toBe(true);
    const sessions = await loadSessions(storage);
    expect(sessions).toHaveLength(count);

    const snap = buildTrainingSnapshot(sessions, DEFAULT_TEMPLATES, NOW);
    expect(snap.last).not.toBeNull();
    expect(snap.next).not.toBeNull();

    await clearDemoData(storage);
    expect(await isDemoActive(storage)).toBe(false);
    expect(await loadSessions(storage)).toHaveLength(0);
    expect(await storage.keys()).toEqual(['kinetic:settings']);
  });

  it('retire aussi la séance en cours commencée pendant la démo', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    await storage.set('kinetic:training:active-session', { v: 1 });
    await clearDemoData(storage);
    expect(await storage.get('kinetic:training:active-session')).toBeNull();
  });

  it('ne touche pas à la séance en cours hors démo', async () => {
    const storage = new InMemoryStorage();
    await storage.set('kinetic:training:active-session', { v: 1 });
    await clearDemoData(storage);
    expect(await storage.get('kinetic:training:active-session')).toEqual({ v: 1 });
  });
});

describe('données de démo : objectifs de force et plateau', () => {
  it('montre un plateau au développé militaire, pas sur les exercices qui progressent', async () => {
    const { detectPlateau } = await import('@kinetic/core');
    const { sessions } = buildDemoData(NOW);
    const now = NOW.getTime();
    const plateau = detectPlateau(sessions, 'ohp', { now, incrementKg: 1.25 });
    expect(plateau?.sessions).toBeGreaterThanOrEqual(4);
    for (const id of ['bp', 'sq', 'dl', 'row'])
      expect(detectPlateau(sessions, id, { now })).toBeNull();
  });

  it('objectifs : un en route avec date, un sur tendance plate, un atteint', async () => {
    const { evaluateGoal, normalizeGoals } = await import('@kinetic/core');
    const { sessions, values } = buildDemoData(NOW);
    const goals = normalizeGoals(values.find(([k]) => k === 'kinetic:goals:strength')?.[1]);
    expect(goals).toHaveLength(4);
    const states = Object.fromEntries(
      goals.map((g) => [g.exerciseId, evaluateGoal(g, sessions, NOW.getTime()).state]),
    );
    expect(states['sq']).toBe('on-track');
    expect(states['ohp']).toBe('flat');
    expect(states['dl']).toBe('achieved');
  });
});

describe('données de démo : poids actuel', () => {
  // Constat iOS (9.17.0) : « Poids actuel 63,2 kg » sur une installation, 77,6 kg sur les
  // autres. La démo n'en est pas la cause : à heure, jour ou date de lancement quelconques,
  // le poids actuel est la dernière pesée de l'historique, dans la plage de la démo.
  const launches = [
    NOW,
    new Date(2026, 10, 28, 0, 5),
    new Date(2026, 10, 28, 23, 55),
    new Date(2026, 9, 3, 7, 30),
    new Date(2027, 0, 1, 12, 0),
  ];
  it.each(launches)('lancement %s : poids actuel = dernière pesée de l’historique', async (at) => {
    const { currentBodyweightKg, sortByDate, STORAGE_KEYS } = await import('@kinetic/core');
    const { values } = buildDemoData(at);
    const entries = values.find(([k]) => k === STORAGE_KEYS.BODYWEIGHT_ENTRIES)?.[1] as Array<{
      date: string;
      weight: number;
    }>;
    const dates = entries.map((e) => e.date);
    expect(new Set(dates).size).toBe(dates.length); // une pesée par jour
    expect(sortByDate(entries)).toEqual(entries); // déjà triées
    const history = sortByDate(entries);
    expect(currentBodyweightKg(entries)).toBe(history.at(-1)!.weight);
    for (const e of entries) {
      expect(e.weight).toBeGreaterThan(76.5);
      expect(e.weight).toBeLessThan(80.5);
    }
    const profile = values.find(([k]) => k === STORAGE_KEYS.USER_PROFILE)?.[1] as {
      weightKg: number;
    };
    expect(profile.weightKg).toBe(history.at(-1)!.weight);
  });
});

describe('données de démo : historique nutrition', () => {
  it('six semaines de journaux réguliers, cohérents avec la baisse de poids (maintenance estimable)', async () => {
    const {
      STORAGE_KEYS,
      buildNutritionPlan,
      dayIntake,
      estimateMaintenance,
      localIsoDay,
      nutritionRange,
      weightPoints,
    } = await import('@kinetic/core');
    const { values } = buildDemoData(NOW);
    const prefix = STORAGE_KEYS.NUTRITION_LOG('');
    const logs = values.filter(([k]) => k.startsWith(prefix));
    expect(logs.length).toBeGreaterThanOrEqual(30);
    for (const [, meals] of logs) {
      for (const m of meals as Array<{ id: string }>) expect(m.id.startsWith('demo-')).toBe(true);
    }
    const intakes = logs.map(([k, v]) => dayIntake(k.slice(prefix.length), v));
    const today = localIsoDay(NOW);
    const weights = weightPoints(values.find(([k]) => k === STORAGE_KEYS.BODYWEIGHT_ENTRIES)![1]);
    const e = estimateMaintenance({
      intakes,
      weights,
      range: nutritionRange(90, today, null),
      today,
    });
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(e.weeks).toBeGreaterThanOrEqual(5);
    expect(e.kgPerWeek).toBeLessThan(0);
    expect(e.plausible).toBe(true);
    // Proche de la dépense théorique du profil de démo (±15 %).
    const profile = values.find(([k]) => k === STORAGE_KEYS.USER_PROFILE)![1];
    const tdee = buildNutritionPlan(profile as Parameters<typeof buildNutritionPlan>[0]).tdeeKcal;
    expect(Math.abs(e.maintenanceKcal - tdee) / tdee).toBeLessThan(0.15);
    // Période par défaut de la page (30 j) : estimable aussi, et proche.
    const e30 = estimateMaintenance({
      intakes,
      weights,
      range: nutritionRange(30, today, null),
      today,
      period: 30,
    });
    expect(e30.ok).toBe(true);
    expect(e30.ok && Math.abs(e30.maintenanceKcal - e.maintenanceKcal)).toBeLessThanOrEqual(150);
  });
});

describe('données de démo : journal de mobilité', () => {
  it('3 routines, étapes et durées cohérentes avec le lecteur', () => {
    const { values } = buildDemoData(NOW);
    const log = values.find(([k]) => k === STORAGE_KEYS.MOBILITY_LOG)?.[1] as Array<{
      routineId: string;
      version: 'courte' | 'complete';
      durationSec: number;
      stepsDone: number;
      stepsTotal: number;
    }>;
    expect(log).toHaveLength(3);
    for (const e of log) {
      const r = getMobilityRoutine(e.routineId)!;
      expect(r, e.routineId).toBeTruthy();
      // Même nombre d'étapes que ce que le lecteur enregistre (this.steps.length).
      expect(e.stepsTotal, e.routineId).toBe(buildPlayerSteps(r, e.version).length);
      expect(e.stepsDone).toBe(e.stepsTotal);
      expect(e.durationSec).toBeLessThanOrEqual(2 * routineDurationSec(r, e.version));
    }
  });
});

describe('données de démo : tests d’amplitude', () => {
  it('genou au mur à deux dates : valides, en progrès, « à refaire »', () => {
    const { values } = buildDemoData(NOW);
    const raw = values.find(([k]) => k === STORAGE_KEYS.MOBILITY_ROM_TESTS)?.[1];
    const entries = normalizeRomEntries(raw);
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.testId === 'knee-to-wall')).toBe(true);
    expect(romTrend(entries, 'knee-to-wall').direction).toBe('mieux');
    expect(dueForRetest(entries, 'knee-to-wall', NOW)).toMatchObject({ days: 31, due: true });
  });
});

describe('données de démo : même exercice dans deux séances', () => {
  it('un exercice commun à Legs A et Legs B, pour l’historique et la courbe par séance', () => {
    const { sessions } = buildDemoData(NOW);
    const templatesOf = (id: string) =>
      new Set(
        sessions.filter((s) => s.entries.some((e) => e.exerciseId === id)).map((s) => s.templateId),
      );
    expect([...templatesOf('calfraise')].sort()).toEqual(['tpl-legs-a', 'tpl-legs-b']);
  });

  // Relecture du lot 2 : un squat léger en Legs B faisait proposer ~70 kg × 6 au squat
  // lourd de Legs A (le plan de charge lit la dernière fois toutes séances confondues).
  it('le plan de charge reste cohérent en Legs A, quel que soit le jour', async () => {
    const { planNextLoad } = await import('@kinetic/core');
    for (let d = 0; d < 7; d++) {
      const now = new Date(2026, 11, 7 + d, 12, 0);
      const { sessions } = buildDemoData(now);
      for (const id of ['sq', 'calfraise']) {
        const last = sessions.flatMap((s) => {
          const sets = s.entries.filter((e) => e.exerciseId === id).flatMap((e) => e.sets);
          return sets.length ? [{ sessionId: s.id, startedAt: s.startedAt, sets }] : [];
        });
        const heaviest = Math.max(...last.at(-1)!.sets.map((x) => x.weightKg));
        const plan = planNextLoad({
          lastSessions: last,
          range: { min: 6, max: 15 },
          targetRpe: 8,
          equipment: 'barbell',
        });
        // Jamais en dessous de 90 % de la dernière charge (pas de « 10 kg × 12 »).
        expect(plan.weightKg).toBeGreaterThanOrEqual(heaviest * 0.9);
        // Charge jamais en baisse d'une séance à l'autre, quel que soit le modèle.
        const kgByDay = last.map((s) => Math.max(...s.sets.map((x) => x.weightKg)));
        for (let i = 1; i < kgByDay.length; i++) {
          expect(kgByDay[i]!).toBeGreaterThanOrEqual(kgByDay[i - 1]!);
        }
      }
    }
  });
});

describe('données de démo : Apple Santé (raccourci iPhone)', () => {
  it('14 jours plausibles et les mesures de la montre sur la dernière séance', async () => {
    const { vitalTrend, HEALTH_LIMITS } = await import('@kinetic/core');
    const { values, sessions } = buildDemoData(NOW);
    const days = values.find(([k]) => k === STORAGE_KEYS.HEALTH_DAYS)?.[1] as Record<
      string,
      { steps: number; sleepMin: number; rhr: number; hrv: number; bb: number; stress: number }
    >;
    expect(Object.keys(days)).toHaveLength(14);
    for (const d of Object.values(days)) {
      expect(d.steps).toBeLessThanOrEqual(HEALTH_LIMITS.steps.max);
      expect(d.rhr).toBeGreaterThanOrEqual(HEALTH_LIMITS.restingHr.min);
      expect(d.hrv).toBeLessThanOrEqual(HEALTH_LIMITS.hrv.max);
      expect(d.sleepMin).toBeGreaterThan(360);
      for (const v of [d.bb, d.stress]) {
        expect(v).toBeGreaterThanOrEqual(HEALTH_LIMITS.score.min);
        expect(v).toBeLessThanOrEqual(HEALTH_LIMITS.score.max);
      }
    }
    // Les cartes de Récupération ont de quoi afficher une tendance.
    expect(vitalTrend(days, 'rhr', NOW)).toMatchObject({ n: 7, delta: expect.any(Number) });
    // Body Battery et stress (Garmin) aussi.
    expect(vitalTrend(days, 'bb', NOW)).toMatchObject({ n: 7, delta: expect.any(Number) });
    expect(vitalTrend(days, 'stress', NOW)).toMatchObject({ n: 7, delta: expect.any(Number) });
    const metrics = values.find(([k]) => k === STORAGE_KEYS.HEALTH_SESSION_METRICS)?.[1];
    expect(Object.keys(metrics as object)).toEqual([sessions.at(-1)!.id]);
  });

  it('quitter la démo ne retire que ses données Santé : un vrai import fait pendant est gardé', async () => {
    const { applyHealthImport, parseHealthPayload, HEALTH_LINK_PREFIX } =
      await import('@kinetic/core');
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    const demoDays = (await storage.get(STORAGE_KEYS.HEALTH_DAYS)) as Record<string, object>;
    // Vrai import (aujourd'hui : pas seulement) et vraie séance mesurée.
    const parsed = parseHealthPayload(
      `${HEALTH_LINK_PREFIX}d=${encodeURIComponent('v=1\npas=2026-09-27_9100')}`,
      NOW,
    );
    if (!parsed.ok) throw new Error(parsed.message);
    const r = applyHealthImport(
      { days: demoDays, weights: [], dismissed: [], metrics: null, activities: [], sessions: [] },
      parsed.data,
      NOW,
    );
    expect(r.days['2026-09-27']).toEqual({ steps: 9100, at: NOW.toISOString() }); // jour de démo remplacé
    await storage.set(STORAGE_KEYS.HEALTH_DAYS, r.days);
    const metrics = (await storage.get(STORAGE_KEYS.HEALTH_SESSION_METRICS)) as object;
    await storage.set(STORAGE_KEYS.HEALTH_SESSION_METRICS, {
      ...metrics,
      vraie: { kcal: 300, at: 'x' },
    });

    await clearDemoData(storage);
    expect(await storage.get(STORAGE_KEYS.HEALTH_DAYS)).toEqual({
      '2026-09-27': { steps: 9100, at: NOW.toISOString() },
    });
    expect(await storage.get(STORAGE_KEYS.HEALTH_SESSION_METRICS)).toEqual({
      vraie: { kcal: 300, at: 'x' },
    });
  });
});
