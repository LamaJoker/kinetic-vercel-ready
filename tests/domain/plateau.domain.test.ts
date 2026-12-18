import { describe, it, expect } from 'vitest';
import {
  detectPlateau,
  dismissPlateau,
  isPlateauDismissed,
  lighterKg,
  plateauSuggestions,
  type PlateauSession,
} from '@kinetic/core';

const DAY = 86_400_000;
const NOW = Date.parse('2026-11-20T12:00:00Z');

function ohp(daysAgo: number, kg: number, reps = 8, rpe = 8, warmupKg = 0): PlateauSession {
  return {
    startedAt: new Date(NOW - daysAgo * DAY).toISOString(),
    entries: [
      {
        exerciseId: 'ohp',
        sets: [
          ...(warmupKg ? [{ weightKg: warmupKg, reps: 8, rpe: 6, kind: 'warmup' as const }] : []),
          { weightKg: kg, reps, rpe },
          { weightKg: kg, reps: reps - 1, rpe },
        ],
      },
    ],
  };
}

describe('detectPlateau', () => {
  it('plateau : 4 séances sans progrès d’e1RM ni de meilleure série', () => {
    const sessions = [ohp(30, 45), ohp(24, 47.5), ohp(17, 47.5), ohp(10, 47.5, 7), ohp(3, 47.5)];
    const p = detectPlateau(sessions, 'ohp', { now: NOW, incrementKg: 1.25 })!;
    expect(p).not.toBeNull();
    expect(p.sessions).toBe(4);
    expect(p.since).toBe(sessions[1]!.startedAt);
    expect(p.topKg).toBe(47.5);
    expect(p.topReps).toBe(8);
    expect(p.suggestions.map((s) => s.id)).toEqual([
      'reps-range',
      'micro-load',
      'volume',
      'variant',
      'deload',
    ]);
    expect(p.suggestions[2]!.title).toBe('Passe à 3 séries');
  });

  it('haltères sans fatigue : rest-pause sur la dernière série', () => {
    const sessions = [ohp(30, 20), ohp(24, 22), ohp(17, 22), ohp(10, 22, 7), ohp(3, 22)];
    const p = detectPlateau(sessions, 'ohp', { now: NOW, equipment: 'dumbbell' })!;
    const sg = p.suggestions.find((x) => x.id === 'intensify')!;
    expect(sg.title).toBe('Dernière série en rest-pause');
    expect(sg.detail).toContain('15 à 20 s');
    expect(p.suggestions.map((x) => x.id).indexOf('intensify')).toBeLessThan(
      p.suggestions.map((x) => x.id).indexOf('variant'),
    );
  });

  it('machine : dégressive ; barre, gros mouvement du bas ou fatigue : aucune technique', () => {
    const sessions = [ohp(30, 45), ohp(24, 47.5), ohp(17, 47.5), ohp(10, 47.5, 7), ohp(3, 47.5)];
    const ids = (opts: object) =>
      detectPlateau(sessions, 'ohp', { now: NOW, ...opts })!.suggestions.map((x) => x.id);
    const machine = detectPlateau(sessions, 'ohp', { now: NOW, equipment: 'machine' })!;
    expect(machine.suggestions.find((x) => x.id === 'intensify')!.title).toBe(
      'Dernière série en dégressive',
    );
    expect(ids({ equipment: 'barbell' })).not.toContain('intensify');
    expect(ids({ equipment: 'machine', lowerBody: true })).not.toContain('intensify');
    const tired = [ohp(24, 50, 6, 9), ohp(17, 50, 6, 9.5), ohp(10, 50, 6, 9), ohp(3, 50, 6, 9)];
    const t = detectPlateau(tired, 'ohp', { now: NOW, equipment: 'machine' })!;
    expect(t.suggestions.map((x) => x.id)).not.toContain('intensify');
    expect(t.suggestions.map((x) => x.id)).not.toContain('volume');
  });

  it('mini-séries rest-pause : ni dans le record ni dans le RPE moyen, technique déjà faite', () => {
    const rp = (daysAgo: number): PlateauSession => {
      const base = ohp(daysAgo, 22);
      const e = base.entries[0]!;
      return {
        ...base,
        entries: [
          { ...e, sets: [...e.sets, { weightKg: 22, reps: 3, rpe: 10, kind: 'rest-pause' }] },
        ],
      };
    };
    const p = detectPlateau([rp(24), rp(17), rp(10), rp(3)], 'ohp', {
      now: NOW,
      equipment: 'dumbbell',
    })!;
    expect(p.avgRpe).toBe(8);
    expect(p.topReps).toBe(8);
    expect(p.suggestions.map((x) => x.id)).not.toContain('intensify');
    expect(p.suggestions.find((x) => x.id === 'volume')!.title).toBe('Passe à 3 séries');
  });

  it('pas de plateau tant que la charge ou les reps montent', () => {
    const sessions = [
      ohp(30, 45),
      ohp(24, 45, 9),
      ohp(17, 47.5, 6),
      ohp(10, 47.5, 7),
      ohp(3, 47.5, 8),
    ];
    expect(detectPlateau(sessions, 'ohp', { now: NOW })).toBeNull();
  });

  it('ignore les échauffements (une série d’échauffement lourde ne crée pas de progrès)', () => {
    const sessions = [ohp(24, 47.5), ohp(17, 47.5, 8, 8, 60), ohp(10, 47.5), ohp(3, 47.5)];
    expect(detectPlateau(sessions, 'ohp', { now: NOW })?.sessions).toBe(4);
  });

  it('ignore les séances anciennes et une reprise après une pause', () => {
    const old = [ohp(120, 47.5), ohp(110, 47.5), ohp(100, 47.5), ohp(90, 47.5)];
    expect(detectPlateau(old, 'ohp', { now: NOW })).toBeNull();
    // Dans la fenêtre, mais la dernière séance date de plus de 4 semaines
    const paused = [ohp(55, 47.5), ohp(48, 47.5), ohp(41, 47.5), ohp(34, 47.5)];
    expect(detectPlateau(paused, 'ohp', { now: NOW })).toBeNull();
  });

  it('séances rapprochées (même semaine) : pas encore un plateau', () => {
    const sessions = [ohp(8, 47.5), ohp(7, 47.5), ohp(6, 47.5), ohp(5, 47.5), ohp(4, 47.5)];
    expect(detectPlateau(sessions, 'ohp', { now: NOW })).toBeNull();
  });

  it('exercice fait 2 fois seulement : jamais d’alerte', () => {
    expect(detectPlateau([ohp(20, 47.5), ohp(3, 47.5)], 'ohp', { now: NOW })).toBeNull();
  });

  it('masqué : reste masqué jusqu’à la fin du délai, pour cet exercice seulement', () => {
    const d = dismissPlateau({}, 'ohp', NOW);
    expect(isPlateauDismissed(d, 'ohp', NOW + 20 * DAY)).toBe(true);
    expect(isPlateauDismissed(d, 'bp', NOW)).toBe(false);
    expect(isPlateauDismissed(d, 'ohp', NOW + 22 * DAY)).toBe(false);
  });

  it('trop peu de séances : pas d’alerte', () => {
    expect(detectPlateau([ohp(10, 47.5), ohp(3, 47.5)], 'ohp', { now: NOW })).toBeNull();
  });

  it('RPE élevé : la semaine plus légère passe en premier, chiffrée', () => {
    const sessions = [ohp(24, 50, 6, 9), ohp(17, 50, 6, 9.5), ohp(10, 50, 6, 9), ohp(3, 50, 6, 9)];
    const p = detectPlateau(sessions, 'ohp', { now: NOW, incrementKg: 2.5 })!;
    expect(p.avgRpe).toBeGreaterThanOrEqual(9);
    expect(p.suggestions[0]!.id).toBe('deload');
    expect(p.suggestions[0]!.detail).toContain('45 kg');
    // Reps basses → plage plus haute
    expect(p.suggestions[1]!.title).toBe('Passe à 8–10 reps');
  });
});

describe('plateauSuggestions', () => {
  it('reps hautes → plage plus lourde, micro-charge = moitié du pas', () => {
    const s = plateauSuggestions(
      { bestE1rm: 60, topKg: 47.5, sessions: 4, avgRpe: 7.5 },
      2.5,
      [10, 10, 9],
    );
    expect(s[0]!.title).toBe('Passe à 4–6 reps');
    expect(s[1]!.title).toBe('Micro-charges : +1,25 kg');
  });

  it('poids du corps : lest léger plutôt que micro-disques', () => {
    const s = plateauSuggestions({ bestE1rm: 0, topKg: 0, sessions: 4, avgRpe: null }, 2.5, [12]);
    expect(s.map((x) => x.id)).toEqual(['micro-load', 'variant', 'deload']);
    expect(s[0]!.title).toBe('Ajoute un lest léger');
  });

  it('volume : seulement de 1 à 5 séries', () => {
    const p = { bestE1rm: 60, topKg: 47.5, sessions: 4, avgRpe: 7.5 };
    const vol = (workSets: number) =>
      plateauSuggestions(p, 2.5, [8], { workSets }).find((x) => x.id === 'volume');
    expect(vol(1)!.title).toBe('Passe à 2 séries');
    expect(vol(1)!.detail).toContain('1 série de travail');
    expect(vol(5)!.title).toBe('Passe à 6 séries');
    expect(vol(6)).toBeUndefined();
    expect(vol(0)).toBeUndefined();
  });

  it('poids du corps : rest-pause proposé avec le matériel connu', () => {
    const s = plateauSuggestions({ bestE1rm: 0, topKg: 0, sessions: 4, avgRpe: 7 }, 2.5, [15], {
      equipment: 'bodyweight',
      workSets: 3,
    });
    expect(s.map((x) => x.id)).toEqual(['micro-load', 'volume', 'intensify', 'variant', 'deload']);
  });
});

describe('masquer l’alerte', () => {
  it('masquée quelques semaines puis de retour ; les masquages expirés sont retirés', () => {
    const d = dismissPlateau({ old: new Date(NOW - DAY).toISOString() }, 'ohp', NOW);
    expect(Object.keys(d)).toEqual(['ohp']);
    expect(isPlateauDismissed(d, 'ohp', NOW + 20 * DAY)).toBe(true);
    expect(isPlateauDismissed(d, 'ohp', NOW + 22 * DAY)).toBe(false);
    expect(isPlateauDismissed(d, 'sq', NOW)).toBe(false);
    expect(isPlateauDismissed(null, 'ohp', NOW)).toBe(false);
  });
});

describe('semaine plus légère : −10 % de la charge actuelle', () => {
  it('record ancien à 36 kg, travail actuel à 32 kg : propose 30 kg, jamais plus que 32', () => {
    const cable = (daysAgo: number, sets: Array<[number, number]>): PlateauSession => ({
      startedAt: new Date(NOW - daysAgo * DAY).toISOString(),
      entries: [
        {
          exerciseId: 'skull',
          sets: sets.map(([weightKg, reps]) => ({ weightKg, reps, rpe: 10 })),
        },
      ],
    });
    const sessions = [
      cable(30, [
        [36, 7],
        [32, 8],
      ]),
      cable(22, [
        [32, 8],
        [32, 8],
      ]),
      cable(15, [
        [32, 8],
        [32, 7],
      ]),
      cable(8, [
        [32, 8],
        [32, 8],
        [27, 7],
      ]),
      cable(1, [
        [32, 8],
        [32, 8],
        [27, 7],
      ]),
    ];
    const p = detectPlateau(sessions, 'skull', { now: NOW })!;
    expect(p.topKg).toBe(36);
    expect(p.lastKg).toBe(32);
    const deload = p.suggestions.find((s) => s.id === 'deload')!;
    // Pourcentage réel affiché (30 / 32 kg = −6 %, plus « −10 % » arrondi faux).
    expect(deload.detail).toContain('vers 30 kg au lieu de 32 kg (−6 %)');
    expect(deload.detail).not.toContain('32,5');
    // Sur une poulie : 30 kg n'existe pas sur la pile, la plaque notée en dessous (27 kg).
    const onCable = detectPlateau(sessions, 'skull', { now: NOW, equipment: 'cable' })!;
    const cableDeload = onCable.suggestions.find((s) => s.id === 'deload')!;
    expect(cableDeload.detail).toContain('vers 27 kg au lieu de 32 kg (−16 %)');
    const micro = onCable.suggestions.find((s) => s.id === 'micro-load')!;
    expect(micro.title).toBe('Une rep de plus avant la plaque suivante');
    expect(micro.detail).not.toContain('1,25');
  });

  it('toujours strictement plus léger que la charge actuelle', () => {
    expect(lighterKg(32, 2.5)).toBe(30);
    expect(lighterKg(100, 2.5)).toBe(90);
    expect(lighterKg(10, 2.5)).toBe(7.5); // 9 → 10 refusé
    expect(lighterKg(12, 5)).toBe(10); // 10,8 → 10
    expect(lighterKg(5, 5)).toBe(0); // impossible : on parlera de séries en moins
    for (let kg = 2.5; kg <= 200; kg += 1.25) {
      for (const step of [1, 1.25, 2.5, 5]) expect(lighterKg(kg, step)).toBeLessThan(kg);
    }
  });

  it('sans charge plus légère possible : un tiers de séries en moins', () => {
    const s = plateauSuggestions(
      { bestE1rm: 6, topKg: 5, lastKg: 5, sessions: 4, avgRpe: 9 },
      5,
      [8],
    );
    expect(s[0]!.detail).toContain('un tiers de séries en moins');
  });
});
