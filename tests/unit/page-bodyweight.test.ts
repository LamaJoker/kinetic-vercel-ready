import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn().mockResolvedValue({
    storage: {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn(),
      remove: vi.fn(),
      keys: vi.fn().mockResolvedValue([]),
      clear: vi.fn(),
    },
  }),
}));

import { STORAGE_KEYS, weightSlopePerDay } from '@kinetic/core';
import { getDeps } from '../../apps/web/src/deps.js';
import {
  bodyweight,
  periodStartDay,
  smoothPath,
} from '../../apps/web/src/pages/bodyweight.page.js';

function makeStore(
  entries: Array<{
    date: string;
    weight: number;
    bodyFatPct?: number | null;
    note?: string | null;
  }> = [],
) {
  const store = bodyweight();
  store.entries = entries.map((e) => ({
    date: e.date,
    weight: e.weight,
    bodyFatPct: e.bodyFatPct ?? null,
    note: e.note ?? null,
  }));
  return store;
}

// ISO date N days ago
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

describe('bodyweight() initial state', () => {
  it('starts empty', () => {
    const store = bodyweight();
    expect(store.entries).toHaveLength(0);
    expect(store.newWeight).toBeNull();
    expect(store.goalWeight).toBeNull();
    expect(store.period).toBe(90);
  });
});

describe('bodyweight filteredEntries', () => {
  it('returns all entries when period=9999', () => {
    const store = makeStore([
      { date: daysAgo(200), weight: 80 },
      { date: daysAgo(10), weight: 78 },
    ]);
    store.period = 9999;
    expect(store.filteredEntries).toHaveLength(2);
  });

  it('filters entries older than period', () => {
    const store = makeStore([
      { date: daysAgo(100), weight: 82 },
      { date: daysAgo(30), weight: 79 },
    ]);
    store.period = 90;
    expect(store.filteredEntries).toHaveLength(1);
    expect(store.filteredEntries[0]!.weight).toBe(79);
  });

  it('includes entries within period', () => {
    const store = makeStore([
      { date: daysAgo(89), weight: 80 },
      { date: daysAgo(1), weight: 78 },
    ]);
    store.period = 90;
    expect(store.filteredEntries).toHaveLength(2);
  });
});

describe('bodyweight computed getters', () => {
  let store: ReturnType<typeof bodyweight>;

  beforeEach(() => {
    store = makeStore([
      { date: daysAgo(60), weight: 85 },
      { date: daysAgo(30), weight: 82 },
      { date: daysAgo(5), weight: 79 },
    ]);
    store.period = 9999;
  });

  it('latest returns last entry', () => {
    expect(store.latest?.weight).toBe(79);
  });

  it('earliest returns first filtered entry', () => {
    expect(store.earliest?.weight).toBe(85);
  });

  it('minWeight returns minimum', () => {
    expect(store.minWeight).toBe(79);
  });

  it('maxWeight returns maximum', () => {
    expect(store.maxWeight).toBe(85);
  });

  it('avgWeight returns average', () => {
    expect(store.avgWeight).toBeCloseTo((85 + 82 + 79) / 3, 1);
  });

  it('delta returns last - first in filtered range', () => {
    expect(store.delta).toBeCloseTo(79 - 85, 1);
  });

  it('delta returns null for single entry', () => {
    const s = makeStore([{ date: daysAgo(10), weight: 75 }]);
    s.period = 9999;
    expect(s.delta).toBeNull();
  });

  it('returns null for empty entries', () => {
    const s = makeStore([]);
    expect(s.latest).toBeNull();
    expect(s.earliest).toBeNull();
    expect(s.minWeight).toBeNull();
    expect(s.maxWeight).toBeNull();
    expect(s.avgWeight).toBeNull();
    expect(s.delta).toBeNull();
  });
});

describe('bodyweight trend7 (pente lissée sur 14 jours, comme /nutrition-historique)', () => {
  it('returns null for fewer than 3 entries in the window', () => {
    const store = makeStore([{ date: daysAgo(3), weight: 79 }]);
    expect(store.trend7).toBeNull();
    // Deux pesées seulement (même éloignées) : pas de tendance.
    const two = makeStore([
      { date: daysAgo(6), weight: 80 },
      { date: daysAgo(1), weight: 78 },
    ]);
    expect(two.trend7).toBeNull();
  });

  it('77 puis 78 à 1 jour d’écart : pas de « +7 kg/sem »', () => {
    // Une pesée par jour (la synchro identifie les pesées par leur date).
    expect(
      makeStore([
        { date: daysAgo(1), weight: 77 },
        { date: daysAgo(0), weight: 78 },
      ]).trend7,
    ).toBeNull();
    // 3 pesées sur 3 jours consécutifs : moins de 4 jours couverts → toujours rien.
    const store = makeStore([
      { date: daysAgo(2), weight: 77 },
      { date: daysAgo(1), weight: 78 },
      { date: daysAgo(0), weight: 78.4 },
    ]);
    expect(store.trend7).toBeNull();
    expect(store.trendText).toBe('');
  });

  it('computes the least-squares slope × 7 over the last 14 days', () => {
    const store = makeStore([
      { date: daysAgo(6), weight: 80 },
      { date: daysAgo(3), weight: 79.5 },
      { date: daysAgo(0), weight: 79 },
    ]);
    // −1 kg en 6 jours → −7/6 kg/sem
    expect(store.trend7).toBeCloseTo(-7 / 6, 3);
    expect(store.trendText).toBe('−1,2 kg/sem (−1,5 %)');
  });

  it('ignores entries older than 14 days and matches weightSlopePerDay', () => {
    const recent = [
      { date: daysAgo(10), weight: 80 },
      { date: daysAgo(5), weight: 79.6 },
      { date: daysAgo(1), weight: 79.4 },
    ];
    const store = makeStore([{ date: daysAgo(20), weight: 90 }, ...recent]);
    expect(store.trend7).toBeCloseTo(weightSlopePerDay(recent)! * 7, 6);
  });
});

describe('bodyweight goalProgress', () => {
  it('returns 0 when no goal or no entries', () => {
    const store = makeStore([]);
    expect(store.goalProgress).toBe(0);
    const s2 = makeStore([{ date: daysAgo(5), weight: 80 }]);
    s2.goalWeight = null;
    expect(s2.goalProgress).toBe(0);
  });

  it('returns 100 when start equals goal', () => {
    const store = makeStore([{ date: daysAgo(10), weight: 75 }]);
    store.goalWeight = 75;
    expect(store.goalProgress).toBe(100);
  });

  it('computes progress toward goal', () => {
    const store = makeStore([
      { date: daysAgo(20), weight: 90 }, // start
      { date: daysAgo(5), weight: 85 }, // latest
    ]);
    store.goalWeight = 80; // target: lose 10kg from 90
    // progress = (90-85)/(90-80) * 100 = 50%
    expect(store.goalProgress).toBeCloseTo(50, 0);
  });
});

describe('bodyweight objectif peu plausible (ex. 15 kg saisi pour 72,4 kg)', () => {
  const entries = [
    { date: daysAgo(20), weight: 74 },
    { date: daysAgo(2), weight: 72.4 },
  ];

  it("refuse l'enregistrement avec un message clair", () => {
    const store = makeStore(entries);
    store.newWeight = 72.4;
    // Saisie de l'utilisateur : frappe puis sortie du champ.
    store.goalWeight = 15;
    store.onGoalInput();
    store.onGoalChange();
    expect(store.goalIssue).toBe('Objectif peu plausible : 15 kg. Vérifie la valeur.');
    expect(store.canSave).toBe(false);
    store.goalWeight = 70;
    store.onGoalInput();
    expect(store.goalIssue).toBe('');
    expect(store.canSave).toBe(true);
  });

  it("un objectif vide n'empêche pas d'enregistrer", () => {
    const store = makeStore(entries);
    store.newWeight = 72.4;
    store.goalWeight = null;
    expect(store.goalIssue).toBe('');
    expect(store.canSave).toBe(true);
    (store as { goalWeight: unknown }).goalWeight = '';
    expect(store.canSave).toBe(true);
  });

  it("un objectif enregistré hors bornes n'alimente ni l'anneau ni « Encore … »", () => {
    const store = makeStore(entries);
    store.goalWeight = 15;
    expect(store.hasGoal).toBe(false);
    expect(store.goalProgress).toBe(0);
    expect(store.goalRingStyle).toBe('--p: 0');
    store.goalWeight = 76;
    expect(store.hasGoal).toBe(true);
  });
});

describe('bodyweight goalRingStyle', () => {
  it('clamps --p between 0 and 100', () => {
    const store = makeStore([
      { date: daysAgo(20), weight: 90 },
      { date: daysAgo(5), weight: 85 },
    ]);
    store.goalWeight = 80;
    expect(store.goalRingStyle).toBe('--p: 50');
    store.goalWeight = 88;
    expect(store.goalRingStyle).toBe('--p: 100');
    store.goalWeight = null;
    expect(store.goalRingStyle).toBe('--p: 0');
  });
});

describe('bodyweight deltaChipClass', () => {
  it('tints the chip with the tone of the variation', () => {
    const store = makeStore([{ date: daysAgo(5), weight: 85 }]);
    expect(store.deltaChipClass(-1)).toContain('text-kinetic-teal');
    expect(store.deltaChipClass(1)).toContain('text-kinetic-electric');
    expect(store.deltaChipClass(0)).toContain('text-gray-400');
    expect(store.deltaChipClass(null)).toContain('text-gray-400');
  });
});

describe('smoothPath', () => {
  it('draws straight segments under 3 points', () => {
    expect(smoothPath([])).toBe('');
    expect(
      smoothPath([
        [0, 10],
        [10, 20],
      ]),
    ).toBe('M0.0 10.0 L10.0 20.0');
  });

  it('passes through every point with cubic segments', () => {
    const pts = [
      [0, 50],
      [10, 40],
      [20, 45],
      [30, 30],
    ] as const;
    const d = smoothPath(pts);
    expect(d.startsWith('M0.0 50.0')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(3);
    for (const [x, y] of pts.slice(1)) expect(d).toContain(`${x.toFixed(1)} ${y.toFixed(1)}`);
  });

  it('keeps a flat segment flat (no overshoot)', () => {
    const d = smoothPath([
      [0, 10],
      [10, 10],
      [20, 10],
    ]);
    expect(d).toBe('M0.0 10.0 C3.3 10.0 6.7 10.0 10.0 10.0 C13.3 10.0 16.7 10.0 20.0 10.0');
  });
});

describe('bodyweight : objectif signé (on ne voit jamais « atteint » en s’éloignant)', () => {
  it('83 kg pour un objectif de 76 (départ 80) : 0 %, « Encore 7,0 kg »', () => {
    const store = makeStore([
      { date: daysAgo(30), weight: 80 },
      { date: daysAgo(1), weight: 83 },
    ]);
    store.goalWeight = 76;
    expect(store.goalProgress).toBe(0);
    expect(store.goalText).toBe('Encore 7,0 kg');
    expect(store.goalRingStyle).toBe('--p: 0');
    // S'éloigner d'un objectif de perte est défavorable.
    expect(store.toneClass(3)).toBe('text-kinetic-electric');
  });

  it('perte en cours, atteinte, dépassée', () => {
    const store = makeStore([
      { date: daysAgo(30), weight: 90 },
      { date: daysAgo(1), weight: 85 },
    ]);
    store.goalWeight = 80;
    expect(store.goalText).toBe('Encore 5,0 kg');
    store.goalWeight = 85.1;
    expect(store.goalText).toBe('Objectif atteint');
    expect(store.goalProgress).toBe(100);
    store.goalWeight = 88;
    expect(store.goalText).toBe('Objectif dépassé de 3,0 kg');
  });

  it('prise de masse : une hausse est favorable', () => {
    const store = makeStore([
      { date: daysAgo(30), weight: 70 },
      { date: daysAgo(1), weight: 72 },
    ]);
    store.goalWeight = 75;
    expect(store.goalProgress).toBeCloseTo(40, 6);
    expect(store.toneClass(1)).toBe('text-kinetic-teal');
    expect(store.toneClass(-1)).toBe('text-kinetic-electric');
  });

  it('objectif égal au départ (maintien) : une baisse reste favorable, comme sans objectif', () => {
    const store = makeStore([
      { date: daysAgo(30), weight: 80 },
      { date: daysAgo(1), weight: 81 },
    ]);
    store.goalWeight = 80;
    expect(store.goalProgress).toBe(0);
    expect(store.goalText).toBe('Encore 1,0 kg');
    expect(store.toneClass(-1)).toBe('text-kinetic-teal');
    expect(store.toneClass(1)).toBe('text-kinetic-electric');
  });
});

describe('bodyweight : objectif enregistré sans pesée', () => {
  it('fin de saisie d’un objectif plausible → écrit tout de suite (même clé)', async () => {
    const deps = await getDeps();
    const set = deps.storage.set as unknown as ReturnType<typeof vi.fn>;
    set.mockClear();
    const store = makeStore([{ date: daysAgo(2), weight: 80 }]);
    store.goalWeight = 72.5;
    store.onGoalInput();
    await store.onGoalChange();
    expect(set).toHaveBeenCalledWith(STORAGE_KEYS.BODYWEIGHT_GOAL, 72.5);
    // Objectif peu plausible : rien d'écrit.
    set.mockClear();
    store.goalWeight = 15;
    store.onGoalInput();
    await store.onGoalChange();
    expect(set).not.toHaveBeenCalled();
  });

  it('un objectif chargé mais non modifié n’est pas réécrit', async () => {
    const deps = await getDeps();
    const set = deps.storage.set as unknown as ReturnType<typeof vi.fn>;
    set.mockClear();
    const store = makeStore([]);
    store.goalWeight = 70;
    await store.onGoalChange();
    expect(set).not.toHaveBeenCalled();
  });
});

describe('bodyweight : bornes de saisie', () => {
  it('776 kg refusé (virgule oubliée), message clair ; 77,6 accepté', async () => {
    const store = makeStore([{ date: daysAgo(2), weight: 77.4 }]);
    store.newWeight = 776;
    expect(store.weightIssue).toBe("776 kg, c'est beaucoup : vérifie la virgule (77,6 ?)");
    expect(store.canSave).toBe(false);
    await store.addEntry();
    expect(store.entries).toHaveLength(1);
    store.newWeight = 77.6;
    expect(store.weightIssue).toBe('');
    expect(store.canSave).toBe(true);
  });

  it('masse grasse saisie hors de 3–60 % : bloque', () => {
    const store = makeStore([]);
    store.newWeight = 80;
    store.newBf = 150;
    expect(store.bfIssue).toBe("150 %, c'est beaucoup : vérifie la virgule (15 ?)");
    expect(store.canSave).toBe(false);
    store.newBf = null;
    expect(store.canSave).toBe(true);
  });

  it('les pesées déjà enregistrées hors bornes restent affichées', () => {
    const store = makeStore([{ date: daysAgo(2), weight: 450 }]);
    store.period = 9999;
    expect(store.historyRows).toHaveLength(1);
    expect(store.latest?.weight).toBe(450);
  });
});

describe('bodyweight : historique complet', () => {
  it('121 pesées, période Tout : 10 puis « Tout afficher (111) » → 121 lignes', () => {
    const store = makeStore(
      Array.from({ length: 121 }, (_, i) => ({ date: daysAgo(130 - i), weight: 80 - i * 0.01 })),
    );
    store.period = 9999;
    expect(store.historyRows).toHaveLength(10);
    expect(store.historyRows[0]!.date).toBe(daysAgo(10));
    expect(store.historyHidden).toBe(111);
    expect(store.showAllLabel).toBe('Tout afficher (111)');
    store.showAll = true;
    expect(store.historyRows).toHaveLength(121);
    expect(store.historyHidden).toBe(0);
  });
});

describe('bodyweight : période sans pesée', () => {
  it('message « Aucune pesée sur 90 j » et bouton Tout', () => {
    const store = makeStore([
      { date: daysAgo(200), weight: 80 },
      { date: daysAgo(150), weight: 79 },
    ]);
    store.period = 90;
    expect(store.periodEmpty).toBe(true);
    expect(store.periodEmptyText).toBe('Aucune pesée sur 90 j');
    expect(store.earliest).toBeNull();
    expect(store.chartSvg()).toBe('');
    store.showAllPeriod();
    expect(store.period).toBe(9999);
    expect(store.periodEmpty).toBe(false);
    store.period = 365;
    expect(store.periodEmptyText).toBe('Aucune pesée sur 1 an');
  });

  it('pas de message sans aucune pesée', () => {
    expect(makeStore([]).periodEmpty).toBe(false);
  });

  it('fenêtre en jours locaux : le premier jour de la période est inclus', () => {
    expect(periodStartDay(90, new Date(2026, 11, 2, 23, 30))).toBe('2026-09-03');
    expect(periodStartDay(30, new Date(2026, 2, 30, 0, 15))).toBe('2026-02-28');
  });
});

describe('bodyweight : saisie rapide', () => {
  it('bumpWeight : champ vide → part de la dernière pesée, pas de 0,1 kg', () => {
    const store = makeStore([{ date: daysAgo(2), weight: 77.6 }]);
    expect(store.weightPlaceholder).toBe('77,6');
    store.bumpWeight(1);
    expect(store.newWeight).toBe(77.7);
    store.bumpWeight(-1);
    store.bumpWeight(-1);
    expect(store.newWeight).toBe(77.5);
    (store as { newWeight: unknown }).newWeight = '80,3';
    store.bumpWeight(1);
    expect(store.newWeight).toBe(80.4);
  });

  it('bumpWeight sans pesée : part de 75 kg, reste dans les bornes', () => {
    const store = makeStore([]);
    expect(store.weightPlaceholder).toBe('75,5');
    store.bumpWeight(-1);
    expect(store.newWeight).toBe(74.9);
    store.newWeight = 300;
    store.bumpWeight(1);
    expect(store.newWeight).toBe(300);
  });

  it('bumpWeight sur une valeur absurde (776) : repart de la dernière pesée, pas de 300', () => {
    const store = makeStore([{ date: daysAgo(2), weight: 77.6 }]);
    store.newWeight = 776;
    expect(store.canSave).toBe(false);
    store.bumpWeight(1);
    expect(store.newWeight).toBe(77.7);
    store.newWeight = 29;
    store.bumpWeight(1);
    expect(store.newWeight).toBe(77.7);
  });

  it('dates courtes : « 2 déc. », année seulement si ce n’est pas l’année en cours', () => {
    const store = makeStore([]);
    const year = new Date().getFullYear();
    expect(store.formatDate(`${year}-12-02`)).toBe('2 déc.');
    expect(store.formatDate(`${year - 1}-11-28`)).toBe(`28 nov. ${year - 1}`);
  });
});

describe('bodyweight : gabarit de l’historique', () => {
  const html = readFileSync(resolve(__dirname, '../../apps/web/src/pages/bodyweight.html'), 'utf8');
  const history = html.slice(html.indexOf('<!-- Historique -->'));

  it('période vide : compteur, « Modifier » et liste masqués (filteredEntries, pas entries)', () => {
    expect(history).toContain(
      '<div x-show="filteredEntries.length > 0" class="flex items-baseline gap-3">',
    );
    expect(history).toContain('<ul x-show="filteredEntries.length > 0" class="k-list">');
    expect(history).not.toContain('x-show="entries.length > 0"');
  });
});

describe('bodyweight : courbe après une correction au milieu de la série', () => {
  it('date corrigée (même poids), puis deux pesées corrigées qui se compensent : redessinée', () => {
    const store = makeStore([
      { date: daysAgo(12), weight: 80 },
      { date: daysAgo(8), weight: 79 },
      { date: daysAgo(4), weight: 78.5 },
      { date: daysAgo(1), weight: 78 },
    ]);
    const before = store.chartSvg();
    expect(store.chartSvg()).toBe(before);
    store.entries = store.entries.map((e) =>
      e.date === daysAgo(8) ? { ...e, date: daysAgo(10) } : e,
    );
    const moved = store.chartSvg();
    expect(moved).not.toBe(before);
    store.entries = store.entries.map((e, i) =>
      i === 1 ? { ...e, weight: 78.5 } : i === 2 ? { ...e, weight: 79 } : e,
    );
    expect(store.chartSvg()).not.toBe(moved);
  });
});

describe('bodyweight : écart plus petit que ce qui s’affiche', () => {
  it('30 g d’écart : « 0,0 » gris, sans signe ; dès 100 g le signe revient', () => {
    const store = makeStore([
      { date: daysAgo(2), weight: 72.55 },
      { date: daysAgo(1), weight: 72.58 },
    ]);
    const delta = store.entryDelta(store.entries[1]!, 0);
    expect(store.signed(delta)).toBe('0,0');
    expect(store.toneClass(delta)).toBe('text-gray-500');
    expect(store.signed(-0.04)).toBe('0,0');
    expect([
      store.signed(0.1),
      store.signed(-0.1),
      store.signed(-1.25),
      store.signed(null),
    ]).toEqual(['+0,1', '−0,1', '−1,3', '0,0']);
  });
});
