/**
 * Amis : résumés publiés (docs/architecture/friends.md § 3). Ce qui quitte l'appareil
 * doit avoir EXACTEMENT les clés acceptées par le serveur, des nombres bornés, des
 * textes nettoyés — et jamais de note, ressenti, poids corporel ni nutrition.
 */
import { describe, expect, it } from 'vitest';
import {
  buildSharedSession,
  buildSharedStats,
  charLength,
  cleanSharedText,
  formatInviteCode,
  formatSessionMinutes,
  formatSharedRecord,
  formatSharedSet,
  formatTonnage,
  friendDayLabel,
  handleError,
  inviteAppLink,
  inviteCodeFromSearch,
  inviteWebLink,
  isForbiddenChar,
  isShareableSessionId,
  latestShareable,
  normalizeHandle,
  normalizeInviteCode,
  recentRecords,
  safeAvatarColor,
  sharedStatsFingerprint,
  utf8Length,
  SHARED_SESSION_MAX_BYTES,
  type ShareableSession,
} from '@kinetic/core';

const EXERCISES = [
  { id: 'squat', name: 'Squat' },
  { id: 'bench', name: 'Développé couché' },
  { id: 'plank', name: 'Gainage' },
  { id: 'farmer', name: 'Farmer walk' },
];
const TEMPLATES = [{ id: 'tpl-a', name: 'Haut du corps' }];

function set(weightKg: number, reps: number, extra: Record<string, unknown> = {}) {
  return { weightKg, reps, rpe: 8, performedAt: '2026-11-10T10:00:00Z', ...extra };
}

function session(over: Partial<ShareableSession> & Record<string, unknown> = {}): ShareableSession {
  return {
    id: 's1',
    name: 'Push',
    templateId: 'tpl-a',
    startedAt: '2026-11-10T10:00:00.000Z',
    endedAt: '2026-11-10T11:05:00.000Z',
    entries: [
      {
        exerciseId: 'bench',
        sets: [
          set(40, 10, { kind: 'warmup' }),
          set(80, 5, { note: 'épaule qui tire' }),
          set(85, 3),
        ],
      },
      { exerciseId: 'squat', sets: [set(100, 5), set(100, 5)] },
    ],
    ...over,
  };
}

const NOW = new Date('2026-11-20T12:00:00Z');

describe('buildSharedSession', () => {
  it('ne garde que les clés autorisées (aucune note, RPE, calories, poids corporel)', () => {
    const s = session({ caloriesKcal: 400, avgRpe: 8, bodyWeightKg: 80 } as never);
    const out = buildSharedSession(s, EXERCISES, TEMPLATES, NOW)!;
    expect(Object.keys(out).sort()).toEqual(
      [
        'durationMin',
        'name',
        'setCount',
        'startedAt',
        'templateName',
        'tonnageKg',
        'topExercises',
      ].sort(),
    );
    const json = JSON.stringify(out);
    expect(json).not.toMatch(/note|rpe|calor|body|épaule/i);
    for (const e of out.topExercises) {
      expect(Object.keys(e).every((k) => ['name', 'sets', 'best'].includes(k))).toBe(true);
    }
    expect(out).toEqual({
      name: 'Push',
      templateName: 'Haut du corps',
      startedAt: '2026-11-10T10:00:00.000Z',
      durationMin: 65,
      setCount: 4,
      tonnageKg: 1655,
      topExercises: [
        { name: 'Squat', sets: 2, best: { reps: 5, weightKg: 100 } },
        { name: 'Développé couché', sets: 2, best: { reps: 3, weightKg: 85 } },
      ],
    });
  });

  it('séries chronométrées, distance, poids du corps ; exercices regroupés et limités à 5', () => {
    const entries = [
      {
        exerciseId: 'plank',
        sets: [set(0, 0, { durationSec: 60 }), set(0, 0, { durationSec: 90 })],
      },
      {
        exerciseId: 'farmer',
        sets: [
          set(30, 0, { distanceM: 40, durationSec: 30 }),
          set(30, 0, { distanceM: 40, durationSec: 35 }),
        ],
      },
      { exerciseId: 'pullup', sets: [set(0, 8), set(0, 10)] },
      { exerciseId: 'pullup', sets: [set(0, 6)] },
      { exerciseId: 'a', sets: [set(10, 10)] },
      { exerciseId: 'b', sets: [set(20, 10)] },
      { exerciseId: 'c', sets: [set(30, 10)] },
      { exerciseId: 'empty', sets: [set(20, 10, { kind: 'warmup' })] },
    ];
    const out = buildSharedSession(
      session({ entries, templateId: undefined }),
      EXERCISES,
      TEMPLATES,
      NOW,
    )!;
    expect(out.templateName).toBeUndefined();
    expect(out.topExercises).toHaveLength(5);
    expect(out.topExercises.map((e) => e.name)).toEqual([
      'Exercice',
      'Exercice',
      'Exercice',
      'Exercice',
      'Farmer walk',
    ]);
    const all = buildSharedSession(
      session({ entries: entries.slice(0, 4) }),
      EXERCISES,
      TEMPLATES,
      NOW,
    )!;
    expect(all.topExercises).toEqual([
      { name: 'Exercice', sets: 3, best: { reps: 10 } },
      { name: 'Farmer walk', sets: 2, best: { durationSec: 35, distanceM: 40, weightKg: 30 } },
      { name: 'Gainage', sets: 2, best: { durationSec: 90 } },
    ]);
  });

  it('durée : endedAt, sinon durationMin, bornée à 24 h', () => {
    expect(
      buildSharedSession(session({ endedAt: undefined, durationMin: 42 }), [], [], NOW)!
        .durationMin,
    ).toBe(42);
    expect(
      buildSharedSession(session({ endedAt: '2026-11-13T10:00:00Z' }), [], [], NOW)!.durationMin,
    ).toBe(1440);
    expect(buildSharedSession(session({ endedAt: undefined }), [], [], NOW)!.durationMin).toBe(0);
  });

  it('nom nettoyé (contrôle, bidi, longueur) ; nom vide → modèle puis « Séance »', () => {
    const out = buildSharedSession(
      session({ name: '  Jambes‮\u0007  lourdes ' + 'x'.repeat(100) }),
      [],
      TEMPLATES,
      NOW,
    )!;
    expect(out.name.startsWith('Jambes lourdes')).toBe(true);
    expect(charLength(out.name)).toBe(80);
    expect(buildSharedSession(session({ name: '​' }), [], TEMPLATES, NOW)!.name).toBe(
      'Haut du corps',
    );
    expect(
      buildSharedSession(session({ name: '', templateId: 'x' }), [], TEMPLATES, NOW)!.name,
    ).toBe('Séance');
  });

  it('refuse un identifiant ou une date invalides, une date future', () => {
    expect(buildSharedSession(session({ id: 'a b' }), [], [], NOW)).toBeNull();
    expect(buildSharedSession(session({ startedAt: 'hier' }), [], [], NOW)).toBeNull();
    expect(
      buildSharedSession(session({ startedAt: '1999-01-01T00:00:00Z' }), [], [], NOW),
    ).toBeNull();
    expect(
      buildSharedSession(session({ startedAt: '2026-11-22T12:00:00Z' }), [], [], NOW),
    ).toBeNull();
    expect(buildSharedSession(session(), [], [])).not.toBeNull();
  });

  it('reste sous 4 Ko même avec des noms longs en emoji', () => {
    const long = '💪'.repeat(200);
    const entries = Array.from({ length: 8 }, (_, i) => ({
      exerciseId: `e${i}`,
      sets: [set(10 + i, 5)],
    }));
    const names = entries.map((e) => ({ id: e.exerciseId, name: long }));
    const out = buildSharedSession(
      session({ name: long, entries }),
      names,
      [{ id: 'tpl-a', name: long }],
      NOW,
    )!;
    expect(utf8Length(JSON.stringify(out))).toBeLessThanOrEqual(SHARED_SESSION_MAX_BYTES);
    expect(out.topExercises.length).toBe(5);
  });

  it('nombres bornés aux limites du serveur', () => {
    const out = buildSharedSession(
      session({ entries: [{ exerciseId: 'squat', sets: [set(5000, 5000), set(Number.NaN, 2)] }] }),
      EXERCISES,
      [],
      NOW,
    )!;
    expect(out.topExercises[0]!.best).toEqual({ reps: 1000, weightKg: 2000 });
    expect(out.tonnageKg).toBe(1_000_000);
  });
});

describe('recentRecords / buildSharedStats', () => {
  const history: ShareableSession[] = [
    session({
      id: 'a',
      startedAt: '2026-10-01T10:00:00Z',
      entries: [
        { exerciseId: 'squat', sets: [set(100, 5)] },
        { exerciseId: 'plank', sets: [set(0, 0, { durationSec: 60 })] },
        { exerciseId: 'farmer', sets: [set(30, 0, { distanceM: 40 })] },
      ],
    }),
    session({
      id: 'b',
      startedAt: '2026-11-03T10:00:00Z',
      entries: [
        { exerciseId: 'squat', sets: [set(105, 5), set(110, 1, { kind: 'warmup' })] },
        { exerciseId: 'plank', sets: [set(0, 0, { durationSec: 75 })] },
        { exerciseId: 'farmer', sets: [set(30, 0, { distanceM: 50 })] },
      ],
    }),
    session({
      id: 'c',
      startedAt: '2026-11-15T10:00:00Z',
      entries: [
        { exerciseId: 'squat', sets: [set(110, 5)] },
        { exerciseId: 'bench', sets: [set(80, 5)] },
      ],
    }),
    session({ id: 'bad', startedAt: 'pas une date' }),
  ];

  it('un record par exercice, du plus récent, premier essai exclu', () => {
    expect(recentRecords(history, EXERCISES)).toEqual([
      { exercise: 'Squat', date: '2026-11-15', weightKg: 110, reps: 5, e1rmKg: 128.3 },
      { exercise: 'Farmer walk', date: '2026-11-03', distanceM: 50 },
      { exercise: 'Gainage', date: '2026-11-03', durationSec: 75 },
    ]);
    expect(recentRecords(history, EXERCISES, 1)).toHaveLength(1);
    expect(recentRecords(history)[0]!.exercise).toBe('Exercice');
  });

  it('stats du mois local, série vivante seulement, rien d’autre', () => {
    const stats = buildSharedStats({
      sessions: history,
      now: NOW,
      streak: { count: 4, best: 9, lastActiveDate: '2026-11-19' },
      exercises: EXERCISES,
    });
    expect(Object.keys(stats).sort()).toEqual(
      [
        'month',
        'recentRecords',
        'sessionsThisMonth',
        'streak',
        'tonnageThisMonth',
        'updatedAt',
      ].sort(),
    );
    expect(stats.streak).toBe(4);
    expect(stats.month).toBe('2026-11');
    expect(stats.sessionsThisMonth).toBe(2);
    expect(stats.tonnageThisMonth).toBe(105 * 5 + 110 * 5 + 80 * 5);
    expect(stats.updatedAt).toBe(NOW.toISOString());
    const dead = buildSharedStats({
      sessions: [],
      now: NOW,
      streak: { count: 4, best: 9, lastActiveDate: '2026-11-10' },
    });
    expect(dead.streak).toBe(0);
    expect(buildSharedStats({ sessions: [], now: NOW }).streak).toBe(0);
    // Séance future ignorée.
    expect(
      buildSharedStats({ sessions: [session({ startedAt: '2026-11-25T10:00:00Z' })], now: NOW })
        .sessionsThisMonth,
    ).toBe(0);
  });

  it("l'empreinte ignore la date de mise à jour", () => {
    const a = buildSharedStats({ sessions: history, now: NOW });
    const b = buildSharedStats({ sessions: history, now: new Date('2026-11-20T18:00:00Z') });
    expect(sharedStatsFingerprint(a)).toBe(sharedStatsFingerprint(b));
    expect(sharedStatsFingerprint(a)).not.toBe(
      sharedStatsFingerprint(buildSharedStats({ sessions: history.slice(0, 2), now: NOW })),
    );
  });

  it('latestShareable : les plus récentes, publiables', () => {
    expect(latestShareable(history, 2).map((s) => s.id)).toEqual(['c', 'b']);
    expect(latestShareable([session({ id: 'a b' })])).toEqual([]);
  });
});

describe('codes, pseudo, textes', () => {
  it('normalise et reconnaît les codes', () => {
    expect(normalizeInviteCode(' abcd-2345 ')).toBe('ABCD2345');
    expect(normalizeInviteCode('ABCD234')).toBeNull();
    expect(normalizeInviteCode('ABCD2340')).toBeNull(); // 0 exclu
    expect(normalizeInviteCode(42)).toBeNull();
    expect(normalizeInviteCode('A'.repeat(65))).toBeNull();
    expect(formatInviteCode('ABCD2345')).toBe('ABCD-2345');
    expect(formatInviteCode('ABC')).toBe('ABC');
  });

  it('lit le code dans un lien', () => {
    expect(inviteCodeFromSearch('?invite=abcd-2345')).toBe('ABCD2345');
    expect(inviteCodeFromSearch('x=1&code=ABCD%202345')).toBe('ABCD2345');
    expect(inviteCodeFromSearch('?invite=%E0%A4%A')).toBeNull();
    expect(inviteCodeFromSearch('?invite=nope&other')).toBeNull();
    expect(inviteCodeFromSearch('')).toBeNull();
    expect(inviteWebLink('https://k.app//', 'ABCD2345')).toBe('https://k.app/amis?invite=ABCD2345');
    expect(inviteAppLink('ABCD2345')).toBe('com.lamajoker.kinetic://amis?invite=ABCD2345');
  });

  it('pseudo : mêmes règles que le serveur', () => {
    expect(normalizeHandle('  Léa   M ')).toBe('Léa M');
    expect(handleError('Léa')).toBeNull();
    expect(handleError('L')).toMatch(/Au moins/);
    expect(handleError('x'.repeat(25))).toMatch(/maximum/);
    expect(handleError('a<b')).toMatch(/non autorisés/);
    expect(handleError('ab​c')).toMatch(/invisible/);
  });

  it('textes et caractères interdits', () => {
    expect(isForbiddenChar(0x7)).toBe(true);
    expect(isForbiddenChar(0x85)).toBe(true);
    expect(isForbiddenChar(0x2066)).toBe(true);
    expect(isForbiddenChar(0xfeff)).toBe(true);
    expect(isForbiddenChar(0x41)).toBe(false);
    expect(cleanSharedText(null, 10)).toBe('');
    expect(cleanSharedText('abc', 10)).toBe('abc');
    expect(utf8Length('aé€💪')).toBe(10);
    expect(isShareableSessionId('ab:c-1.2_3')).toBe(true);
    expect(isShareableSessionId('x'.repeat(65))).toBe(false);
    expect(safeAvatarColor('#ABCDEF')).toBe('#abcdef');
    expect(safeAvatarColor('red;background:url(x)')).toBe('#6366f1');
  });
});

describe('affichage', () => {
  it('jours relatifs', () => {
    const now = new Date(2026, 10, 20, 12);
    expect(friendDayLabel(new Date(2026, 10, 20, 8).toISOString(), now)).toBe("aujourd'hui");
    expect(friendDayLabel(new Date(2026, 10, 19, 8).toISOString(), now)).toBe('hier');
    expect(friendDayLabel(new Date(2026, 10, 16, 8).toISOString(), now)).toBe('il y a 4 j');
    expect(friendDayLabel(new Date(2026, 10, 2, 8).toISOString(), now)).toBe('2 nov.');
    expect(friendDayLabel(new Date(2025, 0, 2, 8).toISOString(), now)).toBe('2 janv. 2025');
    expect(friendDayLabel('?', now)).toBe('');
  });

  it('tonnage, séries, durées', () => {
    expect(formatTonnage(850)).toBe('850 kg');
    expect(formatTonnage(12_340)).toBe('12,3 t');
    expect(formatSharedSet(null)).toBe('');
    expect(formatSharedSet({ weightKg: 102.5, reps: 5 })).toBe('102,5 kg × 5');
    expect(formatSharedSet({ reps: 12 })).toBe('12 rép.');
    expect(formatSharedSet({ durationSec: 95 })).toBe('1:35');
    expect(formatSharedSet({ distanceM: 400 })).toBe('400 m');
    expect(formatSharedSet({ distanceM: 2500, durationSec: 600 })).toBe('2,5 km en 10:00');
    expect(formatSharedSet({})).toBe('');
    expect(
      formatSharedRecord({ exercise: 'Squat', date: '2026-11-01', weightKg: 100, reps: 3 }),
    ).toBe('100 kg × 3');
    expect(formatSessionMinutes(45)).toBe('45 min');
    expect(formatSessionMinutes(65)).toBe('1 h 05');
  });
});
