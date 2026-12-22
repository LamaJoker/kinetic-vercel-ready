/**
 * Accueil simplifié (v9.51.0) : un seul compteur de séances de la semaine, dont l'objectif
 * suit le programme suivi (4 prévues → « /4 », plus « 3 » d'un côté et « 4 » de l'autre) ;
 * Objectifs semaine et Série réunis à « Cette semaine » ; raccourcis dans une seule carte.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { InMemoryStorage, SpyNotifier } from '../helpers/stubs.js';

vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn() }));
vi.mock('alpinejs', () => ({ default: { store: vi.fn() } }));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));
vi.mock('../../apps/web/src/lib/training/storage.js', () => ({ loadSessions: vi.fn() }));

const Alpine = (await import('alpinejs')).default;
const { effectiveSessionTarget, STORAGE_KEYS } = await import('@kinetic/core');
const { getDeps } = await import('../../apps/web/src/deps.js');
const { loadSessions } = await import('../../apps/web/src/lib/training/storage.js');
const { goalsStore } = await import('../../apps/web/src/stores/goals.js');
const { dashboard } = await import('../../apps/web/src/pages/dashboard.page.js');

const read = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8');

function session(day: string) {
  return {
    id: day,
    startedAt: `${day}T10:00:00`,
    endedAt: `${day}T11:00:00`,
    entries: [],
  };
}

describe('effectiveSessionTarget', () => {
  it('programme suivi : ses séances prévues l’emportent sur le réglage', () => {
    expect(effectiveSessionTarget(3, 4)).toBe(4);
    expect(effectiveSessionTarget(5, 2)).toBe(2);
  });

  it('sans programme : le réglage, 3 par défaut si illisible', () => {
    expect(effectiveSessionTarget(4, 0)).toBe(4);
    expect(effectiveSessionTarget(0, 0)).toBe(3);
    expect(effectiveSessionTarget(Number.NaN, Number.NaN)).toBe(3);
  });
});

describe('store goals : objectif du programme', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    // Mercredi 16 décembre 2026 : lundi et mardi entraînés, mercredi aussi.
    vi.setSystemTime(new Date('2026-12-16T18:00:00'));
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue({ storage, notifier: new SpyNotifier() } as never);
    vi.mocked(loadSessions).mockResolvedValue([
      session('2026-12-14'),
      session('2026-12-15'),
      session('2026-12-16'),
    ] as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('3 séances faites : objectif atteint seul, pas avec un programme de 4', async () => {
    const store = goalsStore();
    await store.init();
    expect(store.sessionTarget).toBe(3);
    expect(store.sessionsOk).toBe(true);

    await store.usePlanTarget(4);
    expect(store.sessionTarget).toBe(4);
    expect(store.fromProgram).toBe(true);
    expect(store.sessionsOk).toBe(false);
    expect(store.sessionsPercent).toBe(75);
    // Le réglage de l'utilisateur n'est pas écrasé : il revient quand le programme s'arrête.
    expect(store.targetSessions).toBe(3);
  });

  it('gardé avec les objectifs : au redémarrage, sur n’importe quelle page', async () => {
    const store = goalsStore();
    await store.init();
    await store.usePlanTarget(4);
    expect(await storage.get(STORAGE_KEYS.GOALS_WEEKLY)).toMatchObject({ planTarget: 4 });

    const again = goalsStore();
    await again.init();
    expect(again.sessionTarget).toBe(4);

    await again.usePlanTarget(0);
    expect(again.sessionTarget).toBe(3);
    expect(again.fromProgram).toBe(false);
    expect(await storage.get(STORAGE_KEYS.GOALS_WEEKLY)).toMatchObject({ planTarget: 0 });
  });

  it('même valeur : rien n’est réécrit', async () => {
    const store = goalsStore();
    await store.init();
    await store.usePlanTarget(4);
    const set = vi.spyOn(storage, 'set');
    await store.usePlanTarget(4);
    expect(set).not.toHaveBeenCalled();
  });
});

describe('accueil : un seul compteur de séances', () => {
  afterEach(() => vi.mocked(Alpine.store).mockReset());

  function withGoals(goals: Record<string, unknown>) {
    vi.mocked(Alpine.store).mockImplementation(((name: string) =>
      name === 'goals' ? goals : undefined) as never);
  }

  it('objectif et libellé suivent le store (programme ou réglage)', () => {
    const page = dashboard();
    withGoals({ sessionTarget: 4, fromProgram: true });
    expect(page.weekTargetLabel).toBe('/4');
    expect(page.weekTargetHint).toBe('prévues par ton programme');
    withGoals({ sessionTarget: 3, fromProgram: false });
    expect(page.weekTargetLabel).toBe('/3');
    expect(page.weekTargetHint).toBe('ton objectif');
    withGoals({});
    expect(page.weekTarget).toBe(3);
  });

  it('le planning du programme transmet ses séances prévues au store', () => {
    const usePlanTarget = vi.fn(() => Promise.resolve());
    withGoals({ usePlanTarget });
    const page = dashboard();
    page.onPlanToday(
      new CustomEvent('k-plan-today', {
        detail: {
          name: null,
          program: '/program',
          done: false,
          doneCount: 1,
          total: 4,
          template: null,
        },
      }),
    );
    expect(usePlanTarget).toHaveBeenCalledWith(4);
  });
});

describe('gabarit de l’accueil', () => {
  const html = read('apps/web/src/pages/dashboard.html');

  it('plus de carte « Objectifs semaine » : réglage, tonnage et série dans « Cette semaine »', () => {
    expect(html).not.toContain('Objectifs semaine');
    expect(html).not.toContain('data-home-card="goals"');
    const week = html.slice(html.indexOf('data-home-week'), html.indexOf('data-home-shortcuts'));
    for (const marker of [
      'data-home-goals-edit',
      'f-dashboard-1',
      'f-dashboard-2',
      'data-home-tonnage',
      'data-home-streak',
      'data-home-week-target',
      'data-home-goal-program',
    ]) {
      expect(week).toContain(marker);
    }
    expect(html.match(/data-home-streak/g)).toHaveLength(1);
  });

  it('programme suivi : pas de deuxième rangée de jours sous « Cette semaine »', () => {
    expect(html).toMatch(/x-show="!weekPlanReady"[\s\S]{0,120}Jours entraînés cette semaine/);
  });

  it('raccourcis : 4 pastilles sur l’accueil, le reste de l’entraînement dans Séances', () => {
    const nav = html.slice(html.indexOf('data-home-shortcuts'), html.indexOf('</nav>'));
    const hrefs = [...nav.matchAll(/<a href="([^"]+)" class="k-tile k-tile-mini/g)].map(
      (m) => m[1],
    );
    expect(hrefs).toEqual(['/progression', '/records', '/mobilite', '/achievements']);
    const training = read('apps/web/src/pages/seances/training-links.html');
    for (const href of [
      '/programs',
      '/progression',
      '/records',
      '/outils',
      '/plates',
      '/minuteurs',
    ]) {
      expect(training).toContain(`<a href="${href}" class="k-tile k-tile-mini`);
    }
    // « Tout Kinetic » : bouton en haut de l'accueil.
    expect(html).toContain('href="/explorer"');
    expect(html).not.toContain('class="k-card k-tile');
    expect(read('apps/web/src/styles/finitions.css')).toContain('.k-tile-mini');
  });

  it('la journée d’abord (séance, forme, routine, eau), puis la semaine, puis le reste', () => {
    const order = [
      'Séance du jour',
      // Depuis la 9.99.6, l'avis du coach est dans la carte de la séance, avant la forme.
      'Coach du jour',
      'Forme du jour',
      'Routine récupération',
      'Eau',
      'Programme suivi',
      'Cette semaine',
      'Raccourcis',
      'Fil des amis',
    ];
    const positions = order.map((label) => html.indexOf(`<!-- ${label}`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
});
