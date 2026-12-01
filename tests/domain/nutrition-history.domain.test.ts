import { describe, expect, it } from 'vitest';
import {
  KCAL_PER_KG,
  MAINTENANCE_RULES,
  dayIntake,
  daySpan,
  estimateMaintenance,
  formatKcal,
  isIsoDay,
  kcalBuckets,
  maintenanceSentence,
  maintenanceTargetSentence,
  nutritionLogDates,
  nutritionRange,
  roundTo50,
  shiftDay,
  summarizeIntakes,
  targetStatus,
  weightPoints,
  weightSlopePerDay,
  weightTrend,
  type DayIntake,
  type WeightPoint,
} from '../../packages/core/src/domain/nutrition-history.domain';

const food = (name: string, kcal: number, p = 0, c = 0, f = 0) => ({
  name,
  kcalPer100: kcal,
  proteinPer100: p,
  carbsPer100: c,
  fatPer100: f,
});

/** Jour renseigné de `kcal` kcal (100 g d'un aliment à `kcal` kcal/100 g). */
function intake(date: string, kcal: number): DayIntake {
  return dayIntake(date, [
    {
      id: date,
      mealName: 'Déjeuner',
      loggedAt: '',
      items: [{ food: food('X', kcal), grams: 100 }],
    },
  ]);
}

/** `n` jours consécutifs à partir de `from`, sauf ceux de `skip` (index). */
function streak(from: string, n: number, kcal: number, skip: number[] = []): DayIntake[] {
  return Array.from({ length: n }, (_, i) => i)
    .filter((i) => !skip.includes(i))
    .map((i) => intake(shiftDay(from, i), kcal));
}

describe('dates', () => {
  it('jours valides, écarts et décalages (changements de mois et d’année)', () => {
    expect(isIsoDay('2026-02-28')).toBe(true);
    expect(isIsoDay('2026-02-30')).toBe(false);
    expect(isIsoDay('2026-2-3')).toBe(false);
    expect(isIsoDay(42)).toBe(false);
    expect(daySpan('2026-01-30', '2026-03-01')).toBe(30);
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('dates des journaux parmi les clés, triées, sans doublon ni clé invalide', () => {
    const p = 'kinetic:nutrition:log:';
    expect(
      nutritionLogDates(
        [`${p}2026-03-02`, 'kinetic:other', `${p}2026-01-05`, `${p}bad`, `${p}2026-03-02`],
        p,
      ),
    ).toEqual(['2026-01-05', '2026-03-02']);
  });
});

describe('dayIntake', () => {
  it('additionne repas et macros, regroupe un repas en double, ignore les lignes invalides', () => {
    const d = dayIntake('2026-01-01', [
      {
        mealName: 'Matin',
        items: [
          { food: food("Flocons d'avoine", 372, 13.5, 58.7, 7), grams: 80 },
          { food: { name: '' }, grams: 50 },
          { food: food('Skyr', 63, 11, 4, 0.2), grams: 0 },
        ],
      },
      { mealName: 'Matin', items: [{ food: food('Banane', 89, 1.1, 22.8, 0.3), grams: 120 }] },
      { mealName: 'Dîner', items: [] },
      null,
      'x',
    ]);
    expect(d.logged).toBe(true);
    expect(d.kcal).toBe(Math.round(372 * 0.8 + 89 * 1.2));
    expect(d.proteinG).toBeCloseTo(13.5 * 0.8 + 1.1 * 1.2, 1);
    expect(d.meals).toHaveLength(1);
    expect(d.meals[0]!.items.map((i) => i.name)).toEqual(["Flocons d'avoine", 'Banane']);
    expect(d.meals[0]!.kcal).toBe(298 + 107);
  });

  it('journal vide, absent ou à 0 kcal : jour non renseigné', () => {
    expect(dayIntake('2026-01-01', null).logged).toBe(false);
    expect(dayIntake('2026-01-01', []).logged).toBe(false);
    expect(
      dayIntake('2026-01-01', [
        { mealName: 'Matin', items: [{ food: food('Eau', 0), grams: 500 }] },
      ]).logged,
    ).toBe(false);
  });
});

describe('périodes et moyennes', () => {
  it('7 j / 30 j / 90 j : jours complets finissant hier ; Tout commence au premier journal', () => {
    expect(nutritionRange(7, '2026-03-10', null)).toEqual({
      from: '2026-03-03',
      to: '2026-03-09',
      days: 7,
    });
    expect(nutritionRange(30, '2026-03-10', null).from).toBe('2026-02-08');
    expect(nutritionRange(90, '2026-03-10', null).days).toBe(90);
    expect(nutritionRange('all', '2026-03-10', '2026-01-01')).toEqual({
      from: '2026-01-01',
      to: '2026-03-09',
      days: 68,
    });
    // Premier journal aujourd'hui (ou aucun) : aucun jour complet.
    expect(nutritionRange('all', '2026-03-10', null).days).toBe(0);
    expect(nutritionRange('all', '2026-03-10', '2026-03-10').days).toBe(0);
  });

  it('la journée en cours (pas finie) n’entre ni dans les moyennes ni dans les barres', () => {
    // Revue : aujourd'hui noté à moitié (1 134 kcal) faisait passer la moyenne 7 j de
    // 2 342 à 2 140 kcal et la pastille de « Dans la cible » à « −372 kcal ».
    const today = '2026-12-01';
    const intakes = [
      intake('2026-11-26', 2623),
      intake('2026-11-27', 2438),
      intake('2026-11-28', 2388),
      intake('2026-11-29', 2491),
      intake('2026-11-30', 1768),
      intake(today, 1134),
    ];
    const range = nutritionRange(7, today, null);
    const s = summarizeIntakes(intakes, range);
    expect(s.loggedDays).toBe(5);
    expect(s.average?.kcal).toBe(2342);
    expect(targetStatus(s.average!.kcal, 2512)).toBe('ok');
    const bars = kcalBuckets(intakes, range, 1);
    expect(bars.at(-1)).toEqual({
      from: '2026-11-30',
      to: '2026-11-30',
      kcal: 1768,
      loggedDays: 1,
    });
    expect(kcalBuckets(intakes, range, 7)).toEqual([
      { from: '2026-11-24', to: '2026-11-30', kcal: 2342, loggedDays: 5 },
    ]);
    // Même apport moyen en haut de page et dans la phrase de maintenance.
    const month = [...streak('2026-11-10', 16, 2342), ...intakes];
    const range30 = nutritionRange(30, today, null);
    const e = estimateMaintenance({
      intakes: month,
      weights: [
        { date: '2026-11-10', weight: 80 },
        { date: '2026-11-30', weight: 80 },
      ],
      range: range30,
      today,
    });
    expect(e.ok && e.avgKcal).toBe(summarizeIntakes(month, range30).average!.kcal);
  });

  it('moyennes sur les seuls jours renseignés de la période, du plus récent au plus ancien', () => {
    const range = nutritionRange(7, '2026-03-10', null);
    const s = summarizeIntakes(
      [
        intake('2026-03-01', 9000),
        intake('2026-03-05', 2000),
        intake('2026-03-09', 2500),
        dayIntake('2026-03-10', []),
      ],
      range,
    );
    expect(s.loggedDays).toBe(2);
    expect(s.logged.map((d) => d.date)).toEqual(['2026-03-09', '2026-03-05']);
    expect(s.average?.kcal).toBe(2250);
    expect(summarizeIntakes([], range).average).toBeNull();
  });

  it('écart à l’objectif : ±10 % dans la cible', () => {
    expect(targetStatus(2000, 2500)).toBe('under');
    expect(targetStatus(2300, 2500)).toBe('ok');
    expect(targetStatus(2750, 2500)).toBe('ok');
    expect(targetStatus(2800, 2500)).toBe('over');
    expect(targetStatus(2000, 0)).toBe('none');
    expect(targetStatus(2000, null)).toBe('none');
  });

  it('calories par jour, puis par semaine (moyenne des jours renseignés)', () => {
    const range = { from: '2026-03-04', to: '2026-03-10', days: 7 };
    const days = kcalBuckets([intake('2026-03-04', 2000), intake('2026-03-10', 3000)], range, 1);
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ from: '2026-03-04', to: '2026-03-04', kcal: 2000, loggedDays: 1 });
    expect(days[1]!.kcal).toBeNull();
    const weeks = kcalBuckets(
      [intake('2026-02-20', 1000), intake('2026-03-04', 2000), intake('2026-03-10', 3000)],
      { from: '2026-02-20', to: '2026-03-10', days: 19 },
      7,
    );
    expect(weeks.map((w) => [w.from, w.to, w.kcal])).toEqual([
      ['2026-02-20', '2026-02-24', 1000],
      ['2026-02-25', '2026-03-03', null],
      ['2026-03-04', '2026-03-10', 2500],
    ]);
  });
});

describe('poids : pesées, tendance, pente', () => {
  it('pesées valides, une par jour, triées', () => {
    expect(
      weightPoints([
        { date: '2026-01-03', weight: 80 },
        { date: '2026-01-01T08:00:00Z', weight: 81 },
        { date: '2026-01-03', weight: 79.5 },
        { date: 'x', weight: 80 },
        { date: '2026-01-02', weight: -1 },
        null,
      ]),
    ).toEqual([
      { date: '2026-01-01', weight: 81 },
      { date: '2026-01-03', weight: 79.5 },
    ]);
    expect(weightPoints('oops')).toEqual([]);
  });

  it('tendance lissée : suit le poids avec retard, plus vite après un long écart', () => {
    const t = weightTrend([
      { date: '2026-01-01', weight: 80 },
      { date: '2026-01-02', weight: 81 },
      { date: '2026-01-12', weight: 81 },
    ]);
    expect(t[0]!.trend).toBe(80);
    expect(t[1]!.trend).toBeCloseTo(80.1, 2);
    // 10 jours d'écart : 1 − 0,9^10 ≈ 65 % du chemin.
    expect(t[2]!.trend).toBeCloseTo(80.1 + 0.9 * (1 - 0.9 ** 10), 2);
  });

  it('pente des moindres carrés en kg/jour', () => {
    const pts: WeightPoint[] = [0, 7, 14, 21].map((d, i) => ({
      date: shiftDay('2026-01-01', d),
      weight: 80 - 0.5 * i + (i % 2 ? 0.1 : -0.1),
    }));
    expect(weightSlopePerDay(pts)! * 7).toBeCloseTo(-0.46, 2);
    expect(weightSlopePerDay(pts.slice(0, 1))).toBeNull();
    expect(weightSlopePerDay([pts[0]!, { ...pts[0]! }])).toBeNull();
  });
});

describe('maintenance estimée', () => {
  const range = nutritionRange(30, '2026-03-31', null); // 2026-03-01 → 2026-03-30

  it('apport moyen − variation de poids × 7 700, arrondi à 50 kcal', () => {
    const intakes = streak('2026-03-01', 28, 2400, [3, 10, 17]); // 25 / 28 jours
    const weights = [0, 7, 14, 21, 27].map((d) => ({
      date: shiftDay('2026-03-01', d),
      weight: 80 - (0.5 / 7) * d,
    }));
    const e = estimateMaintenance({ intakes, weights, range });
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(e.days).toBe(28);
    expect(e.loggedDays).toBe(25);
    expect(e.weeks).toBe(4);
    expect(e.avgKcal).toBe(2400);
    expect(e.kgPerWeek).toBeCloseTo(-0.5, 5);
    // 2400 + 0,5 × 7700 / 7 = 2950
    expect(e.maintenanceKcal).toBe(roundTo50(2400 + (0.5 * KCAL_PER_KG) / 7));
    expect(e.maintenanceKcal).toBe(2950);
    expect(e.plausible).toBe(true);
    expect(maintenanceSentence(e)).toBe(
      "Sur 4 semaines, à 2 400 kcal/j en moyenne, tu as perdu 0,50 kg/sem : ta maintenance est d'environ 2 950 kcal.",
    );
  });

  it('prise de poids et poids stable', () => {
    const intakes = streak('2026-03-01', 21, 3000);
    const up = estimateMaintenance({
      intakes,
      weights: [
        { date: '2026-03-01', weight: 70 },
        { date: '2026-03-21', weight: 70.6 },
      ],
      range,
    });
    expect(up.ok && up.kgPerWeek).toBeCloseTo(0.21, 2);
    expect(up.ok && maintenanceSentence(up)).toContain('tu as pris 0,21 kg/sem');
    const flat = estimateMaintenance({
      intakes,
      weights: [
        { date: '2026-03-01', weight: 70 },
        { date: '2026-03-21', weight: 70.05 },
      ],
      range,
    });
    expect(flat.ok && maintenanceSentence(flat)).toContain('ton poids est resté stable');
    expect(flat.ok && flat.maintenanceKcal).toBe(3000);
  });

  it('seuils exacts : 14 jours, 70 %, 2 pesées sur 10 jours', () => {
    const R = MAINTENANCE_RULES;
    const weights = [
      { date: '2026-03-01', weight: 80 },
      { date: shiftDay('2026-03-01', R.minWeighSpanDays), weight: 79.8 },
    ];
    // 14 jours, 10 renseignés (71 %) : suffisant.
    const enough = streak('2026-03-01', 14, 2500, [1, 4, 7, 10]);
    expect(estimateMaintenance({ intakes: enough, weights, range }).ok).toBe(true);
    // 13 jours : trop court.
    const short = estimateMaintenance({ intakes: streak('2026-03-01', 13, 2500), weights, range });
    expect(short.ok).toBe(false);
    expect(!short.ok && short.missing).toEqual([
      'Il faut au moins 14 jours entre le premier et le dernier jour renseigné (actuellement 13).',
    ]);
    // 14 jours, 9 renseignés (64 %) : pas assez réguliers.
    const sparse = estimateMaintenance({
      intakes: streak('2026-03-01', 14, 2500, [1, 3, 5, 7, 9]),
      weights,
      range,
    });
    expect(!sparse.ok && sparse.missing).toEqual([
      'Il faut au moins 70 % de jours renseignés (actuellement 64 % : 9 sur 14).',
    ]);
    // Pesées sur 9 jours seulement.
    const close = estimateMaintenance({
      intakes: streak('2026-03-01', 14, 2500),
      weights: [weights[0]!, { date: '2026-03-10', weight: 79.9 }],
      range,
    });
    expect(!close.ok && close.missing).toEqual([
      'Entre le premier jour renseigné et le lendemain du dernier, tes pesées doivent couvrir au moins 10 jours (actuellement 9).',
    ]);
  });

  it('dit précisément tout ce qui manque', () => {
    const none = estimateMaintenance({ intakes: [], weights: [], range });
    expect(!none.ok && none.missing).toEqual([
      'Il faut au moins 14 jours entre le premier et le dernier jour renseigné (actuellement 0).',
      'Il faut au moins 2 pesées entre le premier jour renseigné et le lendemain du dernier (actuellement 0).',
    ]);
    const week = estimateMaintenance({
      intakes: streak('2026-03-24', 7, 2500),
      weights: [],
      range: nutritionRange(7, '2026-03-31', null),
    });
    expect(!week.ok && week.missing[0]).toBe(
      'La période de 7 jours est trop courte : choisis 30 j, 90 j ou Tout (14 jours minimum).',
    );
    // Pesée hors de la fenêtre des jours renseignés : non comptée.
    const outside = estimateMaintenance({
      intakes: streak('2026-03-10', 14, 2500),
      weights: [
        { date: '2026-03-01', weight: 80 },
        { date: '2026-03-15', weight: 80 },
      ],
      range,
    });
    expect(!outside.ok && outside.weighIns).toBe(1);
  });

  it('« Tout » avec moins de 14 jours : pas de consigne impossible (choisir une autre période)', () => {
    const today = '2026-03-31';
    const all = estimateMaintenance({
      intakes: streak('2026-03-21', 10, 2500),
      weights: [],
      range: nutritionRange('all', today, '2026-03-21'),
      today,
      period: 'all',
    });
    expect(!all.ok && all.missing[0]).toBe(
      'Il faut au moins 14 jours entre le premier et le dernier jour renseigné (actuellement 10).',
    );
    expect(!all.ok && all.missing.join(' ')).not.toContain('choisis');
  });

  it('la pesée du lendemain du dernier jour renseigné (ce matin) compte', () => {
    // Revue : apports de J-29 à J-1, pesées à J-20 et aujourd'hui → « 1 pesée ».
    const today = '2026-03-31';
    const e = estimateMaintenance({
      intakes: streak(shiftDay(today, -29), 29, 2500),
      weights: [
        { date: shiftDay(today, -20), weight: 80 },
        { date: today, weight: 79.6 },
      ],
      range: nutritionRange(30, today, null),
      today,
    });
    expect(e.weighIns).toBe(2);
    expect(e.weighSpanDays).toBe(20);
    expect(e.ok).toBe(true);
    // La veille du premier jour renseigné, elle, reste hors fenêtre.
    const before = estimateMaintenance({
      intakes: streak('2026-03-10', 14, 2500),
      weights: [
        { date: '2026-03-09', weight: 80 },
        { date: '2026-03-24', weight: 80 },
      ],
      range,
    });
    expect(before.weighIns).toBe(1);
  });

  it('message des pesées : précise la fenêtre (pesées anciennes hors des jours renseignés)', () => {
    // Revue : journaux depuis le 20 nov., pesées tous les 2 jours depuis début octobre.
    const today = '2026-12-01';
    const weights: WeightPoint[] = [];
    for (let d = '2026-10-05'; d <= '2026-11-29'; d = shiftDay(d, 2))
      weights.push({ date: d, weight: 80 });
    const e = estimateMaintenance({
      intakes: streak('2026-11-20', 11, 2500),
      weights,
      range: nutritionRange(30, today, null),
      today,
    });
    expect(!e.ok && e.missing).toContain(
      'Entre le premier jour renseigné et le lendemain du dernier, tes pesées doivent couvrir au moins 10 jours (actuellement 8).',
    );
  });

  it('la journée en cours (pas finie) ne compte pas', () => {
    const intakes = [...streak('2026-03-01', 20, 2500), intake('2026-03-21', 400)];
    const weights = [
      { date: '2026-03-01', weight: 80 },
      { date: '2026-03-20', weight: 80 },
    ];
    const all = estimateMaintenance({ intakes, weights, range });
    const done = estimateMaintenance({ intakes, weights, range, today: '2026-03-21' });
    expect(all.ok && all.loggedDays).toBe(21);
    expect(done.ok && done.loggedDays).toBe(20);
    expect(done.ok && done.avgKcal).toBe(2500);
  });

  it('résultat peu plausible signalé (journées incomplètes)', () => {
    const e = estimateMaintenance({
      intakes: streak('2026-03-01', 21, 600),
      weights: [
        { date: '2026-03-01', weight: 80 },
        { date: '2026-03-21', weight: 80 },
      ],
      range,
    });
    expect(e.ok && e.plausible).toBe(false);
  });

  it('comparaison avec l’objectif actuel en une phrase', () => {
    expect(maintenanceTargetSentence(2950, 2600)).toBe(
      "Ton objectif actuel (2 600 kcal) est d'environ 350 kcal en dessous de cette maintenance.",
    );
    expect(maintenanceTargetSentence(2500, 2800)).toContain('300 kcal au-dessus');
    // Écart arrondi à 50 comme l'estimation (revue : « 188 kcal » d'une valeur à ±25 près).
    expect(maintenanceTargetSentence(2700, 2512)).toBe(
      "Ton objectif actuel (2 512 kcal) est d'environ 200 kcal en dessous de cette maintenance.",
    );
    expect(maintenanceTargetSentence(2500, 2560)).toBe(
      'Ton objectif actuel (2 560 kcal) est proche de cette maintenance.',
    );
    expect(maintenanceTargetSentence(2500, null)).toBe('');
    expect(formatKcal(12345.4)).toBe('12 345');
  });
});
