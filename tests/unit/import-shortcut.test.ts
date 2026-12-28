/**
 * « Importer mon historique » sur Progression et Records encore vides : le fichier de Strong ou
 * de Hevy rejoint l'historique, et la page ouverte se remplit sans être rechargée.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs';

// Les objectifs de force, chargés avec Progression, importent Alpine (pas de DOM ici).
vi.mock('alpinejs', () => ({ default: { store: () => undefined } }));
const storage = new InMemoryStorage();
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage }) }));
const notify = vi.fn();
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));

const { importShortcut } = await import('../../apps/web/src/components/import-shortcut');
const { progression } = await import('../../apps/web/src/pages/progression.page');
const { records } = await import('../../apps/web/src/pages/records.page');
const { loadSessions } = await import('../../apps/web/src/lib/training/storage');

const STRONG = [
  'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,Workout Duration,RPE',
  '"2026-11-02 18:30:00","Push","Bench Press (Barbell)",1,70,8,,,"","",1h,8',
  '"2026-11-04 18:30:00","Pull","Bent Over Row (Barbell)",1,60,8,,,"","",1h,8',
].join('\n');
const HEVY = [
  '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"',
  '"Jambes","3 Nov 2026, 18:30","3 Nov 2026, 19:32","","Squat (Barbell)",,"",0,"normal",100,5,,,8',
].join('\n');
const BACKUP = JSON.stringify({
  version: 2,
  exercises: [],
  sessions: [],
  data: { [STORAGE_KEYS.USER_PROFILE]: { name: 'Léa' } },
});

/** Choix d'un fichier ; `value` : ce que le champ garde ensuite. */
async function pick(text: string | (() => Promise<string>), shortcut = importShortcut()) {
  const file = { text: typeof text === 'string' ? async () => text : text };
  const target = { files: [file], value: 'C:\\fakepath\\export.csv' };
  await shortcut.pick({ target } as unknown as Event);
  return target;
}

beforeEach(async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  await storage.clear();
  notify.mockClear();
});

describe('Importer mon historique', () => {
  it('Progression ouverte et vide : elle montre l’historique de Strong aussitôt', async () => {
    const page = progression();
    await page.init();
    expect(page.totalSessions).toBe(0);
    await pick(STRONG);
    await vi.waitFor(() => expect(page.totalSessions).toBe(2));
    expect(page.selectedExerciseId).toBe('bp');
    expect(notify).toHaveBeenCalledWith('success', '2 séances importées');
    page.destroy();
  });

  it('Records ouverte et vide : ses records arrivent avec le fichier de Hevy', async () => {
    const page = records();
    await page.init();
    expect(page.records).toEqual([]);
    await pick(HEVY);
    await vi.waitFor(() => expect(page.records).toHaveLength(1));
    expect(page.records[0]).toMatchObject({ exerciseId: 'sq', weightKg: 100, reps: 5 });
    page.destroy();
    // Page quittée : elle ne lit plus rien.
    const read = vi.spyOn(storage, 'get');
    window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_SESSION_SAVED));
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('page quittée pendant son chargement : elle n’écoute plus', async () => {
    for (const page of [progression(), records()]) {
      const loading = page.init();
      page.destroy();
      await loading;
      const read = vi.spyOn(storage, 'get');
      window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_SESSION_SAVED));
      expect(read).not.toHaveBeenCalled();
      read.mockRestore();
    }
  });

  it('le même fichier deux fois : rien en double, et il peut être choisi de nouveau', async () => {
    expect((await pick(STRONG)).value).toBe('');
    await pick(STRONG);
    expect(notify).toHaveBeenLastCalledWith('success', 'Aucune nouvelle séance (2 doublons)');
    await pick(`${STRONG}\n"2026-11-06 18:30:00","Push","Squat (Barbell)",1,90,5,,,"","",1h,8`);
    expect(notify).toHaveBeenLastCalledWith('success', '1 séance importée (2 doublons ignorés)');
    expect(await loadSessions(storage)).toHaveLength(3);
  });

  it('un autre fichier : rien n’est écrit, et on sait quoi choisir', async () => {
    await pick('Nom,Prix\nPain,1.2');
    expect(notify).toHaveBeenLastCalledWith(
      'warning',
      'Aucune séance dans ce fichier. Choisis l’export .csv de Strong ou Hevy.',
      7000,
    );
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    expect((await pick(() => Promise.reject(new Error('illisible')))).value).toBe('');
    expect(notify).toHaveBeenLastCalledWith(
      'error',
      'Fichier illisible. Choisis l’export .csv de Strong ou Hevy.',
      7000,
    );
    expect(await storage.keys()).toEqual([]);
  });

  it('une sauvegarde Kinetic remplace tout : seul le Profil la restaure, après accord', async () => {
    await pick(BACKUP);
    expect(notify).toHaveBeenCalledWith('info', expect.stringContaining('Profil › Données'), 7000);
    expect(await storage.keys()).toEqual([]);
  });

  it('un seul import à la fois', async () => {
    const shortcut = importShortcut();
    let ready = (_: string): void => {};
    const first = pick(() => new Promise<string>((ok) => (ready = ok)), shortcut);
    expect(shortcut.busy).toBe(true);
    await pick(HEVY, shortcut);
    expect(notify).not.toHaveBeenCalled();
    ready(STRONG);
    await first;
    expect(shortcut.busy).toBe(false);
    expect(await loadSessions(storage)).toHaveLength(2);
  });
});
