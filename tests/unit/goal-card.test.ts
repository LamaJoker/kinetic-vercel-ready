/**
 * Profil › « Ton objectif » : lecture du profil, changement d'objectif enregistré sans
 * toucher aux autres champs ; Programme et Programmes marquent ce qui est conseillé.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const store = new Map<string, unknown>();
const set = vi.fn(async (k: string, v: unknown) => void store.set(k, v));
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: async () => ({ storage: { get: async (k: string) => store.get(k) ?? null, set } }),
}));
const notify = vi.fn();
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));
vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));

const { STORAGE_KEYS, TRAINING_GOAL_IDS } = await import('@kinetic/core');
const { goalCard } = await import('../../apps/web/src/components/goal-card.js');

const read = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8');

const PROFILE = {
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  sex: 'male',
  ageYears: 30,
  heightCm: 180,
  weightKg: 80,
  activity: 'moderate',
  goal: 'recomp',
};

beforeEach(() => {
  store.clear();
  set.mockClear();
  notify.mockClear();
});

describe('carte « Ton objectif »', () => {
  it('lit l’objectif et ses lignes', async () => {
    store.set(STORAGE_KEYS.USER_PROFILE, PROFILE);
    const c = goalCard();
    await c.init();
    expect(c.hasProfile).toBe(true);
    expect(c.guide?.label).toBe('Recomposition');
    expect(c.lines).toHaveLength(4);
    expect(c.options.find((o) => o.id === 'recomp')?.checked).toBe('true');
  });

  it('changer d’objectif : enregistré, autres champs intacts', async () => {
    store.set(STORAGE_KEYS.USER_PROFILE, PROFILE);
    const c = goalCard();
    await c.init();
    c.openSheet();
    await c.choose('gain_muscle');
    const saved = store.get(STORAGE_KEYS.USER_PROFILE) as typeof PROFILE;
    expect(saved.goal).toBe('gain_muscle');
    expect(saved.weightKg).toBe(80);
    expect(saved.createdAt).toBe(PROFILE.createdAt);
    expect(saved.updatedAt).not.toBe(PROFILE.updatedAt);
    expect(c.goal).toBe('gain_muscle');
    expect(c.sheetOpen).toBe(false);
    expect(notify).toHaveBeenCalledWith('success', expect.stringContaining('Prise de muscle'));
  });

  it('même objectif ou id inconnu : rien d’écrit', async () => {
    store.set(STORAGE_KEYS.USER_PROFILE, PROFILE);
    const c = goalCard();
    await c.init();
    await c.choose('recomp');
    await c.choose('maintain');
    expect(set).not.toHaveBeenCalled();
  });

  it('sans profil d’inscription : pas de guide (lien vers l’inscription)', async () => {
    const c = goalCard();
    await c.init();
    expect(c.hasProfile).toBe(false);
    expect(c.guide).toBeNull();
    await c.choose('gain_muscle');
    expect(set).not.toHaveBeenCalled();
    expect(read('apps/web/src/pages/profile.html')).toContain('href="/onboarding"');
  });

  it('enregistrée avec la page Profil, placée avant Explorer', () => {
    expect(read('apps/web/src/page-components.ts')).toContain('goalCard: withReady(g.goalCard)');
    const html = read('apps/web/src/pages/profile.html');
    expect(html.indexOf('x-data="goalCard"')).toBeGreaterThan(0);
    expect(html.indexOf('x-data="goalCard"')).toBeLessThan(html.indexOf('<!-- Explorer -->'));
  });
});

describe('Programme et Programmes : « Conseillé pour ton objectif »', () => {
  it('Programme : les 2 découpages les mieux adaptés', async () => {
    vi.doMock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn() }));
    const { program } = await import('../../apps/web/src/pages/program.page.js');
    const p = program();
    p.userGoal = 'gain_muscle';
    expect(p.splitBadge('ppl')).toBe('Conseillé pour ton objectif');
    expect(p.splitBadge('upper_lower')).toBe('Conseillé pour ton objectif');
    expect(p.splitBadge('full_body')).toBe('');
    p.userGoal = null;
    expect(p.splitBadge('ppl')).toBe('');
  });

  it('Programmes : un débutant et un intermédiaire, quel que soit l’objectif', async () => {
    const { programsPage } = await import('../../apps/web/src/pages/programs.page.js');
    const p = programsPage();
    expect(p.catalog.some((x) => p.fitsGoal(x))).toBe(false);
    for (const goal of TRAINING_GOAL_IDS) {
      p.userGoal = goal;
      const levels = p.catalog.filter((x) => p.fitsGoal(x)).map((x) => p.levelLabel(x.level));
      expect(levels.sort(), goal).toEqual(['Débutant', 'Intermédiaire']);
    }
  });
});
