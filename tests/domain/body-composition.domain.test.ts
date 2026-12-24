import { describe, it, expect } from 'vitest';
import {
  bodyFatCategory,
  bodyFatMasses,
  bodyFatSeries,
  BODYWEIGHT_MAX_KG,
  BODYWEIGHT_MIN_KG,
  defaultComparePair,
  goalWeightIssue,
  goalWeightValue,
  durationLabel,
  missingNavyInputs,
  navyBodyFatPct,
  navyInputIssue,
  nearestWeight,
  photoGapLabel,
  signedKg,
  splitPercent,
  goalProgress,
  bodyweightIssue,
  bodyFatPctIssue,
  measurementIssue,
  MEASUREMENT_BOUNDS_CM,
  waistToHeight,
  WAIST_TO_HEIGHT_MARK,
  leanMassChange,
  stepBodyweight,
  periodStartDay,
  type BodyFatPoint,
} from '@kinetic/core';

describe('navyBodyFatPct (méthode US Navy)', () => {
  it('homme : 34 in de taille, 15 in de cou, 70 in → ≈ 17,5 % (formule en pouces)', () => {
    // Référence en pouces : 86,010·log10(34 − 15) − 70,041·log10(70) + 36,76 = 17,5 %
    const pct = navyBodyFatPct({ sex: 'male', heightCm: 177.8, waistCm: 86.36, neckCm: 38.1 });
    expect(pct).toBe(17.4);
  });

  it('homme : 84 / 38 cm pour 1,80 m → 15,3 %', () => {
    expect(navyBodyFatPct({ sex: 'male', heightCm: 180, waistCm: 84, neckCm: 38 })).toBe(15.3);
  });

  it('femme : 28 in taille, 38 in hanches, 13 in cou, 65 in → ≈ 25,9 % (pouces)', () => {
    const pct = navyBodyFatPct({
      sex: 'female',
      heightCm: 165.1,
      waistCm: 71.1,
      hipsCm: 96.5,
      neckCm: 33,
    });
    expect(pct).toBe(25.7);
  });

  it('femme sans hanches, mesures manquantes ou incohérentes → null', () => {
    expect(navyBodyFatPct({ sex: 'female', heightCm: 165, waistCm: 70, neckCm: 32 })).toBeNull();
    expect(navyBodyFatPct({ sex: 'male', heightCm: 180, waistCm: 0, neckCm: 38 })).toBeNull();
    expect(navyBodyFatPct({ sex: 'male', heightCm: 180, waistCm: 37, neckCm: 38 })).toBeNull();
    expect(navyBodyFatPct({ sex: 'male', heightCm: 0, waistCm: 84, neckCm: 38 })).toBeNull();
    // Hors plage physiologique
    expect(navyBodyFatPct({ sex: 'male', heightCm: 180, waistCm: 39, neckCm: 38 })).toBeNull();
  });
});

describe('catégories et masses', () => {
  it('catégories homme / femme', () => {
    expect(bodyFatCategory(4, 'male').key).toBe('essential');
    expect(bodyFatCategory(12, 'male').label).toBe('Athlétique');
    expect(bodyFatCategory(15.3, 'male').label).toBe('En forme');
    expect(bodyFatCategory(20, 'male').key).toBe('average');
    expect(bodyFatCategory(25, 'male').key).toBe('high');
    expect(bodyFatCategory(20, 'female').key).toBe('athletic');
    expect(bodyFatCategory(25.7, 'female').key).toBe('average');
    expect(bodyFatCategory(33, 'female').key).toBe('high');
  });

  it('masse grasse et masse maigre', () => {
    expect(bodyFatMasses(80, 15)).toEqual({ fatKg: 12, leanKg: 68 });
    expect(bodyFatMasses(77.6, 15.3)).toEqual({ fatKg: 11.9, leanKg: 65.7 });
  });
});

describe('série et pesées', () => {
  const weights = [
    { date: '2026-09-01', weight: 80 },
    { date: '2026-10-01', weight: 79 },
    { date: '2026-11-20', weight: 77.6 },
  ];

  it('nearestWeight : pesée la plus proche dans la fenêtre', () => {
    expect(nearestWeight(weights, '2026-10-04')).toBe(79);
    expect(nearestWeight(weights, '2026-11-01')).toBeNull();
    expect(nearestWeight(weights, '2026-11-01', 31)).toBe(77.6);
  });

  it('bodyFatSeries : ignore les mesures incomplètes, trie, ajoute les masses', () => {
    const s = bodyFatSeries(
      [
        { date: '2026-11-20', waist: 81.6, neck: 38.4 },
        { date: '2026-09-01', waist: 84, neck: 38 },
        { date: '2026-10-15', waist: 83 },
      ],
      weights,
      { sex: 'male', heightCm: 180 },
    );
    expect(s.map((p) => p.date)).toEqual(['2026-09-01', '2026-11-20']);
    expect(s[0]).toMatchObject({ pct: 15.3, weightKg: 80, fatKg: 12.2, leanKg: 67.8 });
    expect(s[1]!.pct).toBe(13.1);
    expect(bodyFatSeries([{ date: '2026-09-01', waist: 84, neck: 38 }], weights, null)).toEqual([]);
  });

  it('missingNavyInputs', () => {
    expect(missingNavyInputs({ date: 'x', waist: 84 }, { sex: 'male', heightCm: 180 })).toEqual([
      'le tour de cou',
    ]);
    expect(missingNavyInputs(null, { sex: 'female', heightCm: 165 })).toEqual([
      'le tour de cou',
      'le tour de taille',
      'le tour de hanches',
    ]);
    expect(missingNavyInputs({ date: 'x', waist: 84, neck: 38 }, null)).toEqual([
      'ta taille (profil)',
    ]);
  });
});

describe('comparateur de photos', () => {
  const photos = [
    { id: 'a', takenAt: '2026-08-01T10:00:00Z', label: 'front', bodyweightKg: 80.4 },
    { id: 'b', takenAt: '2026-08-02T10:00:00Z', label: 'side' },
    { id: 'c', takenAt: '2026-09-15T10:00:00Z', label: 'front' },
    { id: 'd', takenAt: '2026-10-24T10:00:00Z', label: 'front', bodyweightKg: 77.2 },
  ];

  it('paire par défaut : plus ancienne et plus récente de la même pose', () => {
    expect(defaultComparePair(photos)).toEqual({ beforeId: 'a', afterId: 'd' });
    // Dernière photo seule de sa pose → pose la plus fournie
    expect(
      defaultComparePair([...photos, { id: 'e', takenAt: '2026-11-01T10:00:00Z', label: 'back' }]),
    ).toEqual({ beforeId: 'a', afterId: 'd' });
    // Aucune pose en double → toutes poses confondues
    expect(defaultComparePair([photos[0]!, photos[1]!])).toEqual({
      beforeId: 'a',
      afterId: 'b',
    });
    expect(defaultComparePair([photos[0]!])).toBeNull();
  });

  it('durées lisibles', () => {
    expect(durationLabel('2026-08-01', '2026-08-01')).toBe('le même jour');
    expect(durationLabel('2026-08-01', '2026-08-02')).toBe('1 jour');
    expect(durationLabel('2026-08-01', '2026-08-11')).toBe('10 jours');
    expect(durationLabel('2026-08-01T10:00:00Z', '2026-10-24T10:00:00Z')).toBe('12 semaines');
    expect(durationLabel('2026-01-01', '2026-08-01')).toBe('7 mois');
    expect(durationLabel('2023-01-01', '2026-01-01')).toBe('3 ans');
  });

  it('écart « 12 semaines · −3,2 kg », poids de la photo puis de la pesée proche', () => {
    expect(photoGapLabel(photos[0]!, photos[3]!)).toBe('12 semaines · −3,2 kg');
    expect(photoGapLabel(photos[0]!, photos[2]!)).toBe('6 semaines');
    expect(photoGapLabel(photos[0]!, photos[2]!, [{ date: '2026-09-14', weight: 79.1 }])).toBe(
      '6 semaines · −1,3 kg',
    );
  });

  it('photo prise après minuit : comptée à son jour local, comme la date affichée', () => {
    const tz = process.env['TZ'];
    process.env['TZ'] = 'Europe/Paris';
    try {
      const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
      const before = { id: 'a', takenAt: at(20, 12) };
      const after = { id: 'b', takenAt: at(22, 0, 30) }; // 21 novembre en temps universel
      expect(photoGapLabel(before, after)).toBe('2 jours');
      const weights = [
        { date: '2026-11-20', weight: 80 },
        { date: '2026-11-21', weight: 79 },
        { date: '2026-11-22', weight: 78 },
      ];
      expect(photoGapLabel(before, after, weights)).toBe('2 jours · −2,0 kg');
    } finally {
      if (tz === undefined) delete process.env['TZ'];
      else process.env['TZ'] = tz;
    }
  });

  it('signedKg et splitPercent', () => {
    expect(signedKg(0.42)).toBe('+0,4 kg');
    expect(signedKg(-0.01)).toBe('0,0 kg');
    expect(splitPercent(150, 100, 200)).toBe(25);
    expect(splitPercent(-50, 0, 200)).toBe(0);
    expect(splitPercent(500, 0, 200)).toBe(100);
    expect(splitPercent(10, 0, 0)).toBe(50);
  });
});

describe('navyInputIssue (mesures incohérentes)', () => {
  const man = { sex: 'male' as const, heightCm: 178 };
  it('taille ≤ cou : message clair au lieu de NaN', () => {
    expect(navyBodyFatPct({ ...man, waistCm: 38, neckCm: 40 })).toBeNull();
    expect(navyInputIssue({ date: '2026-11-01', waist: 38, neck: 40 }, man)).toContain(
      'plus grand que le tour de cou',
    );
  });
  it('taille de profil improbable', () => {
    expect(
      navyInputIssue({ date: '2026-11-01', waist: 85, neck: 38 }, { sex: 'male', heightCm: 17 }),
    ).toContain('17 cm');
  });
  it('mesures valides ou incomplètes : rien à signaler', () => {
    expect(navyInputIssue({ date: '2026-11-01', waist: 85, neck: 38 }, man)).toBeNull();
    expect(navyInputIssue({ date: '2026-11-01', waist: 85 }, man)).toBeNull();
    expect(navyInputIssue(null, man)).toBeNull();
  });
});

describe('objectif de poids : bornes plausibles', () => {
  it('mêmes bornes que la pesée (30 à 300 kg)', () => {
    expect(BODYWEIGHT_MIN_KG).toBe(30);
    expect(BODYWEIGHT_MAX_KG).toBe(300);
  });

  it('refuse 15 kg avec un message clair', () => {
    expect(goalWeightIssue(15)).toBe('Objectif peu plausible : 15 kg. Vérifie la valeur.');
    expect(goalWeightIssue(12.5)).toBe('Objectif peu plausible : 12,5 kg. Vérifie la valeur.');
    expect(goalWeightIssue(29.9)).not.toBeNull();
    expect(goalWeightIssue(300.5)).not.toBeNull();
    expect(goalWeightIssue(750)).toBe('Objectif peu plausible : 750 kg. Vérifie la valeur.');
  });

  it('accepte les objectifs valides, bornes comprises', () => {
    for (const g of [30, 55, 70, 76, 120.5, 300]) expect(goalWeightIssue(g)).toBeNull();
  });

  it("un champ vide ou invalide n'est pas une erreur (objectif optionnel)", () => {
    for (const g of [null, undefined, '', 0, Number.NaN, '70']) {
      expect(goalWeightIssue(g)).toBeNull();
      expect(goalWeightValue(g)).toBeNull();
    }
    expect(goalWeightValue(72.5)).toBe(72.5);
  });

  it('refuse un objectif négatif (il ne doit jamais être enregistré)', () => {
    expect(goalWeightIssue(-5)).toBe('Objectif peu plausible : -5 kg. Vérifie la valeur.');
    expect(goalWeightIssue(-72.5)).toBe('Objectif peu plausible : -72,5 kg. Vérifie la valeur.');
    expect(goalWeightValue(-5)).toBeNull();
  });
});

describe('goalProgress (progression signée vers l’objectif)', () => {
  it('perte : 90 → 85 pour 80 = 50 %, encore 5 kg, baisse favorable', () => {
    expect(goalProgress({ startKg: 90, latestKg: 85, goalKg: 80 })).toEqual({
      pct: 50,
      reached: false,
      remainingKg: 5,
      goodWhenDown: true,
    });
  });

  it('prise : 70 → 72 pour 75 = 40 %, hausse favorable', () => {
    const g = goalProgress({ startKg: 70, latestKg: 72, goalKg: 75 });
    expect(g.pct).toBeCloseTo(40, 9);
    expect(g.reached).toBe(false);
    expect(g.remainingKg).toBe(3);
    expect(g.goodWhenDown).toBe(false);
  });

  it('éloignement : 83 kg pour un objectif de 76 (départ 80) → 0 %, jamais atteint', () => {
    const g = goalProgress({ startKg: 80, latestKg: 83, goalKg: 76 });
    expect(g.pct).toBe(0);
    expect(g.reached).toBe(false);
    expect(g.remainingKg).toBe(7);
    // Prise : s'éloigner vers le bas donne aussi 0.
    expect(goalProgress({ startKg: 70, latestKg: 68, goalKg: 75 }).pct).toBe(0);
  });

  it('dépassement dans le bon sens : atteint, 100 %, écart = dépassement', () => {
    expect(goalProgress({ startKg: 90, latestKg: 78.5, goalKg: 80 })).toEqual({
      pct: 100,
      reached: true,
      remainingKg: 1.5,
      goodWhenDown: true,
    });
    // Limite connue : nouvel objectif entre le départ et l'actuel → « dépassé ».
    const g = goalProgress({ startKg: 90, latestKg: 80, goalKg: 85 });
    expect(g.reached).toBe(true);
    expect(g.remainingKg).toBe(5);
  });

  it('à 0,1 kg près : atteint ; au-delà : non', () => {
    expect(goalProgress({ startKg: 90, latestKg: 80.1, goalKg: 80 }).reached).toBe(true);
    expect(goalProgress({ startKg: 90, latestKg: 80.2, goalKg: 80 }).reached).toBe(false);
  });

  it('objectif égal au départ (maintien) : atteint seulement à 0,1 kg près', () => {
    expect(goalProgress({ startKg: 75, latestKg: 75, goalKg: 75 })).toMatchObject({
      pct: 100,
      reached: true,
      remainingKg: 0,
    });
    const away = goalProgress({ startKg: 75, latestKg: 77, goalKg: 75 });
    expect(away).toMatchObject({ pct: 0, reached: false, remainingKg: 2, goodWhenDown: false });
  });
});

describe('bornes de saisie', () => {
  it('bodyweightIssue : 30 et 300 inclus, au-delà refusé avec un message', () => {
    expect(bodyweightIssue(BODYWEIGHT_MIN_KG)).toBeNull();
    expect(bodyweightIssue(BODYWEIGHT_MAX_KG)).toBeNull();
    expect(bodyweightIssue(77.6)).toBeNull();
    expect(bodyweightIssue(null)).toBeNull();
    expect(bodyweightIssue('')).toBeNull();
    expect(bodyweightIssue(776)).toBe("776 kg, c'est beaucoup : vérifie la virgule (77,6 ?)");
    expect(bodyweightIssue(300.1)).toBe(
      "300,1 kg, c'est beaucoup : saisis une valeur entre 30 et 300 kg.",
    );
    expect(bodyweightIssue(29.9)).toBe(
      "29,9 kg, c'est peu : saisis une valeur entre 30 et 300 kg.",
    );
    expect(bodyweightIssue(-5)).toBe("-5 kg, c'est peu : saisis une valeur entre 30 et 300 kg.");
  });

  it('bodyFatPctIssue : 3 à 60 %', () => {
    expect(bodyFatPctIssue(3)).toBeNull();
    expect(bodyFatPctIssue(60)).toBeNull();
    expect(bodyFatPctIssue(2.9)).toBe("2,9 %, c'est peu : saisis une valeur entre 3 et 60 %.");
    expect(bodyFatPctIssue(60.5)).toBe(
      "60,5 %, c'est beaucoup : saisis une valeur entre 3 et 60 %.",
    );
    expect(bodyFatPctIssue(155)).toBe("155 %, c'est beaucoup : vérifie la virgule (15,5 ?)");
  });

  it('measurementIssue : une plage par zone, bornes incluses', () => {
    expect(Object.keys(MEASUREMENT_BOUNDS_CM).sort()).toEqual(
      [
        'chest',
        'hips',
        'leftBicep',
        'leftCalf',
        'leftThigh',
        'neck',
        'rightBicep',
        'rightCalf',
        'rightThigh',
        'shoulders',
        'waist',
      ].sort(),
    );
    for (const [key, [min, max]] of Object.entries(MEASUREMENT_BOUNDS_CM)) {
      expect(measurementIssue(key, min), key).toBeNull();
      expect(measurementIssue(key, max), key).toBeNull();
      expect(measurementIssue(key, min - 0.5), key).toMatch(/c'est peu/);
      expect(measurementIssue(key, max + 0.5), key).toMatch(/c'est beaucoup/);
    }
    expect(measurementIssue('waist', 845)).toBe(
      "845 cm, c'est beaucoup : vérifie la virgule (84,5 ?)",
    );
    expect(measurementIssue('neck', 10)).toBe(
      "10 cm, c'est peu : saisis une valeur entre 20 et 70 cm.",
    );
    expect(measurementIssue('waist', null)).toBeNull();
    expect(measurementIssue('inconnue', 999)).toBeNull();
  });
});

describe('indicateurs', () => {
  it('waistToHeight : arrondi à 0,01, repère 0,5', () => {
    expect(WAIST_TO_HEIGHT_MARK).toBe(0.5);
    expect(waistToHeight(82, 178)).toBe(0.46);
    expect(waistToHeight(90, 180)).toBe(0.5);
    expect(waistToHeight(null, 180)).toBeNull();
    expect(waistToHeight(82, 0)).toBeNull();
  });

  it('leanMassChange : premier et dernier point avec masse maigre', () => {
    const p = (date: string, leanKg: number | null): BodyFatPoint => ({
      date,
      pct: 15,
      weightKg: leanKg === null ? null : 80,
      fatKg: leanKg === null ? null : 12,
      leanKg,
    });
    expect(leanMassChange([p('2026-09-01', null), p('2026-10-07', 66.6)])).toBeNull();
    expect(
      leanMassChange([
        p('2026-09-01', null),
        p('2026-10-07', 66.6),
        p('2026-11-01', null),
        p('2026-11-20', 67.4),
      ]),
    ).toEqual({ deltaKg: 0.8, fromDate: '2026-10-07', toDate: '2026-11-20' });
  });
});

describe('stepBodyweight (− / + de la pesée)', () => {
  it('pas de 0,1 kg depuis la valeur saisie (nombre ou « 80,3 »)', () => {
    expect(stepBodyweight(77.6, 1, 70)).toBe(77.7);
    expect(stepBodyweight('80,3', -1, 70)).toBe(80.2);
    expect(stepBodyweight(300, 1, 70)).toBe(300);
    expect(stepBodyweight(30, -1, 70)).toBe(30);
  });

  it('champ vide ou illisible : part de la dernière pesée, sinon de 75 kg', () => {
    expect(stepBodyweight('', 1, 77.6)).toBe(77.7);
    expect(stepBodyweight(null, -1, null)).toBe(74.9);
    expect(stepBodyweight('abc', 1, 77.6)).toBe(77.7);
  });

  it('valeur hors bornes (776, 29) : repart de la dernière pesée au lieu de sauter à une borne', () => {
    expect(stepBodyweight(776, 1, 77.6)).toBe(77.7);
    expect(stepBodyweight(29, 1, 77.6)).toBe(77.7);
    expect(stepBodyweight(776, -1, null)).toBe(74.9);
  });
});

describe('periodStartDay (fenêtres de période en jours locaux)', () => {
  it('compte les jours du calendrier local, pas des tranches de 24 h', () => {
    expect(periodStartDay(90, new Date(2026, 11, 2, 23, 30))).toBe('2026-09-03');
    expect(periodStartDay(30, new Date(2026, 2, 30, 0, 15))).toBe('2026-02-28');
    expect(periodStartDay(0, new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
  });
});
