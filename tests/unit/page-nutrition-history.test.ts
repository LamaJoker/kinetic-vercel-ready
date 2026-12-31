/**
 * Historique nutrition (/nutrition-historique) : chargement des journaux, moyennes sur
 * les jours renseignés, comparaison aux objectifs, graphique calories × poids,
 * maintenance estimée — logique de page, sans navigateur.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const stored = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => stored.get(k) ?? null),
  set: vi.fn(async (k: string, v: unknown) => void stored.set(k, v)),
  remove: vi.fn(),
  keys: vi.fn(async () => [...stored.keys()]),
  clear: vi.fn(),
};

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));

import { STORAGE_KEYS, shiftDay, type DayIntake } from '@kinetic/core';
import {
  HISTORY_DAYS_LIMIT,
  crossChartGeometry,
  dayLabel,
  kcalChip,
  kcalTickLabel,
  kcalTicks,
  macroCells,
  nutritionHistory,
  trendAt,
} from '../../apps/web/src/pages/nutrition-history.page.js';
import { smoothPath } from '../../apps/web/src/pages/bodyweight.page.js';

const TODAY = '2026-03-30';

const food = (name: string, kcal: number, p: number, c: number, f: number) => ({
  name,
  kcalPer100: kcal,
  proteinPer100: p,
  carbsPer100: c,
  fatPer100: f,
});

/** Journal d'un jour : 100 g d'un aliment à `kcal` kcal (P 10 %, G 50 %, L 5 %). */
function logDay(date: string, kcal: number, mealName = 'Déjeuner'): void {
  stored.set(STORAGE_KEYS.NUTRITION_LOG(date), [
    {
      id: `m-${date}`,
      mealName,
      loggedAt: `${date}T12:00:00.000Z`,
      items: [{ food: food('Plat', kcal, kcal / 40, kcal / 8, kcal / 180), grams: 100 }],
    },
  ]);
}

const PLAN = {
  bmrKcal: 1800,
  tdeeKcal: 2700,
  targetKcal: 2500,
  macros: { kcal: 2500, proteinG: 160, carbsG: 300, fatG: 70, fiberG: 30, waterMl: 2500 },
  notes: [],
  weeklyFatLossG: null,
};

async function loaded() {
  const s = nutritionHistory();
  await s.init();
  return s;
}

beforeEach(() => {
  stored.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 30, 10, 0));
  vi.stubGlobal('document', { documentElement: { getAttribute: () => null } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('chargement et moyennes', () => {
  it('lit tous les journaux, ignore les dates futures et les clés invalides', async () => {
    logDay('2026-03-29', 2400);
    logDay('2026-03-25', 2000);
    logDay('2026-04-02', 9999); // futur
    stored.set('kinetic:nutrition:log:bad', []);
    stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
    const s = await loaded();
    expect(s.loading).toBe(false);
    expect(s.today).toBe(TODAY);
    expect(s.intakes.map((d) => d.date)).toEqual(['2026-03-25', '2026-03-29']);
    expect(s.hasData).toBe(true);
    expect(s.isEmpty).toBe(false);
    // Rien n'est réécrit.
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('lit les journaux d’un coup quand le stockage le permet, même résultat', async () => {
    for (let i = 1; i <= 25; i++) logDay(shiftDay(TODAY, -i), 2000 + i);
    stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
    const oneByOne = await loaded();
    const getMany = vi.fn(async (keys: string[]) => keys.map((k) => stored.get(k) ?? null));
    storage.get.mockClear();
    Object.assign(storage, { getMany });
    try {
      const batch = await loaded();
      expect(getMany).toHaveBeenCalledTimes(1);
      expect(storage.get.mock.calls.filter(([k]) => k.includes(':log:'))).toEqual([]);
      expect(batch.intakes).toEqual(oneByOne.intakes);
      expect(batch.intakes).toHaveLength(25);
    } finally {
      Reflect.deleteProperty(storage, 'getMany');
    }
  });

  it('moyennes des seuls jours renseignés, nombre de jours renseignés sur la période', async () => {
    logDay('2026-03-29', 2400);
    logDay('2026-03-25', 2000);
    stored.set(STORAGE_KEYS.NUTRITION_LOG('2026-03-28'), []); // journal vidé : non renseigné
    logDay('2026-01-10', 5000); // hors 30 j
    stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
    const s = await loaded();
    expect(s.period).toBe(30);
    expect(s.loggedText).toBe('2 jours renseignés sur 30');
    expect(s.avgKcalText).toBe('2 200');
    expect(s.avgTargetText).toBe('Objectif 2 500 kcal');
    expect(s.avgChip.text).toBe('−300 kcal');
    expect(s.avgMacros.map((m) => m.value)).toEqual(['55 / 160', '275 / 300', '12 / 70']);

    s.setPeriod(7);
    expect(s.loggedText).toBe('2 jours renseignés sur 7');
    s.setPeriod('all');
    expect(s.range.from).toBe('2026-01-10');
    expect(s.summary.loggedDays).toBe(3);
    expect(s.periodPressed('all')).toBe('true');
    expect(s.periodPressed(7)).toBe('false');
  });

  it('la journée en cours (pas finie) n’entre pas dans les moyennes ni la pastille', async () => {
    // Revue : aujourd'hui noté à moitié faisait passer « Dans la cible » à « −372 kcal ».
    [2623, 2438, 2388, 2491, 1768].forEach((k, i) => logDay(shiftDay(TODAY, -5 + i), k));
    logDay(TODAY, 1134);
    stored.set(STORAGE_KEYS.NUTRITION_PLAN, {
      ...PLAN,
      macros: { ...PLAN.macros, kcal: 2512 },
    });
    const s = await loaded();
    s.setPeriod(7);
    expect(s.avgKcalText).toBe('2 342');
    expect(s.avgChip.text).toBe('Dans la cible');
    expect(s.loggedText).toBe('5 jours renseignés sur 7');
    expect(s.todayNote).toBe("Aujourd'hui, en cours, n'entre pas dans les moyennes.");
    // Aujourd'hui reste en tête de liste, « en cours », et ne fait pas de barre.
    expect(s.dayRows[0]!.isToday).toBe(true);
    expect(s.dayRows[0]!.chipText).toBe('En cours');
    expect(s.dayRows).toHaveLength(6);
    expect(s.buckets.at(-1)!.to).toBe(shiftDay(TODAY, -1));
    expect((s.chartSvg().match(/<rect /g) ?? []).length).toBe(5);
    // L'axe du graphique va jusqu'à aujourd'hui (pesée du matin).
    expect(s.axisRange.to).toBe(TODAY);
  });

  it('premier journal aujourd’hui : aucun jour complet, pas de moyenne', async () => {
    logDay(TODAY, 900);
    const s = await loaded();
    s.setPeriod('all');
    expect(s.hasData).toBe(true);
    expect(s.loggedText).toBe("Aucun jour complet pour l'instant");
    expect(s.avgKcalText).toBe('—');
    expect(s.dayRows.map((d) => d.date)).toEqual([TODAY]);
    // Ni jour complet ni pesée : pas de graphique vide.
    expect(s.hasChart).toBe(false);
  });

  it('sans plan enregistré : objectifs calculés du profil, sans les écrire', async () => {
    logDay('2026-03-29', 2400);
    stored.set(STORAGE_KEYS.USER_PROFILE, {
      sex: 'male',
      ageYears: 30,
      heightCm: 180,
      weightKg: 80,
      bodyFatPct: null,
      activity: 'moderate',
      goal: 'maintain',
    });
    const s = await loaded();
    expect(s.targets?.kcal).toBeGreaterThan(2000);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('sans plan ni profil : aucun objectif, pas de pastille', async () => {
    logDay('2026-03-29', 2400);
    const s = await loaded();
    expect(s.targets).toBeNull();
    expect(s.avgTargetText).toBe('Aucun objectif');
    expect(s.dayRows[0]!.chipText).toBe('');
    expect(s.dayRows[0]!.macros[0]!.value).toBe('60');
    expect(s.dayRows[0]!.macros[0]!.label).toBe('Protéines (g)');
  });

  it('aucun journal : état vide', async () => {
    const s = await loaded();
    expect(s.isEmpty).toBe(true);
    expect(s.hasChart).toBe(false);
    expect(s.chartSvg()).toBe('');
    expect(s.chartScrub()).toBeNull();
  });

  it('lecture en échec : page vide, pas d’exception', async () => {
    storage.keys.mockRejectedValueOnce(new Error('idb'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = await loaded();
    expect(s.loading).toBe(false);
    expect(s.isEmpty).toBe(true);
    err.mockRestore();
  });
});

describe('jours', () => {
  it('du plus récent au plus ancien, kcal et P/G/L comparés aux objectifs, détail des repas', async () => {
    logDay('2026-03-29', 2400);
    logDay(TODAY, 2800, 'Matin');
    stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
    const s = await loaded();
    const [today, yesterday] = s.dayRows;
    expect(today!.isToday).toBe(true);
    // Journée pas finie : « En cours », pas d'écart à l'objectif.
    expect(today!.chipText).toBe('En cours');
    expect(yesterday!.date).toBe('2026-03-29');
    expect(yesterday!.label).toBe(dayLabel('2026-03-29'));
    expect(yesterday!.kcalText).toBe('2 400 kcal');
    expect(yesterday!.chipText).toBe('Dans la cible');
    expect(yesterday!.chipClass).toContain('text-kinetic-teal');
    expect(yesterday!.macrosText).toBe('P 60 · G 300 · L 13 g');
    expect(yesterday!.meals).toEqual([
      {
        mealName: 'Déjeuner',
        kcalText: '2 400 kcal',
        items: [{ key: 'Déjeuner-0', name: 'Plat', detail: '100 g · 2 400 kcal' }],
      },
    ]);
    expect(yesterday!.isToday).toBe(false);

    expect(s.isDayOpen('2026-03-29')).toBe(false);
    s.toggleDay('2026-03-29');
    expect(s.isDayOpen('2026-03-29')).toBe(true);
    s.toggleDay('2026-03-29');
    expect(s.isDayOpen('2026-03-29')).toBe(false);
  });

  it(`les ${HISTORY_DAYS_LIMIT} plus récents, puis « Tout afficher »`, async () => {
    for (let i = 0; i < 20; i++) logDay(shiftDay(TODAY, -i), 2000 + i);
    const s = await loaded();
    expect(s.dayRows).toHaveLength(HISTORY_DAYS_LIMIT);
    expect(s.hiddenDays).toBe(20 - HISTORY_DAYS_LIMIT);
    expect(s.showAllLabel).toBe('Tout afficher (20)');
    s.showAll = true;
    expect(s.dayRows).toHaveLength(20);
    expect(s.hiddenDays).toBe(0);
    s.setPeriod(7);
    expect(s.showAll).toBe(false);
  });

  it('pastille et cellules de macros', () => {
    expect(kcalChip(2000, 2500)).toEqual({ text: '−500 kcal', cls: expect.any(String) });
    expect(kcalChip(2000, null).text).toBe('');
    const day = { proteinG: 150.4, carbsG: 250, fatG: 70 } as DayIntake & { kcal: number };
    expect(macroCells({ ...day, kcal: 0 }, null).map((m) => m.value)).toEqual(['150', '250', '70']);
  });
});

describe('graphique calories × poids', () => {
  function weights(from: string, n: number, start: number, perDay: number, every = 2) {
    const out = [];
    for (let i = 0; i < n; i += every)
      out.push({ date: shiftDay(from, i), weight: start + perDay * i });
    return out;
  }

  it('barres par jour sur 30 j, par semaine au-delà ; tendance sur le même axe ; texte alternatif', async () => {
    for (let i = 1; i <= 28; i++) logDay(shiftDay(TODAY, -i), 2400);
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, weights('2026-02-01', 58, 80, -0.03));
    stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
    const s = await loaded();
    expect(s.bucketSize).toBe(1);
    expect(s.barsLegend).toBe('Calories par jour');
    const svg = s.chartSvg();
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Calories et tendance du poids du');
    expect((svg.match(/<rect /g) ?? []).length).toBe(28);
    expect(svg).toContain('class="text-kinetic-purple"');
    expect(svg).toContain('class="text-kinetic-teal"'); // objectif kcal
    expect(s.chartSvg()).toBe(svg); // cache
    expect(s.chartAlt).toContain('2 400 kcal par jour en moyenne sur 28 jours renseignés sur 30');
    expect(s.chartAlt).toMatch(/Tendance du poids de \d+,\d à \d+,\d kg\./);
    expect(s.chartNote).toBe('');

    s.setPeriod(90);
    expect(s.bucketSize).toBe(7);
    expect(s.barsLegend).toBe('Calories (moyenne par semaine)');
    // Semaines finissant hier (dernier jour complet) : 28 jours passés = 4 groupes de 7.
    expect((s.chartSvg().match(/<rect /g) ?? []).length).toBe(4);

    const scrub = s.chartScrub()!;
    expect(scrub.w).toBe(320);
    expect(scrub.points.length).toBeGreaterThan(0);
    const last = scrub.points.at(-1)!;
    expect(last.value).toMatch(/^2\u202f400 kcal · \d+,\d kg$/);
    expect(last.label).toContain('–');
    const xs = scrub.points.map((p) => p.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });

  it('sans pesée : seulement les calories, message ; une pesée : invitation', async () => {
    logDay('2026-03-29', 2400);
    const s = await loaded();
    expect(s.hasChart).toBe(true);
    expect(s.chartNote).toContain('Aucune pesée');
    expect(s.chartAlt).toContain('Aucune pesée.');
    expect(s.chartSvg()).not.toContain('text-kinetic-purple');
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ date: '2026-03-20', weight: 80 }]);
    const t = await loaded();
    expect(t.chartNote).toContain('Une seule pesée');
    expect(t.chartAlt).toContain('Une pesée : 80,0 kg.');
  });

  it('légende du poids seulement avec des pesées ; un seul point final dans le texte alternatif', async () => {
    vi.setSystemTime(new Date(2026, 11, 1, 10, 0)); // « 1er déc. » finit par un point
    logDay('2026-11-30', 2400);
    const s = await loaded();
    expect(s.hasWeightLine).toBe(false);
    expect(s.chartNote).toBe(
      'Aucune pesée sur la période : seules les calories (barres) sont affichées.',
    );
    expect(s.chartAlt).toMatch(/au 1er déc\. \d/);
    expect(s.chartAlt).not.toContain('..');
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ date: '2026-11-20', weight: 80 }]);
    expect((await loaded()).hasWeightLine).toBe(true);
  });

  it('graduations kcal rondes et exactes (pas de « 1,8k » pour 1 750)', () => {
    expect(kcalTicks(3000)).toEqual([3000, 2000, 1000, 0]);
    expect(kcalTicks(1000)).toEqual([1000, 0]);
    expect(kcalTicks(8000)).toEqual([8000, 6000, 4000, 2000, 0]);
    expect(kcalTicks(3000).map(kcalTickLabel)).toEqual(['3k', '2k', '1k', '0']);
    const g = crossChartGeometry(
      { from: '2026-03-01', to: '2026-03-30', days: 30 },
      [{ from: '2026-03-01', to: '2026-03-01', kcal: 3100, loggedDays: 1 }],
      [],
      2500,
    );
    expect(g.kcalMax % 1000).toBe(0);
    expect(g.kcalMax).toBeGreaterThanOrEqual(3100);
  });

  it('pesées brutes bruitées : tous les points restent dans la zone de tracé', () => {
    // Revue : ±1,5 kg autour de 80 kg, l'échelle suivait la seule tendance.
    const raw = Array.from({ length: 30 }, (_, i) => ({
      date: shiftDay('2026-03-01', i),
      weight: 80 + (i % 2 ? 1.3 : -1.5) * ((i % 5) / 4),
    }));
    let trend = raw[0]!.weight;
    const pts = raw.map((p) => ({ ...p, trend: (trend += 0.1 * (p.weight - trend)) }));
    const g = crossChartGeometry({ from: '2026-03-01', to: '2026-03-30', days: 30 }, [], pts, null);
    for (const p of pts) {
      const y = g.yKg(p.weight);
      expect(y).toBeGreaterThanOrEqual(g.plotT);
      expect(y).toBeLessThanOrEqual(g.plotB);
    }
  });

  it('géométrie : même axe de temps pour barres et courbe ; tendance interpolée', () => {
    const range = { from: '2026-03-01', to: '2026-03-30', days: 30 };
    const trend = [
      { date: '2026-03-01', weight: 80, trend: 80 },
      { date: '2026-03-11', weight: 79, trend: 79.5 },
    ];
    const g = crossChartGeometry(
      range,
      [{ from: '2026-03-01', to: '2026-03-01', kcal: 2000, loggedDays: 1 }],
      trend,
      2500,
    );
    expect(g.bars[0]!.x + g.bars[0]!.w / 2).toBeCloseTo(g.trend[0]!.x, 5);
    expect(g.kcalMax).toBe(3000);
    expect(g.targetY).toBeCloseTo(g.yKcal(2500), 5);
    expect(g.kgHi - g.kgLo).toBeGreaterThanOrEqual(2);
    expect(trendAt(trend, '2026-03-06')).toBeCloseTo(79.75, 5);
    expect(trendAt(trend, '2026-03-11')).toBe(79.5);
    expect(trendAt(trend, '2026-03-20')).toBeNull();
    expect(trendAt([], '2026-03-20')).toBeNull();
    expect(smoothPath([[0, 0]])).toBe('M0.0 0.0');
  });
});

describe('maintenance estimée', () => {
  it('assez de données : phrase, arrondi à 50 kcal, comparaison à l’objectif, journée en cours exclue', async () => {
    for (let i = 1; i <= 28; i++) if (i % 9 !== 0) logDay(shiftDay(TODAY, -i), 2400);
    logDay(TODAY, 300); // journée en cours
    stored.set(
      STORAGE_KEYS.BODYWEIGHT_ENTRIES,
      [0, 7, 14, 21, 27].map((d) => ({ date: shiftDay('2026-03-02', d), weight: 80 - d / 14 })),
    );
    stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
    const s = await loaded();
    expect(s.maintenanceOk).toBe(true);
    expect(s.maintenanceKcalText).toBe('2 950');
    expect(s.maintenanceText).toBe(
      "Sur 4 semaines, à 2 400 kcal/j en moyenne, tu as perdu 0,50 kg/sem : ta maintenance est d'environ 2 950 kcal.",
    );
    expect(s.maintenanceTargetText).toBe(
      "Ton objectif actuel (2 500 kcal) est d'environ 450 kcal en dessous de cette maintenance.",
    );
    expect(s.maintenanceWarning).toBe('');
    expect(s.maintenanceMissing).toEqual([]);
    expect(s.maintenanceWindow).toContain('25 jours renseignés, 5 pesées');
  });

  it('données insuffisantes : ce qui manque, précisément', async () => {
    for (let i = 1; i <= 5; i++) logDay(shiftDay(TODAY, -i), 2400);
    const s = await loaded();
    expect(s.maintenanceOk).toBe(false);
    expect(s.maintenanceText).toBe('');
    expect(s.maintenanceKcalText).toBe('');
    expect(s.maintenanceTargetText).toBe('');
    expect(s.maintenanceWindow).toBe('');
    expect(s.maintenanceMissing).toEqual([
      'Il faut au moins 14 jours entre le premier et le dernier jour renseigné (actuellement 5).',
      'Il faut au moins 2 pesées entre le premier jour renseigné et le lendemain du dernier (actuellement 0).',
    ]);
  });

  it('« Tout » avec moins de 14 jours : pas d’invitation à choisir « Tout »', async () => {
    for (let i = 1; i <= 10; i++) logDay(shiftDay(TODAY, -i), 2400);
    const s = await loaded();
    s.setPeriod('all');
    expect(s.maintenanceMissing[0]).toBe(
      'Il faut au moins 14 jours entre le premier et le dernier jour renseigné (actuellement 10).',
    );
    s.setPeriod(7);
    expect(s.maintenanceMissing[0]).toContain('choisis 30 j, 90 j ou Tout');
  });

  it('pesée de ce matin comptée ; calculs mémorisés tant que la période ne change pas', async () => {
    for (let i = 1; i <= 29; i++) logDay(shiftDay(TODAY, -i), 2400);
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [
      { date: shiftDay(TODAY, -20), weight: 80 },
      { date: TODAY, weight: 79.6 },
    ]);
    const s = await loaded();
    expect(s.maintenanceOk).toBe(true);
    expect(s.maintenanceWindow).toContain('29 jours renseignés, 2 pesées');
    expect(s.estimate).toBe(s.estimate);
    expect(s.summary).toBe(s.summary);
    expect(s.trendInRange).toBe(s.trendInRange);
    const e = s.estimate;
    s.setPeriod(90);
    expect(s.estimate).not.toBe(e);
    // Journaux gelés : pas de réactivité profonde sur des données en lecture seule.
    expect(Object.isFrozen(s.intakes)).toBe(true);
    expect(Object.isFrozen(s.intakes[0])).toBe(true);
  });

  it('résultat peu plausible : avertissement', async () => {
    for (let i = 1; i <= 21; i++) logDay(shiftDay(TODAY, -i), 500);
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [
      { date: shiftDay(TODAY, -21), weight: 80 },
      { date: shiftDay(TODAY, -1), weight: 80 },
    ]);
    const s = await loaded();
    expect(s.maintenanceWarning).toContain('peu plausible');
  });
});

describe('jours « impossibles à noter »', () => {
  const mark = (days: string[]) =>
    stored.set(
      STORAGE_KEYS.NUTRITION_UNLOGGABLE,
      Object.fromEntries(days.map((d) => [d, { off: true, at: `${d}T21:00:00Z` }])),
    );

  it('hors moyennes et graphique, montrés « Non comptée » dans la liste', async () => {
    stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
    logDay(shiftDay(TODAY, -1), 2400);
    logDay(shiftDay(TODAY, -2), 700); // restaurant le midi, non noté
    logDay(shiftDay(TODAY, -3), 2200);
    mark([shiftDay(TODAY, -2), shiftDay(TODAY, -5)]);
    const s = await loaded();
    s.setPeriod(7);
    expect(s.summary.loggedDays).toBe(2);
    expect(s.summary.average!.kcal).toBe(2300);
    expect(s.loggedText).toBe('2 jours renseignés sur 7');
    expect(s.unloggableText).toBe('2 jours impossibles à noter, hors moyennes');
    expect(s.buckets.find((b) => b.from === shiftDay(TODAY, -2))!.kcal).toBeNull();
    const rows = s.dayRows;
    expect(rows.map((r) => r.date)).toEqual([
      shiftDay(TODAY, -1),
      shiftDay(TODAY, -2),
      shiftDay(TODAY, -3),
    ]);
    expect(rows[1]).toMatchObject({ chipText: 'Non comptée', kcalText: '700 kcal' });
  });

  it('un seul jour : texte au singulier ; démarqué (off faux) : compté de nouveau', async () => {
    logDay(shiftDay(TODAY, -1), 2000);
    logDay(shiftDay(TODAY, -2), 800);
    mark([shiftDay(TODAY, -2)]);
    let s = await loaded();
    s.setPeriod(7);
    expect(s.unloggableText).toBe('1 jour impossible à noter, hors moyennes');
    stored.set(STORAGE_KEYS.NUTRITION_UNLOGGABLE, {
      [shiftDay(TODAY, -2)]: { off: false, at: 'x' },
    });
    s = await loaded();
    s.setPeriod(7);
    expect(s.unloggableText).toBe('');
    expect(s.summary.average!.kcal).toBe(1400);
  });

  it('aujourd’hui marqué et entamé : montré « Non comptée », pas « En cours »', async () => {
    logDay(TODAY, 900);
    mark([TODAY]);
    const s = await loaded();
    expect(s.dayRows[0]).toMatchObject({ date: TODAY, chipText: 'Non comptée' });
  });
});
