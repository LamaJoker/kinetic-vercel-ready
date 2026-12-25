import { describe, it, expect } from 'vitest';
import { achievements } from '../../apps/web/src/pages/achievements.page.js';
import type { Achievement } from '@kinetic/core';

function make(unlocked: string[], progressPercent?: number) {
  const page = achievements();
  page.$store = {
    achievements: {
      catalog: [] as Achievement[],
      isUnlocked: (id: string) => unlocked.includes(id),
      ...(progressPercent === undefined ? {} : { progressPercent }),
    },
  };
  return page;
}

describe('achievements page — présentation', () => {
  it('ringStyle expose le pourcentage, borné entre 0 et 100', () => {
    expect(make([], 49).ringStyle).toBe('--p: 49');
    expect(make([], 140).ringStyle).toBe('--p: 100');
    expect(make([], -3).ringStyle).toBe('--p: 0');
    expect(make([]).ringStyle).toBe('--p: 0');
  });

  it('countLine : « 20 sur 39 débloqués » sous le titre', () => {
    const page = make([]);
    Object.assign(page.$store.achievements, { unlockedCount: 20, totalCount: 39 });
    expect(page.countLine).toBe('20 sur 39 débloqués');
  });

  it('medalClass : médaillon coloré si débloqué, silhouette sinon', () => {
    const page = make(['a']);
    expect(page.medalClass('a')).toBe('k-medal is-unlocked');
    expect(page.medalClass('b')).toBe('k-medal is-locked');
  });

  it('tierDotClass : points pleins jusqu’au niveau, estompés au-delà', () => {
    const page = make(['a']);
    expect(page.tierDotClass('a', 2, 3)).toBe('bg-kinetic-gold');
    expect(page.tierDotClass('b', 2, 3)).toBe('bg-gray-400');
    expect(page.tierDotClass('a', 4, 3)).toBe('bg-gray-400 opacity-25');
  });
});

describe('achievements page — prochain palier', () => {
  const catalog = [
    { id: 'sessions:1' },
    { id: 'sessions:10' },
    { id: 'sessions:25' },
    { id: 'streak:3' },
  ] as Achievement[];
  const metrics = {
    totalCompletedSessions: 4,
    bestStreak: 1,
    totalPRs: 0,
    totalTonnageKg: 0,
    bestE1rmByLift: {},
  };
  function withMetrics(unlocked: string[], m: typeof metrics | null = metrics) {
    const page = make(unlocked);
    page.$store.achievements.catalog = catalog;
    page.$store.achievements.metrics = m;
    return page;
  }

  it('barre seulement sur le premier palier verrouillé de chaque série', () => {
    const page = withMetrics(['sessions:1']);
    expect(page.showProgress('sessions:1')).toBe(false); // débloqué
    expect(page.showProgress('sessions:10')).toBe(true);
    expect(page.showProgress('sessions:25')).toBe(false); // pas encore le prochain
    expect(page.showProgress('streak:3')).toBe(true);
    expect(page.progressLabel('sessions:10')).toBe('4 / 10 séances');
    expect(page.progressStyle('sessions:10')).toBe('transform: scaleX(0.400)');
  });

  it('pas de barre tant que les mesures ne sont pas calculées', () => {
    const page = withMetrics([], null);
    expect(page.showProgress('sessions:1')).toBe(false);
    expect(page.progressLabel('sessions:1')).toBe('');
  });
});

describe('achievements page — les plus proches d’abord', () => {
  const badge = (id: string, tier: number) => ({ id, tier, category: 'milestone' }) as Achievement;
  const catalog = [
    badge('sessions:10', 1),
    badge('sessions:25', 2),
    badge('sessions:50', 3),
    badge('sessions:100', 4),
    badge('streak:3', 1),
    badge('streak:7', 2),
    badge('pr:1', 1),
    badge('pr:5', 2),
    badge('volume:10t', 2),
    badge('volume:50t', 3),
    badge('strength:bench:60', 1),
    badge('strength:bench:80', 2),
    badge('strength:squat:80', 1),
  ];
  function open() {
    const page = make(['sessions:10', 'sessions:25', 'streak:3', 'pr:1', 'strength:bench:60']);
    page.$store.achievements.catalog = catalog;
    page.$store.achievements.metrics = {
      totalCompletedSessions: 40, // 80 %
      bestStreak: 4, // 57 %
      totalPRs: 1, // 20 %
      totalTonnageKg: 9000, // 90 %
      bestE1rmByLift: { bench: 76, squat: 8 }, // 95 %, 10 %
    };
    return page;
  }

  it('4 badges à portée, puis les plus beaux gagnés ; aucun perdu ni en double', () => {
    const page = open();
    expect(page.shownCatalog.map((a) => a.id)).toEqual([
      'strength:bench:80',
      'volume:10t',
      'sessions:50',
      'streak:7',
      'sessions:25',
      'sessions:10',
      'streak:3',
      'pr:1',
    ]);
    expect(page.hiddenCount).toBe(5);
    page.showAll();
    expect(page.hiddenCount).toBe(0);
    expect(new Set(page.shownCatalog.map((a) => a.id)).size).toBe(catalog.length);
  });

  it('« Tout afficher » est gardé quand on revient sur la page', () => {
    open().showAll();
    expect(open().hiddenCount).toBe(0);
  });
});
