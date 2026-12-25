/**
 * Carte du jour de l'accueil : avec une séance en cours, elle en affiche le nom
 * (et non la séance proposée).
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';

vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn() }));
vi.mock('alpinejs', () => ({ default: { store: vi.fn() } }));

const { dashboard } = await import('../../apps/web/src/pages/dashboard.page.js');

function pageWithNext() {
  const page = dashboard();
  page.training = {
    totalSessions: 12,
    daysSinceLast: 1,
    next: {
      templateId: 'pull-a',
      name: 'Pull A',
      exerciseCount: 5,
      setCount: 16,
      reason: 'rotation',
    },
  } as unknown as typeof page.training;
  return page;
}

describe('accueil — carte du jour', () => {
  it('sans séance en cours : la séance proposée', () => {
    const page = pageWithNext();
    expect(page.todayTitle).toBe('Pull A');
    expect(page.todayKicker).toBe('Séance du jour');
    expect(page.nextDetail).toBe('5 exercices, 16 séries');
    Object.assign(page.training!.next!, { exerciseCount: 1, setCount: 1 });
    expect(page.nextDetail).toBe('1 exercice, 1 série');
  });

  it('programme suivi : le jour de la prochaine séance, sinon « Séance du jour »', () => {
    const page = pageWithNext();
    page.training!.next!.when = '';
    expect(page.todayKicker).toBe('Séance du jour');
    page.training!.next!.when = 'demain';
    expect(page.todayKicker).toBe('Prochaine séance : demain');
    // Déjà entraîné aujourd’hui : le même message qu’avant.
    page.training!.daysSinceLast = 0;
    expect(page.todayKicker).toBe('Déjà entraîné aujourd’hui — prochaine séance');
  });

  it('échauffement : le modèle, ou le nom d’une séance pas encore créée', () => {
    const page = pageWithNext();
    expect(page.warmupHref).toBe('/mobilite?seance=pull-a');
    page.training!.next!.templateId = 'Haut du corps B';
    expect(page.warmupHref).toBe('/mobilite?seance=Haut%20du%20corps%20B');
  });

  it('séance en cours : son nom, « Séance en cours », « Reprendre la séance »', () => {
    const page = pageWithNext();
    page.hasActiveSession = true;
    page.activeSessionName = 'Push A';
    expect(page.todayTitle).toBe('Push A');
    expect(page.todayKicker).toBe('Séance en cours');
    expect(page.startLabel()).toBe('Reprendre la séance');
    expect(page.nextDetail).toBe('');
  });

  it('séance en cours sans nom : retombe sur la séance proposée', () => {
    const page = pageWithNext();
    page.hasActiveSession = true;
    expect(page.todayTitle).toBe('Pull A');
  });

  it('première séance, ou déjà entraîné aujourd’hui', () => {
    const page = pageWithNext();
    (page.training as { totalSessions: number }).totalSessions = 0;
    expect(page.todayKicker).toBe('Ta première séance');
    (page.training as { totalSessions: number; daysSinceLast: number }).totalSessions = 3;
    (page.training as { daysSinceLast: number }).daysSinceLast = 0;
    expect(page.todayKicker).toBe('Déjà entraîné aujourd’hui — prochaine séance');
  });
});

describe('accueil — nouvelle version proposée', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('« Plus tard » : la carte part une fois le report noté (app fermée aussitôt)', async () => {
    const latest = { version: '99.0.0', apk: 'a.apk', ipa: 'a.ipa' };
    const kept = new Map([[STORAGE_KEYS.APP_UPDATE, JSON.stringify({ at: 1, latest })]]);
    vi.stubGlobal('localStorage', {
      getItem: (k: typeof STORAGE_KEYS.APP_UPDATE) => kept.get(k) ?? null,
      setItem: (k: typeof STORAGE_KEYS.APP_UPDATE, v: string) => kept.set(k, v),
    });
    const page = dashboard();
    const noted: boolean[] = [];
    Object.defineProperty(page, 'update', {
      set() {
        noted.push(kept.get(STORAGE_KEYS.APP_UPDATE)!.includes('snoozed'));
      },
    });
    await page.snoozeUpdate();
    expect(noted).toEqual([true]);
  });
});
