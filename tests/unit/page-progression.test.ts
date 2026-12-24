/**
 * Régression : le premier rendu Alpine lisait les getters avant le chargement
 * des séances et mettait une liste vide en cache → bilan hebdo, régularité et
 * courbe e1RM restaient vides.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { InMemoryStorage } from '../helpers/stubs.js';

const storage = new InMemoryStorage();
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({ storage })),
}));

const { progression } = await import('../../apps/web/src/pages/progression.page.js');
const { loadDemoData } = await import('../../apps/web/src/lib/demo.js');

describe('page progression', () => {
  beforeEach(async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    await storage.clear();
    await storage.set('kinetic:training:exercises', [
      { id: 'bp', name: 'Bench', muscles: ['chest'], equipment: 'barbell', incrementKg: 2.5 },
    ]);
    await loadDemoData(storage, new Date());
  });

  it('recalcule les statistiques après le chargement des séances', async () => {
    const page = progression() as unknown as {
      init(): Promise<void>;
      consistency: number;
      selectedExerciseId: string;
      totalSessions: number;
    };
    const loading = page.init(); // x-init lance le chargement…
    expect(page.consistency).toBe(0); // …et Alpine lit les getters pendant l'attente
    await loading;
    expect(page.totalSessions).toBeGreaterThan(20);
    expect(page.consistency).toBeGreaterThan(50);
    expect(page.selectedExerciseId).not.toBe('');
  });

  it('présentation : anneau de régularité, barres et médaillons', async () => {
    const page = progression() as unknown as {
      init(): Promise<void>;
      consistency: number;
      consistencyRingStyle: string;
      weeklyBuckets: unknown[];
      barClass(i: number): string;
      prGlyphClass(i: number): string;
      forceSvg(): string;
    };
    expect(page.consistencyRingStyle).toBe('--p: 0');
    await page.init();
    expect(page.consistencyRingStyle).toBe(`--p: ${Math.min(100, Math.round(page.consistency))}`);
    const last = page.weeklyBuckets.length - 1;
    expect(page.barClass(last)).toContain('to-kinetic-neon');
    expect(page.barClass(0)).toBe('bg-kinetic-neon/30');
    expect(page.prGlyphClass(0)).toContain('kinetic-gold');
    expect(page.prGlyphClass(1)).toContain('text-kinetic-neon');
    // x-svg retire les attributs style : la courbe suit l'accent par currentColor
    const svg = page.forceSvg();
    expect(svg).toContain('class="text-kinetic-neon"');
    expect(svg).not.toMatch(/style="(fill|stroke|stop)/);
  });

  it('bilan proposé : le mois écoulé, ou le mois en cours pour qui vient de commencer', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 12) });
    try {
      const page = progression() as unknown as {
        sessions: Array<{ startedAt: string }>;
        recapMonthTitle: string;
        recapMonthHref: string;
      };
      const at = (m: number, d: number) => ({ startedAt: new Date(2026, m, d, 12).toISOString() });
      page.sessions = [at(11, 28)];
      expect(page.recapMonthTitle).toBe('Bilan de décembre');
      expect(page.recapMonthHref).toBe('/bilan?periode=2026-12');
      page.sessions = [at(11, 28), at(10, 30)];
      expect(page.recapMonthTitle).toBe('Bilan de novembre');
    } finally {
      vi.useRealTimers();
    }
  });

  it('onglet Muscles : libellés français pour toutes les clés (Trapèzes, Lombaires…)', () => {
    const page = progression() as unknown as { muscleLabel(m: string): string };
    expect(page.muscleLabel('traps')).toBe('Trapèzes');
    expect(page.muscleLabel('lower_back')).toBe('Lombaires');
    expect(page.muscleLabel('adductors')).toBe('Adducteurs');
    expect(page.muscleLabel('full_body')).toBe('Corps entier');
    expect(page.muscleLabel('conditioning')).toBe('Cardio');
    expect(page.muscleLabel('lats')).toBe('Grands dorsaux');
    expect(page.muscleLabel('legs')).toBe('Jambes');
    expect(page.muscleLabel('posterior')).toBe('Chaîne postérieure');
    expect(page.muscleLabel('chest')).toBe('Pectoraux');
    expect(page.muscleLabel('autre_cle')).toBe('Autre_cle');
  });
});

describe('Bilan 16 semaines : action appliquée au modèle (v9.59.0)', () => {
  beforeEach(async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    await storage.clear();
    await storage.set('kinetic:training:templates', [
      {
        id: 'legs',
        name: 'Jambes',
        createdAt: '2026-01-01T00:00:00Z',
        exercises: [{ exerciseId: 'squat', sets: 3, targetReps: 8, targetRpe: 8 }],
      },
    ]);
  });

  it('+1 série enregistrée, puis « Annuler » remet le modèle', async () => {
    const page = progression() as unknown as {
      init(): Promise<void>;
      templates: Array<{ exercises: Array<{ sets: number }> }>;
      reviewDone: string;
      applyReviewAction(row: unknown): Promise<void>;
      undoReviewAction(): Promise<void>;
    };
    await page.init();
    const action = { kind: 'addSet', key: 'k', templateId: 'legs', exerciseId: 'squat', sets: 4 };
    await page.applyReviewAction({ action, label: '+1 série' });
    const saved = (await storage.get('kinetic:training:templates')) as typeof page.templates;
    expect(saved[0]!.exercises[0]!.sets).toBe(4);
    expect(page.templates[0]!.exercises[0]!.sets).toBe(4);
    expect(page.reviewDone).toContain('Série ajoutée');

    await page.undoReviewAction();
    const back = (await storage.get('kinetic:training:templates')) as typeof page.templates;
    expect(back[0]!.exercises[0]!.sets).toBe(3);
    expect(page.reviewDone).toBe('');
  });
});
