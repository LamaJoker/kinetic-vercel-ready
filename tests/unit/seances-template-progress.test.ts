/**
 * Évolution d'un modèle (v9.39.0) : carte de l'historique filtré sur un modèle
 * (force, volume, reps, RPE ; période), menu « Évolution » d'un modèle, courbe.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../apps/web/src/pages/template-editor.page.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: vi.fn() }));

import { seances } from '../../apps/web/src/pages/seances.page.js';
import { notify } from '../../apps/web/src/lib/notify.js';
import { lineChart } from '../../apps/web/src/lib/line-chart.js';
import type { WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-14T12:00:00Z');

function session(id: string, daysAgo: number, benchKg: number, rpe = 8): WorkoutSession {
  const at = new Date(NOW - daysAgo * DAY).toISOString();
  return {
    id,
    name: 'Push A',
    templateId: 'pa',
    startedAt: at,
    endedAt: at,
    entries: [
      {
        exerciseId: 'bench',
        sets: [
          { setIndex: 0, weightKg: benchKg, reps: 8, rpe, performedAt: at },
          { setIndex: 1, weightKg: benchKg, reps: 8, rpe, performedAt: at },
        ],
      },
    ],
  } as WorkoutSession;
}

function makePage() {
  const page = seances();
  page.exercises = [
    {
      id: 'bench',
      name: 'Développé couché',
      muscles: ['chest'],
      equipment: 'barbell',
      incrementKg: 2.5,
    },
  ];
  page.templates = [
    { id: 'pa', name: 'Push A', exercises: [{ exerciseId: 'bench' }] },
    { id: 'pb', name: 'Push B', exercises: [{ exerciseId: 'bench' }] },
    // Modèles minimaux (anciennes données) : ni date de création ni objectifs par exercice.
  ] as unknown as typeof page.templates;
  page.sessions = [session('s1', 60, 60, 9), session('s2', 30, 62.5), session('s3', 2, 65, 8)];
  return page;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: vi.fn(() => null) });
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('carte « Évolution » du modèle', () => {
  it('cachée sur « Tous », affichée quand on filtre un modèle', () => {
    const page = makePage();
    expect(page.tplShown()).toBe(false);
    page.setHistoryFilter('t:pa');
    expect(page.tplShown()).toBe(true);
    expect(page.tplTitle()).toBe('Évolution · Push A');
  });

  it('force par défaut : bilan, note, courbe et détail par exercice', () => {
    const page = makePage();
    page.setHistoryFilter('t:pa');
    // 3 séances : dernière contre première (65 vs 60 kg à 8 reps → +8,3 %)
    expect(page.tplHeadline()).toBe('+8,3 %');
    expect(page.tplTrend()).toBe('text-kinetic-teal');
    expect(page.tplNote()).toContain('dernière séance vs première, sur 3 séances');
    expect(page.tplSvg()).toContain('<svg');
    expect(page.tplScrub()!.points).toHaveLength(3);
    expect(page.tplScrub()!.points[2]!.value).toBe('+8,3 %');
    expect(page.tplExercises()).toEqual([
      {
        id: 'bench',
        name: 'Développé couché',
        text: '60 × 8 → 65 × 8 · +8,3 %',
        cls: 'text-kinetic-teal',
      },
    ]);
  });

  it('volume, reps, RPE', () => {
    const page = makePage();
    page.setHistoryFilter('t:pa');
    page.setTplMetric('volume');
    expect(page.tplMetricPressed('volume')).toBe('true');
    expect(page.tplHeadline()).toBe('+8,3 %');
    expect(page.tplScrub()!.points[0]!.value).toBe('960 kg');
    // Par exercice, la liste suit la mesure choisie (retour bêta : évolution du volume).
    const line = () => page.tplExercises().map((e) => [e.text, e.cls]);
    expect(line()).toEqual([['960 kg → 1 040 kg · +8,3 %', 'text-kinetic-teal']]);
    page.setTplMetric('reps');
    expect(page.tplHeadline()).toBe('0 %');
    expect(page.tplTrend()).toBe('text-gray-400');
    expect(line()).toEqual([['16 reps → 16 reps · 0 %', 'text-gray-400']]);
    page.setTplMetric('rpe');
    expect(page.tplHeadline()).toBe('−1');
    expect(page.tplTrend()).toBe('text-gray-400'); // RPE : jamais coloré
    expect(page.tplScrub()!.points[0]!.value).toBe('RPE 9');
    expect(line()).toEqual([['RPE 9 → 8 · −1', 'text-gray-400']]);
    page.setTplMetric('strength');
    expect(line()).toEqual([['60 × 8 → 65 × 8 · +8,3 %', 'text-kinetic-teal']]);
  });

  it('période : 3 mois garde les 3 séances, puis une seule séance → pas de courbe', () => {
    const page = makePage();
    page.sessions = [session('old', 200, 50), ...page.sessions];
    page.setHistoryFilter('t:pa');
    page.setTplPeriod('3m');
    expect(page.tplPeriodPressed('3m')).toBe('true');
    expect(page.tplScrub()!.points).toHaveLength(3);
    page.sessions = [session('one', 2, 65)];
    expect(page.tplHeadline()).toBe('—');
    expect(page.tplSvg()).toBe('');
    expect(page.tplNote()).toContain('Encore une séance');
  });

  it('menu d’un modèle › « Évolution » : historique filtré sur lui', () => {
    const page = makePage();
    page.showTemplates = true;
    const shown: Array<{ label: string; run: () => void }> = [];
    page.templateMenu({ show: (a: typeof shown) => shown.push(...a) } as never, 'pa');
    const item = shown.find((a) => a.label === 'Évolution')!;
    item.run();
    expect(page.showTemplates).toBe(false);
    expect(page.historyFilterKey()).toBe('t:pa');
    expect(notify).not.toHaveBeenCalled();
  });

  it('modèle jamais fait : message, pas de carte', () => {
    const page = makePage();
    page.showTemplateProgress('pb');
    expect(page.tplShown()).toBe(false);
    expect(notify).toHaveBeenCalledWith(
      'info',
      'Aucune séance faite avec ce modèle pour l’instant.',
    );
  });
});

describe('lineChart', () => {
  it('rien sous 2 points ; sinon SVG et parcours dans le viewBox', () => {
    expect(lineChart([{ x: 0, y: 1, label: 'a', value: '1' }], String)).toEqual({
      svg: '',
      scrub: null,
    });
    const { svg, scrub } = lineChart(
      [
        { x: 0, y: 10, label: '1 déc.', value: '10' },
        { x: 7 * DAY, y: 12, label: '8 déc.', value: '12' },
      ],
      String,
    );
    expect(svg).toContain('1 déc.');
    expect(svg).toContain('8 déc.');
    expect(scrub!.points.every((p) => p.x >= 0 && p.x <= scrub!.w && p.y >= 0)).toBe(true);
    expect(scrub!.points[1]!.y).toBeLessThan(scrub!.points[0]!.y);
  });
});
