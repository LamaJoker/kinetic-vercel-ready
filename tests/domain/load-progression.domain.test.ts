import { describe, it, expect } from 'vitest';
import {
  planNextLoad,
  nextSetDraft,
  planForSetIndex,
  repRangeFor,
  defaultIncrementKg,
  isLowerBodyLift,
  preferSessionType,
  usualGapDays,
  type ProgressionContext,
  type ProgressionSessionInput,
} from '@kinetic/core';

const s = (weightKg: number, reps: number, rpe?: number, kind?: string) => ({
  weightKg,
  reps,
  ...(rpe !== undefined ? { rpe } : {}),
  ...(kind ? { kind } : {}),
});

let n = 0;
function session(
  sets: ReturnType<typeof s>[],
  day = 1,
  extra: Partial<ProgressionSessionInput> = {},
): ProgressionSessionInput {
  n++;
  return {
    sessionId: `s${n}`,
    startedAt: `2026-12-${String(day).padStart(2, '0')}T18:00:00Z`,
    name: 'Pull B',
    sets,
    ...extra,
  };
}

function ctx(
  lastSessions: ProgressionSessionInput[],
  extra: Partial<ProgressionContext> = {},
): ProgressionContext {
  return {
    lastSessions,
    range: { min: 8, max: 12 },
    targetRpe: 8,
    equipment: 'barbell',
    ...extra,
  };
}

describe('planNextLoad : régression utilisateur (26 kg × 17 → 10 kg × 12)', () => {
  const history = [session([s(26, 17, 8), s(26, 17, 8), s(26, 17, 8)])];

  it('modèle 3 × 12, poids visé 10 kg : ignoré, on part de 26 kg (fourchette 12-16)', () => {
    const plan = planNextLoad(
      ctx(history, {
        range: repRangeFor(12, 'hypertrophie'),
        plannedWeightKg: 10,
        equipment: 'dumbbell',
      }),
    );
    // 17 reps partout, au-dessus du haut de la fourchette 12-16 : +1 pas, retour à 12.
    expect(plan).toMatchObject({ action: 'add_load', weightKg: 28, reps: 12 });
    expect(plan.weightKg).toBeGreaterThanOrEqual(28);
    expect(plan.weightKg).toBeLessThanOrEqual(31.5);
    expect(plan.details.join(' ')).toContain(
      'Ton modèle visait 10 kg, mais tu as fait 26 kg × 17 la dernière fois : on part de ton historique.',
    );
    expect(plan.referenceLabel).toBe('26 × 17 · 26 × 17 · 26 × 17 (Pull B, 1er déc.)');
    expect(plan.referenceWeightKg).toBe(26);
  });

  it('fourchette 8-12 (objectif Hypertrophie) : saut estimé ≈ 30 kg × 12, jamais sous 26 kg', () => {
    const plan = planNextLoad(ctx(history, { plannedWeightKg: 10, equipment: 'dumbbell' }));
    expect(plan).toMatchObject({ action: 'jump_load', weightKg: 30, reps: 12 });
    expect(plan.weightKg).toBeGreaterThanOrEqual(26);
  });

  it('saut plafonné à +20 % et au moins un pas', () => {
    const big = planNextLoad(ctx([session([s(26, 40, 6)])], { incrementKg: 0.5 }));
    expect(big.weightKg).toBeLessThanOrEqual(26 * 1.2);
    const small = planNextLoad(ctx([session([s(100, 15, 10)])], { incrementKg: 2.5 }));
    expect(small.action).toBe('jump_load');
    expect(small.weightKg).toBeGreaterThanOrEqual(102.5);
  });
});

describe('nextSetDraft : valider la série suivante en un appui', () => {
  const plan = { weightKg: 60, reps: 12, minReps: 8 };

  it('première série : le plan ; ensuite la série qu’on vient de faire', () => {
    expect(nextSetDraft(plan, [])).toEqual({ weightKg: 60, reps: 12 });
    expect(nextSetDraft(plan, [s(60, 10, 8)])).toEqual({ weightKg: 60, reps: 10 });
    expect(nextSetDraft(plan, [s(60, 14, 8)])).toEqual({ weightKg: 60, reps: 14 });
  });

  it('série à l’échec : une rep de moins, jamais sous 1', () => {
    expect(nextSetDraft(plan, [s(60, 9, 10)])).toEqual({ weightKg: 60, reps: 8 });
    expect(nextSetDraft(plan, [s(60, 1, 10)])).toEqual({ weightKg: 60, reps: 1 });
  });

  it('charge baissée après celle du plan : gardée ; montée plus légère : retour au plan', () => {
    expect(nextSetDraft(plan, [s(60, 9, 8), s(55, 10, 8)])).toEqual({ weightKg: 55, reps: 10 });
    expect(nextSetDraft(plan, [s(30, 12, 6)])).toEqual({ weightKg: 60, reps: 12 });
  });

  it('charge ratée d’emblée plus bas : gardée ; mini-séries ignorées', () => {
    expect(nextSetDraft(plan, [s(55, 6, 8)])).toEqual({ weightKg: 55, reps: 6 });
    expect(nextSetDraft(plan, [s(60, 10, 8), s(40, 8, 9, 'drop')])).toEqual({
      weightKg: 60,
      reps: 10,
    });
  });

  it('exercice jamais fait : rien, puis sa propre série (pas celle d’un autre exercice)', () => {
    expect(nextSetDraft(null, [])).toBeNull();
    expect(nextSetDraft(null, [s(20, 12, 7)])).toEqual({ weightKg: 20, reps: 12 });
  });
});

describe('planNextLoad : back-off et échauffements', () => {
  it('série légère de fin (≤ 85 %) ignorée : référence 26 kg ; série 3 jamais à 10 kg', () => {
    const plan = planNextLoad(ctx([session([s(26, 17), s(26, 17), s(10, 12)])]));
    expect(plan.referenceWeightKg).toBe(26);
    expect(plan.referenceLabel).toBe('26 × 17 · 26 × 17 (Pull B, 1er déc.)');
    const third = planForSetIndex(plan, [s(30, 12), s(30, 12)], 2);
    expect(third.weightKg).not.toBe(10);
    expect(third.weightKg).toBe(plan.weightKg);
  });

  it('échauffements exclus', () => {
    const plan = planNextLoad(ctx([session([s(60, 5, 6, 'warmup'), s(40, 10), s(40, 10)])]));
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 40, reps: 11 });
  });
});

describe('planNextLoad : double progression (8-12)', () => {
  it('3 × 10 à 40 kg → 40 × 11', () => {
    const plan = planNextLoad(ctx([session([s(40, 10), s(40, 10), s(40, 10)])]));
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 40, reps: 11 });
  });

  it('3 × 12 → +1 pas : 42,5 × 8 à la barre, 42 × 8 aux haltères', () => {
    const sets = [s(40, 12), s(40, 12), s(40, 12)];
    expect(planNextLoad(ctx([session(sets)]))).toMatchObject({
      action: 'add_load',
      weightKg: 42.5,
      reps: 8,
    });
    expect(planNextLoad(ctx([session(sets)], { equipment: 'dumbbell' }))).toMatchObject({
      action: 'add_load',
      weightKg: 42,
      reps: 8,
    });
  });

  it('un seul 12 sur trois séries → add_reps (on consolide)', () => {
    const plan = planNextLoad(ctx([session([s(40, 12), s(40, 11), s(40, 10)])]));
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 40, reps: 12 });
  });

  it('3 × 12 mais RPE 10 : pas de charge en plus', () => {
    const plan = planNextLoad(ctx([session([s(40, 12, 10), s(40, 12, 10), s(40, 12, 10)])]));
    expect(plan.action).not.toBe('add_load');
    expect(plan.weightKg).toBe(40);
  });
});

describe('planNextLoad : échec et décharge', () => {
  it('échec isolé : 40 × 6 → hold 40 × 8', () => {
    const plan = planNextLoad(ctx([session([s(40, 10)], 1), session([s(40, 6)], 4)]));
    expect(plan).toMatchObject({ action: 'hold', weightKg: 40, reps: 8 });
  });

  it('deux séances en échec d’affilée → décharge 36 kg', () => {
    const plan = planNextLoad(
      ctx([session([s(40, 7), s(40, 6)], 1), session([s(40, 6), s(40, 5)], 4)], {
        equipment: 'dumbbell',
      }),
    );
    expect(plan).toMatchObject({ action: 'deload', weightKg: 36, reps: 8 });
    expect(plan.reason).toBe('Décharge : 2 séances difficiles d’affilée');
  });

  it('décharge à la barre : arrondie au pas de 2,5', () => {
    const plan = planNextLoad(ctx([session([s(40, 6)], 1), session([s(40, 6)], 4)]));
    expect(plan).toMatchObject({ action: 'deload', weightKg: 35 });
  });

  it('une seule séance de 3 séries à RPE 10 : PAS de décharge', () => {
    const plan = planNextLoad(ctx([session([s(40, 8, 10), s(40, 8, 10), s(40, 8, 10)])]));
    expect(plan.action).not.toBe('deload');
    expect(plan).toMatchObject({ action: 'hold', weightKg: 40, reps: 8 });
  });

  it('deux échecs espacés de plus de 14 jours, ou e1RM en hausse : pas de décharge', () => {
    const spaced = planNextLoad(ctx([session([s(40, 6)], 1), session([s(40, 6)], 20)]));
    expect(spaced.action).toBe('hold');
    const better = planNextLoad(ctx([session([s(40, 5)], 1), session([s(42.5, 6)], 4)]));
    expect(better.action).toBe('hold');
  });
});

describe('planNextLoad : garde-fou (propriété)', () => {
  it('hors décharge, jamais moins de 90 % de la référence (600 historiques aléatoires)', () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const equipments = ['barbell', 'dumbbell', 'machine', 'cable', 'other'];
    for (let i = 0; i < 600; i++) {
      const sessions: ProgressionSessionInput[] = [];
      const count = 1 + Math.floor(rand() * 4);
      for (let k = 0; k < count; k++) {
        const sets = Array.from({ length: 1 + Math.floor(rand() * 5) }, () =>
          s(
            Math.round(rand() * 200 * 2) / 2,
            1 + Math.floor(rand() * 25),
            rand() < 0.2 ? undefined : 6 + Math.round(rand() * 8) / 2,
          ),
        );
        sessions.push(session(sets, 1 + k * 3, { lightened: rand() < 0.1 }));
      }
      const min = 1 + Math.floor(rand() * 15);
      const plan = planNextLoad(
        ctx(sessions, {
          range: { min, max: min + Math.floor(rand() * 6) },
          targetRpe: 6 + Math.round(rand() * 8) / 2,
          equipment: equipments[Math.floor(rand() * equipments.length)],
          plannedWeightKg: rand() < 0.5 ? Math.round(rand() * 100) : undefined,
        }),
      );
      expect(Number.isFinite(plan.weightKg)).toBe(true);
      if (plan.action !== 'deload' && plan.referenceWeightKg !== null) {
        expect(plan.weightKg, JSON.stringify(sessions)).toBeGreaterThanOrEqual(
          plan.referenceWeightKg * 0.9 - 1e-9,
        );
      }
    }
  });
});

describe('planNextLoad : cas particuliers', () => {
  it('séance allégée ignorée comme référence', () => {
    const plan = planNextLoad(
      ctx([session([s(40, 10)], 1), session([s(35, 10)], 4, { lightened: true })]),
    );
    expect(plan).toMatchObject({ weightKg: 40, reps: 11 });
  });

  it('seulement des séances allégées : elles servent de référence (mieux que rien)', () => {
    const plan = planNextLoad(ctx([session([s(36, 10)], 4, { lightened: true })]));
    expect(plan).toMatchObject({ weightKg: 36, reps: 11, referenceWeightKg: 36 });
  });

  it('poids du corps : reps + 1, jamais de charge', () => {
    const plan = planNextLoad(ctx([session([s(0, 10), s(0, 9)])], { bodyweight: true }));
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 0, reps: 11 });
    // Relecture v9.29.0 : plus de plafond à range.max + 5 (30 pompes → 17 reps proposées,
    // moins que la dernière fois). Toujours une rep de plus que la dernière fois.
    const many = planNextLoad(ctx([session([s(0, 30)])]));
    expect(many).toMatchObject({ action: 'add_reps', weightKg: 0, reps: 31 });
    // v9.38.0 : bien au-delà de la fourchette, le coach propose un lest ou une variante.
    expect(many.reason).toBe(
      'Fourchette dépassée : ajoute un lest léger ou une variante plus dure.',
    );
    expect(many.details.join(' ')).toContain('lest de 2,5 à 5 kg');
  });

  it('poids du corps : lest suggéré dès le haut de la fourchette, rien en dessous', () => {
    const top = planNextLoad(ctx([session([s(0, 12), s(0, 12)])], { bodyweight: true }));
    expect(top).toMatchObject({ action: 'add_reps', weightKg: 0, reps: 13 });
    expect(top.reason).toBe('Poids du corps : une rep de plus que la dernière fois.');
    expect(top.details.join(' ')).toContain('lest léger (2,5 kg)');
    const mid = planNextLoad(ctx([session([s(0, 10)])], { bodyweight: true }));
    expect(mid.details).toEqual([]);
    // Juste sous le seuil (max + 3) : pas encore la consigne forte.
    const near = planNextLoad(ctx([session([s(0, 14)])], { bodyweight: true }));
    expect(near.reason).toBe('Poids du corps : une rep de plus que la dernière fois.');
    const far = planNextLoad(ctx([session([s(0, 15)])], { bodyweight: true }));
    expect(far.reason).toContain('lest léger');
  });

  it('rest-pause : les mini-séries n’empêchent pas la hausse de charge', () => {
    const sets = [
      s(40, 12, 8),
      s(40, 12, 9),
      s(40, 4, 10, 'rest-pause'),
      s(40, 3, 10, 'rest-pause'),
    ];
    const plan = planNextLoad(ctx([session(sets)], { equipment: 'dumbbell' }));
    expect(plan).toMatchObject({ action: 'add_load', weightKg: 42, reps: 8 });
    expect(plan.referenceLabel).not.toContain('× 4');
    // Sans le marquage, les mêmes mini-séries bloqueraient la progression.
    const unmarked = [s(40, 12, 8), s(40, 12, 9), s(40, 4, 10), s(40, 3, 10)];
    expect(planNextLoad(ctx([session(unmarked)], { equipment: 'dumbbell' })).action).not.toBe(
      'add_load',
    );
  });

  it('dégressive : jamais série de tête ni échec, même plus de reps que la série lourde', () => {
    const sets = [s(60, 10, 8), s(60, 9, 9), s(45, 14, 10, 'drop')];
    const plan = planNextLoad(ctx([session(sets)], { equipment: 'machine' }));
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 60, reps: 11 });
  });

  it('séance faite uniquement en dégressive : ignorée, la précédente sert de référence', () => {
    const plan = planNextLoad(
      ctx([session([s(50, 9, 8)], 1), session([s(30, 15, 10, 'drop')], 3)], {
        equipment: 'machine',
      }),
    );
    expect(plan).toMatchObject({ weightKg: 50, reps: 10, referenceWeightKg: 50 });
  });

  it('machine avec pas de 5 kg', () => {
    const plan = planNextLoad(
      ctx([session([s(50, 12), s(50, 12)])], { equipment: 'machine', incrementKg: 5 }),
    );
    expect(plan).toMatchObject({ action: 'add_load', weightKg: 55, reps: 8 });
  });

  it('RPE absente : 8 par défaut', () => {
    const plan = planNextLoad(ctx([session([s(26, 17), s(26, 17)])], { equipment: 'dumbbell' }));
    expect(plan).toMatchObject({ action: 'jump_load', weightKg: 30, reps: 12 });
  });

  it('première séance sans poids visé : 0 kg et conseil de réserve', () => {
    const plan = planNextLoad(ctx([]));
    expect(plan).toMatchObject({ action: 'first', weightKg: 0, reps: 8, referenceWeightKg: null });
    expect(plan.reason).toBe('Choisis une charge qui laisse 2-3 reps en réserve');
  });

  it('première séance avec poids visé : il est proposé', () => {
    const plan = planNextLoad(ctx([], { plannedWeightKg: 50 }));
    expect(plan).toMatchObject({ action: 'planned', weightKg: 50, reps: 8 });
  });

  it('poids visé plus lourd que l’historique : il sert de plancher', () => {
    const plan = planNextLoad(ctx([session([s(75, 8), s(75, 8)])], { plannedWeightKg: 80 }));
    expect(plan).toMatchObject({ action: 'planned', weightKg: 80, reps: 8 });
    const same = planNextLoad(ctx([session([s(75, 8)])], { plannedWeightKg: 75 }));
    expect(same).toMatchObject({ action: 'add_reps', weightKg: 75, reps: 9 });
  });

  it('séries chronométrées et à 0 rep ignorées', () => {
    const plan = planNextLoad(ctx([session([{ weightKg: 20, reps: 0 }])]));
    expect(plan.action).toBe('first');
  });
});

describe('planForSetIndex', () => {
  const plan = planNextLoad(ctx([session([s(40, 10), s(40, 10)])]));

  it('chaque série reprend le plan', () => {
    expect(planForSetIndex(plan, [], 0)).toEqual({ weightKg: 40, reps: 11 });
    expect(planForSetIndex(plan, [s(40, 11)], 1)).toEqual({ weightKg: 40, reps: 11 });
  });

  it('série précédente du jour ratée : même charge qu’elle, jamais de baisse automatique', () => {
    expect(planForSetIndex(plan, [s(45, 6)], 1)).toEqual({ weightKg: 45, reps: 11 });
  });

  it('série précédente du jour plus lourde et réussie : on garde sa charge (rien à retaper)', () => {
    expect(planForSetIndex(plan, [s(42.5, 11)], 1)).toEqual({ weightKg: 42.5, reps: 11 });
    // Plus légère et réussie : retour au plan.
    expect(planForSetIndex(plan, [s(37.5, 11)], 1)).toEqual({ weightKg: 40, reps: 11 });
  });

  it('plan déjà allégé (36 kg) et série du jour ratée à 36 kg : 36 kg, pas 32,5', () => {
    const light = { ...plan, weightKg: 36 };
    expect(planForSetIndex(light, [s(36, 5)], 1)).toEqual({ weightKg: 36, reps: 11 });
  });
});

describe('repRangeFor, defaultIncrementKg, isLowerBodyLift', () => {
  it('fourchette : reps du modèle + 4, sinon selon l’objectif', () => {
    expect(repRangeFor(12, 'force')).toEqual({ min: 12, max: 16 });
    expect(repRangeFor(undefined, 'force')).toEqual({ min: 3, max: 6 });
    expect(repRangeFor(undefined, 'hypertrophie')).toEqual({ min: 8, max: 12 });
    expect(repRangeFor(0, 'endurance')).toEqual({ min: 15, max: 20 });
  });

  it('pas par matériel', () => {
    expect(defaultIncrementKg('barbell', 60)).toBe(2.5);
    expect(defaultIncrementKg('barbell', 100, true)).toBe(5);
    expect(defaultIncrementKg('dumbbell', 20)).toBe(2);
    expect(defaultIncrementKg('dumbbell', 8)).toBe(1);
    expect(defaultIncrementKg('machine', 50)).toBe(2.5);
    expect(defaultIncrementKg('cable', 50)).toBe(2.5);
    expect(defaultIncrementKg('kettlebell', 16)).toBe(4);
    expect(defaultIncrementKg(undefined, 16)).toBe(2.5);
  });

  it('gros mouvements du bas du corps', () => {
    expect(isLowerBodyLift('Squat')).toBe(true);
    expect(isLowerBodyLift('Soulevé de terre')).toBe(true);
    expect(isLowerBodyLift('Presse à cuisses')).toBe(true);
    expect(isLowerBodyLift('Développé couché')).toBe(false);
  });

  it('barre au bas du corps sans pas propre : +5 kg', () => {
    const plan = planNextLoad(ctx([session([s(100, 12), s(100, 12)])], { lowerBody: true }));
    expect(plan).toMatchObject({ action: 'add_load', weightKg: 105 });
  });
});

describe('planNextLoad : relecture v9.29.0', () => {
  it('fourchette du modèle changée (8 → 10 reps), séances faciles : pas de décharge', () => {
    const plan = planNextLoad(
      ctx(
        [
          session([s(45, 8, 7), s(45, 8, 7), s(45, 7, 8)], 1),
          session([s(45, 8, 7.5), s(45, 8, 7), s(45, 7, 8.5)], 12),
        ],
        { range: { min: 10, max: 14 } },
      ),
    );
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 45, reps: 10 });
    expect(plan.reason).toBe('Même charge, vise 10 reps.');
  });

  it('sous la fourchette à RPE 7,5 : pas « Séance difficile »', () => {
    const plan = planNextLoad(ctx([session([s(105, 6, 7.5)])]));
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 105, reps: 8 });
    expect(plan.reason).not.toContain('difficile');
  });

  it('sous la fourchette à RPE 9, deux fois : décharge maintenue', () => {
    const plan = planNextLoad(ctx([session([s(40, 6, 9)], 1), session([s(40, 6, 9)], 4)]));
    expect(plan.action).toBe('deload');
  });

  it('cas de Paul à RPE 9 (modèle 3 × 12) : on monte la charge, 28 × 12', () => {
    const plan = planNextLoad(
      ctx([session([s(26, 17, 9), s(26, 17, 9), s(26, 17, 9)])], {
        range: repRangeFor(12, 'hypertrophie'),
        plannedWeightKg: 10,
        equipment: 'dumbbell',
      }),
    );
    expect(plan).toMatchObject({ action: 'add_load', weightKg: 28, reps: 12 });
  });

  it('haut de fourchette à RPE 9 avec objectif Endurance (RPE visée 7) : on monte', () => {
    const plan = planNextLoad(
      ctx([session([s(20, 20, 9), s(20, 20, 9)])], { range: { min: 15, max: 20 }, targetRpe: 7 }),
    );
    expect(plan).toMatchObject({ action: 'add_load', weightKg: 22.5, reps: 15 });
  });

  it('jamais moins de reps que la dernière fois à charge égale', () => {
    // 26 × 14 @ 9 en 12-16 : avant, 26 × 12.
    const mid = planNextLoad(ctx([session([s(26, 14, 9)])], { range: { min: 12, max: 16 } }));
    expect(mid).toMatchObject({ weightKg: 26, reps: 15 });
    // Haut atteint à RPE 10 : même charge, mêmes reps (pas 16 après 18).
    const top = planNextLoad(
      ctx([session([s(26, 18, 10), s(26, 18, 10)])], { range: { min: 12, max: 16 } }),
    );
    expect(top).toMatchObject({ action: 'hold', weightKg: 26, reps: 18 });
    // Une seule série au max, les autres en dessous : on vise le max, pas moins.
    const one = planNextLoad(ctx([session([s(40, 13), s(40, 10)])]));
    expect(one.reps).toBeGreaterThanOrEqual(13);
  });

  it('décharge impossible à −10 % avec un gros pas : même charge, jamais 0 kg', () => {
    const fails = (w: number) => [session([s(w, 5)], 1), session([s(w, 5)], 4)];
    const kb4 = planNextLoad(ctx(fails(4), { equipment: 'kettlebell' }));
    expect(kb4).toMatchObject({ action: 'hold', weightKg: 4, reps: 8 });
    const kb8 = planNextLoad(ctx(fails(8), { equipment: 'kettlebell' }));
    expect(kb8).toMatchObject({ action: 'hold', weightKg: 8 });
    const machine = planNextLoad(ctx(fails(10), { equipment: 'machine', incrementKg: 5 }));
    expect(machine).toMatchObject({ action: 'hold', weightKg: 10 });
    expect(machine.details.join(' ')).toContain('on garde la charge');
    // Pas fin : décharge normale.
    const bar = planNextLoad(ctx(fails(20)));
    expect(bar).toMatchObject({ action: 'deload', weightKg: 17.5 });
  });

  it('saut où le pas minimum dépasse +20 % : le détail le dit', () => {
    const plan = planNextLoad(ctx([session([s(8, 30)])], { equipment: 'kettlebell' }));
    expect(plan).toMatchObject({ action: 'jump_load', weightKg: 12 });
    expect(plan.details.join(' ')).toContain('au moins un pas de 4 kg');
    expect(plan.details.join(' ')).not.toContain('+20 % au plus');
  });

  it('fourchette exposée : minReps et maxReps', () => {
    const plan = planNextLoad(ctx([session([s(40, 10)])], { range: repRangeFor(12, 'force') }));
    expect(plan).toMatchObject({ minReps: 12, maxReps: 16 });
  });
});

describe('planNextLoad : historique du même type de séance (jamais léger contre lourd)', () => {
  // Squat en Legs A (5 reps, lourd) et en Legs B (12 reps, 70 kg visés).
  const legsB = (w: number, reps: number, day: number) =>
    session([s(w, reps, 8), s(w, reps, 8)], day, { name: 'Legs B', typeKey: 't:legs-b' });
  const legsA = (day: number) =>
    session([s(100, 5, 8), s(100, 5, 8)], day, { name: 'Legs A', typeKey: 't:legs-a' });
  const legsBctx = (history: ProgressionSessionInput[]) =>
    ctx(history, {
      range: repRangeFor(12, 'hypertrophie'),
      plannedWeightKg: 70,
      lowerBody: true,
      typeKey: 't:legs-b',
    });

  it('Legs B après un Legs A lourd : on part de la dernière séance Legs B, pas de 100 kg', () => {
    const plan = planNextLoad(legsBctx([legsB(70, 12, 1), legsA(3)]));
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 70, reps: 13 });
    expect(plan.referenceWeightKg).toBe(70);
    expect(plan.referenceLabel).toBe('70 × 12 · 70 × 12 (Legs B, 1er déc.)');
  });

  it('première fois dans ce type : repli sur l’historique toutes séances', () => {
    const plan = planNextLoad(legsBctx([legsA(3)]));
    expect(plan.referenceWeightKg).toBe(100);
    expect(plan.referenceLabel).toContain('(Legs A, 3 déc.)');
  });

  it('séance sans type (libre) : dernière séance toutes séances confondues', () => {
    const plan = planNextLoad({ ...legsBctx([legsB(70, 12, 1), legsA(3)]), typeKey: undefined });
    expect(plan.referenceWeightKg).toBe(100);
  });

  it('séance du type sans série en charge : repli sur l’historique global', () => {
    const empty = session([s(0, 10, 8, 'warmup')], 2, { name: 'Legs B', typeKey: 't:legs-b' });
    const plan = planNextLoad(legsBctx([empty, legsA(3)]));
    expect(plan.referenceWeightKg).toBe(100);
  });

  it('preferSessionType : le type s’il a des éléments, sinon tout', () => {
    const items = [
      { id: 1, k: 'a' },
      { id: 2, k: 'b' },
    ];
    const keyOf = (x: { k: string }) => x.k;
    expect(preferSessionType(items, 'b', keyOf).map((x) => x.id)).toEqual([2]);
    expect(preferSessionType(items, 'c', keyOf).map((x) => x.id)).toEqual([1, 2]);
    expect(preferSessionType(items, undefined, keyOf).map((x) => x.id)).toEqual([1, 2]);
  });
});

describe('planNextLoad : reprise après une pause', () => {
  const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T18:00:00Z`;
  const history = [session([s(100, 10, 8), s(100, 10, 8)], 1)];

  it('sans `now` : aucune règle liée au temps (comportement inchangé)', () => {
    const plan = planNextLoad(ctx(history));
    expect(plan.action).toBe('add_reps');
    expect(plan.weightKg).toBe(100);
  });

  it('moins de 10 jours : progression normale', () => {
    const plan = planNextLoad(ctx(history, { now: at(10) }));
    expect(plan.action).toBe('add_reps');
    expect(plan.weightKg).toBe(100);
  });

  it('10 à 27 jours sans l’exercice : −10 %, reps de la dernière fois', () => {
    const plan = planNextLoad(ctx(history, { now: at(13) }));
    expect(plan.action).toBe('comeback');
    expect(plan.weightKg).toBe(90);
    expect(plan.reps).toBe(10);
    expect(plan.reason).toContain('Reprise après 12 jours');
    expect(plan.details.join(' ')).toContain('−10 %');
  });

  it('28 jours et plus : −15 %', () => {
    const plan = planNextLoad(ctx(history, { now: Date.parse('2027-01-05T18:00:00Z') }));
    expect(plan.action).toBe('comeback');
    expect(plan.weightKg).toBe(85);
    expect(plan.details.join(' ')).toContain('−15 %');
  });

  it('remplace une hausse de charge prévue', () => {
    const top = [session([s(100, 12, 8), s(100, 12, 8)], 1)];
    expect(planNextLoad(ctx(top)).action).toBe('add_load');
    const plan = planNextLoad(ctx(top, { now: at(20) }));
    expect(plan.action).toBe('comeback');
    expect(plan.weightKg).toBe(90);
    expect(plan.reps).toBe(12);
  });

  it('charge trop petite pour −10 % (pas trop gros) : pas de reprise allégée', () => {
    const kb = [session([s(8, 10, 8)], 1)];
    const plan = planNextLoad(ctx(kb, { equipment: 'kettlebell', incrementKg: 4, now: at(20) }));
    expect(plan.action).not.toBe('comeback');
    expect(plan.weightKg).toBe(8);
  });

  it('poids du corps : pas concerné', () => {
    const bw = [session([s(0, 10)], 1)];
    const plan = planNextLoad(ctx(bw, { bodyweight: true, now: at(25) }));
    expect(plan.action).toBe('add_reps');
  });

  it('séance de reprise réussie : retour direct à la charge d’avant la pause', () => {
    const sessions = [
      session([s(100, 10, 8), s(100, 10, 8)], 1),
      session([s(90, 10, 7), s(90, 10, 7)], 15),
    ];
    const plan = planNextLoad(ctx(sessions, { now: at(18) }));
    expect(plan.weightKg).toBe(100);
    expect(plan.action).toBe('add_load');
    expect(plan.reason).toContain('Reprise validée');
  });

  it('séance de reprise ratée : on consolide la charge allégée', () => {
    const sessions = [session([s(100, 10, 8)], 1), session([s(90, 6, 10)], 15)];
    const plan = planNextLoad(ctx(sessions, { now: at(18) }));
    expect(plan.weightKg).toBe(90);
    expect(plan.action).toBe('hold');
  });

  it('rythme habituel de 10 jours (rotation 6 séances, 4 jours/semaine) : pas une pause', () => {
    const rotation = [1, 11, 21].map((d) => session([s(100, 10, 8), s(100, 10, 8)], d));
    expect(usualGapDays(rotation.map((x) => x.startedAt))).toBe(10);
    const plan = planNextLoad(ctx(rotation, { now: at(31) }));
    expect(plan.action).not.toBe('comeback');
    expect(plan.weightKg).toBe(100);
    // Une semaine de plus que d'habitude (17 jours) : là, c'est une reprise.
    const late = planNextLoad(ctx(rotation, { now: Date.parse('2027-01-07T18:00:00Z') }));
    expect(late.action).toBe('comeback');
    expect(late.weightKg).toBe(90);
  });

  it('exercice hebdomadaire : 10 jours = pas encore une pause, 14 jours = reprise', () => {
    const weekly = [1, 8, 15].map((d) => session([s(100, 10, 8)], d));
    expect(planNextLoad(ctx(weekly, { now: at(25) })).action).not.toBe('comeback');
    expect(planNextLoad(ctx(weekly, { now: at(29) })).action).toBe('comeback');
  });

  it('usualGapDays : médiane des 6 derniers écarts, null sous 2 écarts', () => {
    expect(usualGapDays([at(1), at(8)])).toBeNull();
    expect(usualGapDays([at(1), at(4), at(11), at(14)])).toBe(3);
    expect(usualGapDays([at(1), at(4), at(11), at(14), at(21)])).toBe(5);
  });

  it('allègement volontaire sans pause : pas de retour forcé', () => {
    const sessions = [session([s(100, 10, 8)], 1), session([s(90, 10, 8)], 5)];
    const plan = planNextLoad(ctx(sessions, { now: at(8) }));
    expect(plan.weightKg).toBe(90);
  });
});

describe('planNextLoad : réglé sur de vraies séances (v9.65.0)', () => {
  it('à l’échec par habitude (RPE 10 partout) : une rep de plus, jamais de décharge', () => {
    const paul = [
      session([s(24, 11, 10), s(24, 8, 10), s(22, 9, 10)], 5),
      session([s(24, 11, 10), s(24, 8, 10), s(22, 9, 10)], 12),
      session([s(24, 11, 10), s(24, 8, 10), s(22, 9, 10)], 17),
    ];
    const plan = planNextLoad(ctx(paul, { range: { min: 10, max: 14 } }));
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 24, reps: 12 });
    expect(plan.details.join(' ')).toContain('jusqu’à l’échec');
    // Série de tête au haut de la fourchette : on monte, même si les suivantes perdent des reps.
    const top = planNextLoad(
      ctx(
        [session([s(16, 14, 10), s(14, 14, 10)], 15), session([s(16, 14, 10), s(14, 13, 10)], 17)],
        {
          range: { min: 10, max: 14 },
          equipment: 'dumbbell',
        },
      ),
    );
    expect(top).toMatchObject({ action: 'add_load', weightKg: 18, reps: 10 });
  });

  it('à l’échec par habitude mais sous la fourchette deux fois : décharge maintenue', () => {
    const plan = planNextLoad(ctx([session([s(40, 6, 10)], 1), session([s(40, 6, 10)], 4)]));
    expect(plan.action).toBe('deload');
  });

  it('RPE 9,5 dans la fourchette deux fois, d’habitude à RPE 8 : on consolide, pas de décharge', () => {
    const plan = planNextLoad(
      ctx([
        session([s(40, 10, 8)], 1),
        session([s(40, 10, 8)], 4),
        session([s(40, 10, 8)], 7),
        session([s(40, 9, 9.5)], 10),
        session([s(40, 9, 9.5)], 13),
      ]),
    );
    expect(plan).toMatchObject({ action: 'hold', weightKg: 40, reps: 9 });
  });

  it('séries lestées de 3 reps en fin de dips : pas la référence d’une fourchette de 15', () => {
    const plan = planNextLoad(
      ctx([session([s(72.5, 15, 8.5), s(92.5, 10, 9), s(112.5, 3, 9.5), s(112.5, 3, 10)])], {
        range: { min: 15, max: 19 },
        equipment: 'bodyweight',
      }),
    );
    // Jamais « 112,5 kg × 15 » ; depuis v9.66.0, progression sur la charge lourde (6-10 reps).
    expect(plan.reps).toBeLessThan(15);
    expect(plan).toMatchObject({ weightKg: 112.5, reps: 6 });
    expect(plan.referenceWeightKg).toBe(72.5);
  });

  it('passage voulu à plus lourd (20 kg × 20 → 64 kg × 10) : la plage suit, pas de décharge', () => {
    const plan = planNextLoad(
      ctx(
        [
          session([s(20, 20, 8), s(20, 20, 8)], 1),
          session([s(32.5, 10, 9), s(32.5, 9, 9)], 7),
          session([s(64, 10, 9.5), s(64, 9, 9.5)], 14),
          session([s(64, 10, 9.5), s(64, 8, 9.5)], 17),
        ],
        { range: repRangeFor(15, 'hypertrophie') },
      ),
    );
    expect(plan.action).not.toBe('deload');
    expect(plan).toMatchObject({ weightKg: 64, reps: 10, minReps: 10, maxReps: 14 });
    expect(plan.details.join(' ')).toContain('plage réelle (10-14)');
  });

  it('sous la fourchette sans effort maximal : deux reps de plus, pas 10 → 15 d’un coup', () => {
    const plan = planNextLoad(
      ctx([session([s(64, 10, 8.5), s(64, 10, 8.5)])], { range: { min: 15, max: 19 } }),
    );
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 64, reps: 12 });
  });

  it('demi-reps notées (10,5) : reps proposées entières', () => {
    const plan = planNextLoad(
      ctx([session([s(27, 10.5, 9), s(27, 8, 9)])], { range: { min: 10, max: 14 } }),
    );
    expect(Number.isInteger(plan.reps)).toBe(true);
    expect(plan.reps).toBe(11);
  });

  it('poulie : charges calées sur les plaques déjà notées (27, 32, 36 kg)', () => {
    const stack = { range: { min: 10, max: 14 }, equipment: 'cable' };
    // Décharge : 32 → 27 (30 n'existe pas sur la pile).
    const deload = planNextLoad(
      ctx(
        [
          session([s(36, 7), s(27, 9)], 1),
          session([s(32, 8), s(32, 8)], 5),
          session([s(32, 8), s(32, 7)], 9),
        ],
        stack,
      ),
    );
    expect(deload).toMatchObject({ action: 'deload', weightKg: 27 });
    expect(deload.details.join(' ')).toContain('27 kg plutôt que 30 kg');
    // Fourchette remplie : 32 → 36 (34,5 n'existe pas), et la raison le dit.
    const up = planNextLoad(
      ctx([session([s(36, 7), s(27, 9)], 1), session([s(32, 14, 8), s(32, 14, 8)], 5)], stack),
    );
    expect(up).toMatchObject({ action: 'add_load', weightKg: 36 });
    expect(up.reason).toContain('on ajoute 4 kg');
    // Barre : pas de calage (charges libres au pas de 2,5).
    const bar = planNextLoad(
      ctx([session([s(36, 7), s(27, 9)], 1), session([s(32, 14, 8), s(32, 14, 8)], 5)], {
        range: { min: 10, max: 14 },
      }),
    );
    expect(bar.weightKg).toBe(34.5);
  });
});

describe('planNextLoad : montée à une charge bien plus lourde (v9.66.0)', () => {
  const dips = { range: { min: 15, max: 19 }, equipment: 'bodyweight' };

  it('dips 72,5 × 15 puis 112,5 × 3 : vise 112,5 kg × 6 (bas de l’hypertrophie), pas × 15', () => {
    const plan = planNextLoad(
      ctx([session([s(72.5, 15, 8.5), s(92.5, 10, 9), s(112.5, 3, 9.5), s(112.5, 3, 10)])], dips),
    );
    expect(plan).toMatchObject({
      action: 'add_reps',
      weightKg: 112.5,
      reps: 6,
      minReps: 6,
      maxReps: 10,
    });
    expect(plan.reason).toBe('Tu es monté à 112,5 kg : vise 6 reps.');
  });

  it('séances suivantes à la charge lourde seule : une rep de plus, puis un pas à 10 reps', () => {
    const before = session([s(72.5, 15, 8.5), s(72.5, 15, 9)], 1);
    const seven = planNextLoad(ctx([before, session([s(112.5, 6, 10), s(112.5, 5, 10)], 4)], dips));
    expect(seven).toMatchObject({ action: 'add_reps', weightKg: 112.5, reps: 7 });
    const up = planNextLoad(ctx([before, session([s(112.5, 10, 10), s(112.5, 8, 10)], 4)], dips));
    expect(up).toMatchObject({ action: 'add_load', weightKg: 115, reps: 6 });
  });

  it('une série de 1-2 reps (test de force) ou une fourchette basse : règle habituelle', () => {
    const single = planNextLoad(ctx([session([s(72.5, 15, 8.5), s(120, 1, 10)])], dips));
    expect(single).toMatchObject({ weightKg: 72.5, reps: 16 });
    // Fourchette 8-12 : 40 × 4 après 40 × 8, c'est un échec, pas une montée.
    const fail = planNextLoad(ctx([session([s(40, 8, 8)], 1), session([s(40, 4, 10)], 4)]));
    expect(fail.action).toBe('hold');
    expect(fail.reps).toBe(8);
  });
});

describe('planNextLoad : charge max disponible (v9.67.0)', () => {
  it('déjà à la charge max : même charge, une rep de plus que le meilleur', () => {
    const plan = planNextLoad(
      ctx([session([s(64, 14, 8), s(64, 14, 8)])], {
        range: { min: 10, max: 14 },
        equipment: 'dumbbell',
        maxKg: 64,
      }),
    );
    expect(plan).toMatchObject({ action: 'add_reps', weightKg: 64, reps: 15, maxReps: 15 });
    expect(plan.reason).toBe('Charge max (64 kg) : vise 15 reps.');
    expect(plan.details.join(' ')).toContain('descente lente');
  });

  it('pas encore à la charge max : on monte jusqu’à elle, pas plus', () => {
    const plan = planNextLoad(ctx([session([s(62.5, 12, 8), s(62.5, 12, 8)])], { maxKg: 64 }));
    expect(plan).toMatchObject({ action: 'add_load', weightKg: 64 });
    expect(plan.reason).toBe('On monte à 64 kg, ta charge max.');
  });

  it('séries lourdes aux dips à la charge max : reps en plus au lieu de 115 kg', () => {
    const plan = planNextLoad(
      ctx([session([s(72.5, 15, 8.5), s(112.5, 10, 10)])], {
        range: { min: 15, max: 19 },
        equipment: 'bodyweight',
        maxKg: 112.5,
      }),
    );
    expect(plan).toMatchObject({ weightKg: 112.5, reps: 11 });
  });

  it('sous la charge max ou sans charge max : rien ne change', () => {
    const history = [session([s(40, 12, 8), s(40, 12, 8)])];
    expect(planNextLoad(ctx(history, { maxKg: 64 }))).toEqual(planNextLoad(ctx(history)));
    expect(planNextLoad(ctx(history, { maxKg: 0 })).weightKg).toBe(42.5);
  });
});
