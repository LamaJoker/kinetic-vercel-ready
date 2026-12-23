/**
 * Techniques d'intensification (v9.38.0) : saisie d'une série dégressive ou
 * rest-pause, correction après coup, import Strong / Hevy et export CSV.
 * Ces séries comptent dans le volume mais ne bloquent jamais la montée en charge.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../apps/web/src/pages/template-editor.page.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: vi.fn(() => false), getPlatform: vi.fn(() => 'web') },
}));
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: vi.fn() },
  Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }));

import { seances, entriesTonnageKg } from '../../apps/web/src/pages/seances.page.js';
import { parseHevyCsv, parseStrongCsv } from '../../apps/web/src/lib/training/import.js';
import { buildCsvExport } from '../../apps/web/src/lib/training/export.js';
import type { Exercise, WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const CURL: Exercise = {
  id: 'curl',
  name: 'Curl haltères',
  muscles: ['biceps'],
  equipment: 'dumbbell',
  incrementKg: 2,
};

function set(setIndex: number, weightKg: number, reps: number, rpe = 8, kind?: string) {
  return {
    setIndex,
    weightKg,
    reps,
    rpe,
    performedAt: '2026-12-10T10:00:00Z',
    ...(kind ? { kind } : {}),
  } as WorkoutSession['entries'][number]['sets'][number];
}

function makePage(lastSets: ReturnType<typeof set>[] = [set(0, 14, 12), set(1, 14, 12)]) {
  const page = seances();
  page.exercises = [CURL];
  page.coachGoal = 'hypertrophie'; // fourchette 8-12
  page.sessions = [
    {
      id: 'old',
      name: 'Bras',
      startedAt: '2026-12-10T10:00:00Z',
      endedAt: '2026-12-10T11:00:00Z',
      entries: [{ exerciseId: 'curl', sets: lastSets }],
    } as WorkoutSession,
  ];
  page.currentSession = {
    id: 'now',
    name: 'Bras',
    startedAt: new Date().toISOString(),
    entries: [{ exerciseId: 'curl', sets: [] }],
  };
  return page;
}

beforeEach(() => {
  vi.useFakeTimers();
  // Deux jours après la séance précédente (10/12) : hors règle de reprise (≥ 10 jours),
  // quel que soit le jour où la suite tourne.
  vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('saisie : bouton « Technique »', () => {
  it('cycle aucune → dégressive → rest-pause → aucune, et le dit', () => {
    const page = makePage();
    const entry = page.currentEntries[0]!;
    expect(page.draftIntensityLabel).toBe('Technique');
    page.cycleDraftIntensity();
    expect(page.draftIntensity).toBe('drop');
    expect(page.draftIntensityLabel).toBe('Technique : dégressive ✓');
    expect(page.draftTitle(entry)).toBe('Série 1 · Dégressive');
    page.cycleDraftIntensity();
    expect(page.draftIntensityLabel).toBe('Technique : rest-pause ✓');
    page.cycleDraftIntensity();
    expect(page.draftIntensity).toBeNull();
    expect(page.draftTitle(entry)).toBe('Série 1');
  });

  it('échauffement et technique s’excluent', () => {
    const page = makePage();
    page.cycleDraftIntensity();
    page.toggleDraftWarmup();
    expect(page.draftWarmup).toBe(true);
    expect(page.draftIntensity).toBeNull();
    page.cycleDraftIntensity();
    expect(page.draftWarmup).toBe(false);
    expect(page.draftIntensity).toBe('drop');
  });

  it('mini-série rest-pause : notée, comptée dans le tonnage, sans repos ni record', () => {
    const page = makePage();
    page.draft.weightKg = 14;
    page.draft.reps = 12;
    page.draft.rpe = 9;
    page.addSet('curl');
    expect(page.restEndsAtMs).toBeGreaterThan(0); // série normale : repos lancé
    page.restEndsAtMs = 0;

    page.cycleDraftIntensity();
    page.cycleDraftIntensity(); // rest-pause
    page.draft.weightKg = 14;
    page.draft.reps = 4;
    page.draft.rpe = 10;
    page.addSet('curl');
    const sets = page.currentEntries[0]!.sets;
    expect(sets.map((s) => s.kind)).toEqual([undefined, 'rest-pause']);
    expect(page.restEndsAtMs).toBe(0); // on enchaîne
    expect(page.draftIntensity).toBe('rest-pause'); // reste actif pour la mini-série suivante
    expect(entriesTonnageKg(page.currentEntries)).toBe(14 * 12 + 14 * 4);
    expect(page.intensityTag(sets[1]!)).toBe('RP');
    expect(page.intensityTag(sets[0]!)).toBe('');
  });

  it('changer d’exercice remet la technique à zéro', () => {
    const page = makePage();
    page.setActiveEntry('curl');
    page.cycleDraftIntensity();
    page.setActiveEntry('curl');
    expect(page.draftIntensity).toBe('drop');
    page.setActiveEntry('autre');
    expect(page.draftIntensity).toBeNull();
  });

  it('la dernière fois en rest-pause : les mini-séries ne bloquent pas la progression', () => {
    // Curl sans modèle : fourchette d'isolation 10-15, on gagne une rep avant la charge.
    const page = makePage([
      set(0, 14, 12, 8),
      set(1, 14, 12, 9),
      set(2, 14, 4, 10, 'rest-pause'),
      set(3, 14, 3, 10, 'rest-pause'),
    ]);
    page._syncDraft();
    expect([page.draft.weightKg, page.draft.reps]).toEqual([14, 13]);
  });
});

describe('correction d’une série : technique', () => {
  it('ouvre avec la technique de la série et l’enregistre', () => {
    const page = makePage();
    page.currentSession = {
      ...page.currentSession!,
      entries: [{ exerciseId: 'curl', sets: [set(0, 14, 12), set(1, 10, 10, 10, 'drop')] }],
    };
    page.openSetEditor('curl', 1);
    expect(page.setForm.intensity).toBe('drop');
    expect(page.setFormIntensityLabel()).toBe('Technique : dégressive ✓');
    page.cycleSetFormIntensity();
    page.saveSetEditor();
    expect(page.currentEntries[0]!.sets[1]!.kind).toBe('rest-pause');

    page.openSetEditor('curl', 1);
    page.cycleSetFormIntensity(); // rest-pause → aucune
    expect(page.setFormIntensityLabel()).toBe('Technique : aucune');
    page.saveSetEditor();
    expect(page.currentEntries[0]!.sets[1]!.kind).toBeUndefined();
  });
});

describe('import / export', () => {
  it('Strong : « D » dans Set Order = dégressive', () => {
    const csv = [
      'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,Workout Duration,RPE',
      '"2025-12-01 18:32:48","Push","Lateral Raise",W,4,15,,,"","",1h,6',
      '"2025-12-01 18:32:48","Push","Lateral Raise",1,10,12,,,"","",1h,9',
      '"2025-12-01 18:32:48","Push","Lateral Raise",D,6,10,,,"","",1h,10',
    ].join('\r\n');
    const { bundle } = parseStrongCsv(csv);
    expect(bundle.sessions[0]!.entries[0]!.sets.map((s) => s.kind)).toEqual([
      'warmup',
      undefined,
      'drop',
    ]);
  });

  it('Hevy : set_type « dropset » = dégressive, « failure » = travail', () => {
    const csv = [
      'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe',
      '"Bras","2025-12-03 07:00:00","2025-12-03 07:40:00","","Curl",,"",0,normal,14,12,,,9',
      '"Bras","2025-12-03 07:00:00","2025-12-03 07:40:00","","Curl",,"",1,failure,14,10,,,10',
      '"Bras","2025-12-03 07:00:00","2025-12-03 07:40:00","","Curl",,"",2,dropset,10,8,,,10',
    ].join('\n');
    const { bundle } = parseHevyCsv(csv);
    expect(bundle.sessions[0]!.entries[0]!.sets.map((s) => s.kind)).toEqual([
      undefined,
      undefined,
      'drop',
    ]);
  });

  it('export CSV : type de série « drop » / « rest-pause »', () => {
    const session = {
      id: 's1',
      name: 'Bras',
      startedAt: '2026-12-10T10:00:00Z',
      endedAt: '2026-12-10T11:00:00Z',
      entries: [
        {
          exerciseId: 'curl',
          sets: [set(0, 14, 12), set(1, 10, 10, 10, 'drop'), set(2, 14, 3, 10, 'rest-pause')],
        },
      ],
    } as WorkoutSession;
    const rows = buildCsvExport([session], [CURL]).split('\r\n').slice(1).filter(Boolean);
    expect(rows.map((r) => r.split(',').at(-1))).toEqual(['work', 'drop', 'rest-pause']);
  });
});
