/**
 * Séances › Historique de 500 séances : rendu borné (rendu progressif) et
 * calculs faits une fois, pas à chaque liaison du gabarit ni à chaque seconde.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@kinetic/core', async (importOriginal) => {
  const m = await importOriginal<typeof import('@kinetic/core')>();
  return {
    ...m,
    groupByMonth: vi.fn(m.groupByMonth),
    groupByTemplate: vi.fn(m.groupByTemplate),
    templateFacets: vi.fn(m.templateFacets),
    filterByTemplate: vi.fn(m.filterByTemplate),
    sessionType: vi.fn(m.sessionType),
  };
});
vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/lazy-component.js', () => ({
  loadTrainingCalendar: vi.fn(async () => {}),
  loadMuscleMap: vi.fn(async () => {}),
}));
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({ storage: { set: vi.fn(), get: vi.fn(), remove: vi.fn() } })),
}));

import { effect, reactive, toRaw } from '@vue/reactivity';
import * as core from '@kinetic/core';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import type { WorkoutSession, WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

const NAMES = ['Push A', 'Pull A', 'Jambes B', 'Haut du corps'];
const TEMPLATES: WorkoutTemplate[] = NAMES.slice(0, 3).map((name, i) => ({
  id: `t${i}`,
  name,
  createdAt: '2024-01-01T00:00:00Z',
  exercises: [{ exerciseId: 'bench', sets: 3, targetReps: 8, targetRpe: 8 }],
}));

/** 500 séances, une par jour environ sur ~16 mois ; 4 types dont un sans modèle. */
function history(n: number): WorkoutSession[] {
  return Array.from({ length: n }, (_, i) => {
    const day = new Date(Date.UTC(2025, 6, 1 + i, 17));
    const k = i % 4;
    return {
      id: `s${i}`,
      name: k === 3 ? 'Haut du corps' : NAMES[k]!,
      ...(k < 3 ? { templateId: `t${k}` } : {}),
      startedAt: day.toISOString(),
      endedAt: new Date(day.getTime() + 3_600_000).toISOString(),
      entries: [{ exerciseId: 'bench', sets: [] }],
    } as WorkoutSession;
  });
}

const spy = (f: unknown) => f as ReturnType<typeof vi.fn>;

/** Ce que le gabarit évalue à chaque rendu de l'historique (liste par date ou modèle). */
function render(p: ReturnType<typeof seances>): number {
  const facets = p.historyFacets();
  for (const f of facets) p.historyFilterPressed(f.key);
  p.historyByPressed('date');
  p.historyByPressed('template');
  let rows = 0;
  for (const g of p.historySections()) {
    for (const s of g.sessions) {
      p.sessionTypeLabel(s);
      rows++;
    }
  }
  p.historyHasMore();
  return rows;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-29T10:00:00Z'));
  vi.stubGlobal('window', { dispatchEvent: vi.fn(), matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  vi.stubGlobal('document', { getElementById: () => null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('historique de 500 séances', () => {
  it('rendu borné, calculs une seule fois par changement de données', () => {
    const p = seances();
    p.templates = TEMPLATES;
    p.sessions = history(500);
    vi.clearAllMocks();

    // Premier rendu : 8 lignes sur 500, un seul passage par séance et par calcul.
    expect(render(p)).toBe(8);
    expect(p.historyFacets().map((f) => f.text)).toEqual([
      'Tous · 500',
      'Haut du corps · 125', // à égalité de nombre : le plus récent d'abord
      'Jambes B · 125',
      'Pull A · 125',
      'Push A · 125',
    ]);
    expect(spy(core.groupByMonth)).toHaveBeenCalledTimes(1);
    expect(spy(core.templateFacets)).toHaveBeenCalledTimes(1);
    expect(spy(core.filterByTemplate)).toHaveBeenCalledTimes(1);
    const typeCalls = spy(core.sessionType).mock.calls.length;
    expect(typeCalls).toBeLessThanOrEqual(2 * 500); // facettes + pastilles, pas par liaison

    // Nouveaux rendus (minuterie, autre champ) : aucun recalcul.
    for (let i = 0; i < 20; i++) {
      p.nowMs += 1000;
      render(p);
    }
    expect(spy(core.groupByMonth)).toHaveBeenCalledTimes(1);
    expect(spy(core.templateFacets)).toHaveBeenCalledTimes(1);
    expect(spy(core.sessionType).mock.calls.length).toBe(typeCalls);

    // Défilement : la suite s'ajoute sans regrouper de nouveau.
    p.showMoreHistory();
    expect(render(p)).toBe(38);
    expect(spy(core.groupByMonth)).toHaveBeenCalledTimes(1);

    // Filtre « Push A » puis par modèle : un calcul chacun.
    p.setHistoryFilter('t:t0');
    expect(render(p)).toBe(8);
    expect(spy(core.filterByTemplate)).toHaveBeenCalledTimes(2);
    p.showHistoryBy('template');
    expect(render(p)).toBe(8);
    render(p);
    expect(spy(core.groupByTemplate)).toHaveBeenCalledTimes(1); // sections par modèle
  });

  it('tout l’historique atteignable en défilant (18 pages au plus)', () => {
    const p = seances();
    p.templates = TEMPLATES;
    p.sessions = history(500);
    let pages = 1;
    while (p.historyHasMore()) {
      p.showMoreHistory();
      pages++;
    }
    expect(pages).toBe(18);
    expect(render(p)).toBe(500);
    // Sections par mois : ~17 mois, toutes avec leur nombre complet.
    const sections = p.historySections();
    expect(sections.reduce((n, g) => n + Number(g.meta.split(' ')[1]), 0)).toBe(500);
  });
});

describe('« 7 derniers jours » : la minuterie de la page tourne chaque seconde', () => {
  /** Page dans la vraie réactivité d'Alpine, minuterie branchée par init(). */
  async function openPage(sessions: WorkoutSession[]) {
    let tick: () => void = () => {};
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      clearInterval: vi.fn(),
      setInterval: vi.fn((cb: () => void) => {
        tick = cb;
        return 1;
      }),
      Alpine: { raw: toRaw },
    });
    vi.stubGlobal('document', { getElementById: () => null, addEventListener: vi.fn() });
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: vi.fn() });
    const p = reactive(seances()) as unknown as ReturnType<typeof seances>;
    await p.init();
    p.sessions = sessions;
    const seconds = (n: number): void => {
      for (let i = 0; i < n; i++) {
        vi.setSystemTime(Date.now() + 1000);
        tick();
      }
    };
    return { p, seconds };
  }

  it('aucun texte réécrit ni historique relu à chaque seconde, bilan à jour à la minute', async () => {
    let reads = 0;
    const list = history(500).map((s) => ({
      ...s,
      get startedAt() {
        reads++;
        return s.startedAt;
      },
    }));
    const { p, seconds } = await openPage(list);
    const texts: string[] = [];
    // Les quatre chiffres de la carte, comme autant de `x-text`.
    for (const read of [
      () => p.recentStats().count,
      () => p.recentStats().minutes,
      () => p.recentStats().volume.value,
      () => p.recentStats().volume.unit,
    ])
      effect(() => void texts.push(String(read())));
    expect(texts).toEqual(['0', '0', '0', 'kg']); // historique terminé depuis plus d'une semaine
    expect(reads).toBe(500); // un seul passage pour les quatre

    seconds(59);
    expect(texts).toHaveLength(4);
    expect(reads).toBe(500);

    // Séance enregistrée : visible tout de suite, sans attendre la minute.
    const done = { ...history(1)[0]!, id: 'neuve', startedAt: new Date().toISOString() };
    p.sessions = [...p.sessions, { ...done, durationMin: 40 }];
    expect(texts.slice(4)).toEqual(['1', '40', '0', 'kg']);

    // Page restée ouverte une semaine : la séance sort de la fenêtre.
    vi.setSystemTime(Date.now() + 7 * 86_400_000);
    seconds(1);
    expect(texts.slice(8)).toEqual(['0', '0', '0', 'kg']);
  });
});
