import { describe, it, expect } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import {
  isBackedUpKey,
  isBackupTooNew,
  lastRestoreUndo,
  previewRestore,
  restoreBackup,
  restoreStorage,
  snapshotStorage,
  undoLastRestore,
  withoutDemo,
} from '../../apps/web/src/lib/backup.js';
import { loadDemoData } from '../../apps/web/src/lib/demo.js';
import { LOCAL_SCHEMA_VERSION } from '../../apps/web/src/lib/schema-version.js';
import { buildJsonExport } from '../../apps/web/src/lib/training/export.js';
import { mergeIntoStorage, parseKineticJson } from '../../apps/web/src/lib/training/import.js';
import { loadSessions, saveSession } from '../../apps/web/src/lib/training/storage.js';
import { InMemoryStorage } from '../helpers/stubs.js';

describe('isBackedUpKey', () => {
  it("garde les données de l'application", () => {
    expect(isBackedUpKey('kinetic:bodyweight:entries')).toBe(true);
    expect(isBackedUpKey('kinetic:xp')).toBe(true);
  });

  it('écarte séances, exercices et clés propres à cet appareil', () => {
    expect(isBackedUpKey('kinetic:training:session:abc')).toBe(false);
    expect(isBackedUpKey('kinetic:training:sessions')).toBe(false);
    expect(isBackedUpKey('kinetic:training:exercises')).toBe(false);
    expect(isBackedUpKey('kinetic:sync:outbox')).toBe(false);
    expect(isBackedUpKey('kinetic:deviceId')).toBe(false);
    expect(isBackedUpKey('_kinetic:initial-sync-done')).toBe(false);
    expect(isBackedUpKey('autre-app:clé')).toBe(false);
  });
});

describe('sauvegarde complète', () => {
  it('copie puis restaure les données sur un autre appareil', async () => {
    const source = new InMemoryStorage();
    await source.set('kinetic:bodyweight:entries', [{ date: '2026-05-01', weight: 80 }]);
    await source.set('kinetic:xp', { xp: 1200 });
    await source.set('kinetic:sync:outbox', ['ne pas copier']);

    const data = await snapshotStorage(source);
    expect(Object.keys(data)).toEqual(['kinetic:bodyweight:entries', 'kinetic:xp']);

    const bundle = parseKineticJson(buildJsonExport([], [], data));
    expect(bundle.data).toEqual(data);

    const target = new InMemoryStorage();
    await target.set('kinetic:xp', { xp: 0 });
    expect(await restoreStorage(target, { ...bundle.data!, 'kinetic:deviceId': 'x' })).toBe(2);
    expect(await target.get('kinetic:xp')).toEqual({ xp: 1200 });
    expect(await target.get('kinetic:deviceId')).toBeNull();
  });

  it("un ancien export (version 1) n'a pas de données complémentaires", () => {
    const json = buildJsonExport([], []);
    expect(JSON.parse(json).version).toBe(1);
    expect(parseKineticJson(json).data).toBeUndefined();
    expect(JSON.parse(buildJsonExport([], [], {})).version).toBe(2);
  });
});

// ─── Audit stockage local F5 / F6 ─────────────────────────────────────────

describe('F6 : état propre à l appareil exclu de la sauvegarde', () => {
  it('version de schéma, verrou, mutation de tâche en attente, annulation : jamais copiés ni restaurés', async () => {
    for (const key of [
      STORAGE_KEYS.SCHEMA_VERSION,
      STORAGE_KEYS.SCHEMA_MIGRATION_LOCK,
      STORAGE_KEYS.PENDING_TASK_MUTATION,
      STORAGE_KEYS.SYNC_FALLBACK_JOURNAL,
      STORAGE_KEYS.SYNC_MIGRATED_TO,
      STORAGE_KEYS.BACKUP_RESTORE_UNDO,
    ]) {
      expect(isBackedUpKey(key)).toBe(false);
    }
    const target = new InMemoryStorage();
    await target.set(STORAGE_KEYS.SCHEMA_VERSION, 2);
    await restoreStorage(target, {
      [STORAGE_KEYS.SCHEMA_VERSION]: 1,
      [STORAGE_KEYS.PENDING_TASK_MUTATION]: { taskId: 'x', xp: 50 },
    });
    expect(await target.get(STORAGE_KEYS.SCHEMA_VERSION)).toBe(2);
    expect(await target.get(STORAGE_KEYS.PENDING_TASK_MUTATION)).toBeNull();
  });

  it('la sauvegarde porte la version du schéma ; une sauvegarde plus récente est refusée', async () => {
    const json = buildJsonExport([], [], { 'kinetic:xp': { xp: 1 } });
    expect(JSON.parse(json).schemaVersion).toBe(LOCAL_SCHEMA_VERSION);
    const bundle = parseKineticJson(json);
    expect(bundle.schemaVersion).toBe(LOCAL_SCHEMA_VERSION);
    expect(isBackupTooNew(bundle)).toBe(false);

    const future = { ...bundle, schemaVersion: LOCAL_SCHEMA_VERSION + 1 };
    const target = new InMemoryStorage();
    await target.set('kinetic:xp', { xp: 500 });
    expect((await previewRestore(target, future)).tooNew).toBe(true);
    await expect(restoreBackup(target, future, async () => undefined)).rejects.toThrow(
      'version plus récente',
    );
    expect(await target.get('kinetic:xp')).toEqual({ xp: 500 });
  });
});

describe('F5 : restauration avec aperçu et annulation', () => {
  async function device(): Promise<InMemoryStorage> {
    const s = new InMemoryStorage();
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [
      { date: '2026-10-01', weight: 80 },
      { date: '2026-11-01', weight: 79 },
    ]);
    await s.set(STORAGE_KEYS.TRAINING_CUSTOM_EXERCISES, [
      { id: 'old', name: 'Ancien', custom: true },
      { id: 'new-since-backup', name: 'Récent', custom: true },
    ]);
    await s.set('kinetic:training:session:mine', {
      id: 'mine',
      name: 'Récente',
      startedAt: '2026-11-20T10:00:00Z',
      entries: [],
    });
    await s.set('kinetic:xp', { xp: 900 });
    return s;
  }
  const backup = {
    sessions: [
      { id: 'from-backup', name: 'Sauvegardée', startedAt: '2026-09-01T10:00:00Z', entries: [] },
    ],
    exercises: [],
    createdExercises: [],
    exportedAt: '2026-10-05T08:00:00.000Z',
    data: {
      [STORAGE_KEYS.BODYWEIGHT_ENTRIES]: [{ date: '2026-10-01', weight: 80 }],
      [STORAGE_KEYS.TRAINING_CUSTOM_EXERCISES]: [
        { id: 'old', name: 'Ancien (modifié)', custom: true },
      ],
      'kinetic:xp': { xp: 300 },
    },
  };

  it('aperçu : ce qui sera remplacé, comparé à l appareil, sans rien écrire', async () => {
    const s = await device();
    const before = s.snapshot();
    const preview = await previewRestore(s, backup);
    expect(preview).toMatchObject({
      exportedAt: '2026-10-05T08:00:00.000Z',
      sessions: 1,
      keys: 3,
      tooNew: false,
    });
    expect(preview.lines).toEqual(
      expect.arrayContaining([
        { label: 'Pesées', inBackup: 1, onDevice: 2 },
        { label: 'Exercices perso', inBackup: 1, onDevice: 2 },
        { label: 'Profil, niveau et réglages', inBackup: 1, onDevice: 0 },
      ]),
    );
    expect(s.snapshot()).toEqual(before);
  });

  it('restauration : pesées et exercices perso créés depuis gardés ; annulation : tout revient comme avant', async () => {
    const s = await device();
    const before = s.snapshot();
    await restoreBackup(s, backup, (j) => mergeIntoStorage(j, backup as never, 'kinetic-json'));

    // F5q : la pesée du 1er novembre, notée après la sauvegarde, n'est pas perdue.
    expect(await s.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual([
      { date: '2026-10-01', weight: 80 },
      { date: '2026-11-01', weight: 79 },
    ]);
    // XP : jamais d'XP perdue en restaurant une sauvegarde plus ancienne (règle « max »).
    expect(await s.get('kinetic:xp')).toEqual({ xp: 900 });
    const custom = await s.get<Array<{ id: string; name: string }>>(
      STORAGE_KEYS.TRAINING_CUSTOM_EXERCISES,
    );
    expect(custom?.map((e) => e.id)).toEqual(['old', 'new-since-backup']);
    expect(custom?.[0]?.name).toBe('Ancien (modifié)');
    expect(await s.get('kinetic:training:session:from-backup')).not.toBeNull();
    expect(await lastRestoreUndo(s)).toMatchObject({ keys: expect.any(Number) });

    expect(await undoLastRestore(s)).toBeGreaterThan(0);
    const after = s.snapshot();
    expect(after).toEqual(before);
    expect(await lastRestoreUndo(s)).toBeNull();
  });

  it('app tuée pendant la restauration : jamais une partie des données (un seul lot, copie de secours comprise)', async () => {
    const s = await device();
    const before = s.snapshot();
    const lots: string[][] = [];
    // Toute écriture isolée serait un moment où l'app peut mourir avec des données à moitié là.
    s.set = async (key: string) => Promise.reject(new Error(`écriture isolée : ${key}`));
    s.remove = async (key: string) => Promise.reject(new Error(`suppression isolée : ${key}`));
    s.setMany = async (writes) => {
      expect(s.snapshot()).toEqual(before);
      lots.push(writes.map((w) => w.key));
    };
    await restoreBackup(s, backup, (j) => mergeIntoStorage(j, backup as never, 'kinetic-json'));
    expect(lots).toHaveLength(1);
    expect(lots[0]).toEqual(
      expect.arrayContaining([
        STORAGE_KEYS.TRAINING_CUSTOM_EXERCISES,
        'kinetic:training:session:from-backup',
        STORAGE_KEYS.BACKUP_RESTORE_UNDO,
      ]),
    );
  });

  it('copie de secours impossible à enregistrer (stockage plein) : restauration annulée', async () => {
    const s = await device();
    const before = s.snapshot();
    const original = s.set.bind(s);
    s.set = async (key: string, value: unknown) => {
      if (key === STORAGE_KEYS.BACKUP_RESTORE_UNDO)
        throw new DOMException('quota', 'QuotaExceededError');
      return original(key, value);
    };
    await expect(
      restoreBackup(s, backup, (j) => mergeIntoStorage(j, backup as never, 'kinetic-json')),
    ).rejects.toThrow('quota');
    expect(s.snapshot()).toEqual(before);
  });
});

const DEMO_DAY = new Date(2026, 8, 27, 12, 0);
async function inDemo(): Promise<InMemoryStorage> {
  const s = new InMemoryStorage();
  await s.set(STORAGE_KEYS.SCHEMA_VERSION, LOCAL_SCHEMA_VERSION);
  expect(await loadDemoData(s, DEMO_DAY)).toBeGreaterThan(0);
  return s;
}

describe('enregistrer une sauvegarde pendant la démo', () => {
  const MINE = {
    id: 'mienne',
    name: 'Ma séance',
    startedAt: '2026-09-27T09:00:00.000Z',
    endedAt: '2026-09-27T10:00:00.000Z',
    entries: [],
  };
  const save = async (s: InMemoryStorage) => {
    const storage = await withoutDemo(s);
    return parseKineticJson(
      buildJsonExport(await loadSessions(storage), [], await snapshotStorage(storage)),
    );
  };

  it('le fichier n’a que ce que la personne a saisi, et la démo reste ouverte', async () => {
    const s = await inDemo();
    await saveSession(s, MINE);
    const weights = (await s.get<object[]>(STORAGE_KEYS.BODYWEIGHT_ENTRIES))!;
    const mine = { date: '2026-09-28', weight: 71 };
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [...weights, mine]);
    // Les séances fictives, déjà lues par les pages, sont en mémoire.
    const shown = (await loadSessions(s)).length;
    expect(shown).toBeGreaterThan(10);
    const before = s.snapshot();

    const file = await save(s);
    expect(file.sessions.map((x) => x.id)).toEqual(['mienne']);
    expect(file.data).toEqual({ [STORAGE_KEYS.BODYWEIGHT_ENTRIES]: [mine] });

    expect(s.snapshot()).toEqual(before);
    expect(await loadSessions(s)).toHaveLength(shown);
  });

  it('sans démo : tout, comme avant', async () => {
    const s = new InMemoryStorage();
    await saveSession(s, MINE);
    await s.set(STORAGE_KEYS.XP, { xp: 1200 });
    expect(await withoutDemo(s)).toBe(s);
    const file = await save(s);
    expect(file.sessions.map((x) => x.id)).toEqual(['mienne']);
    expect(file.data).toEqual({ [STORAGE_KEYS.XP]: { xp: 1200 } });
  });
});

describe('restaurer une vraie sauvegarde pendant la démo', () => {
  const backup = {
    sessions: [{ id: 'vraie', name: 'Vraie', startedAt: '2026-09-01T10:00:00Z', entries: [] }],
    exercises: [],
    createdExercises: [],
    exportedAt: '2026-10-05T08:00:00.000Z',
    data: {
      [STORAGE_KEYS.BODYWEIGHT_ENTRIES]: [{ date: '2026-09-01', weight: 70 }],
      [STORAGE_KEYS.XP]: { xp: 300 },
    },
  };
  const merge = (j: Parameters<Parameters<typeof restoreBackup>[2]>[0]) =>
    mergeIntoStorage(j, backup as never, 'kinetic-json');

  it('aperçu : la démo est annoncée, ses pesées ne passent pas pour celles de l’appareil', async () => {
    const s = await inDemo();
    const before = s.snapshot();
    const preview = await previewRestore(s, backup);
    expect(preview.demo).toBe(true);
    expect(preview.lines).toEqual([
      { label: 'Pesées', inBackup: 1, onDevice: 0 },
      { label: 'Profil, niveau et réglages', inBackup: 1, onDevice: 0 },
    ]);
    expect(s.snapshot()).toEqual(before); // rien d'effacé avant la confirmation
    expect((await previewRestore(new InMemoryStorage(), backup)).demo).toBe(false);
  });

  it('la démo part avant, en un seul lot : seules les vraies données restent', async () => {
    const s = await inDemo();
    const lots: string[][] = [];
    const setMany = s.setMany.bind(s);
    const { set, remove } = s;
    s.set = async (key: string) => Promise.reject(new Error(`écriture isolée : ${key}`));
    s.remove = async (key: string) => Promise.reject(new Error(`suppression isolée : ${key}`));
    s.setMany = async (writes) => {
      Object.assign(s, { set, remove });
      await setMany(writes);
      lots.push(writes.map((w) => w.key));
    };
    await restoreBackup(s, backup, merge, DEMO_DAY);
    expect(lots).toHaveLength(1);
    expect((await s.keys()).slice().sort()).toEqual(
      [
        STORAGE_KEYS.BACKUP_RESTORE_UNDO,
        STORAGE_KEYS.BODYWEIGHT_ENTRIES,
        STORAGE_KEYS.SCHEMA_VERSION,
        STORAGE_KEYS.TRAINING_SESSION('vraie'),
        STORAGE_KEYS.XP,
      ].sort(),
    );
    expect(await s.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual([
      { date: '2026-09-01', weight: 70 },
    ]);
    expect(await s.get(STORAGE_KEYS.XP)).toEqual({ xp: 300 }); // pas l'XP fictive
  });

  it('annuler la restauration : l’app redevient vide, la démo ne revient pas', async () => {
    const s = await inDemo();
    await restoreBackup(s, backup, merge, DEMO_DAY);
    await undoLastRestore(s);
    expect(await s.keys()).toEqual([STORAGE_KEYS.SCHEMA_VERSION]);
  });

  it('ce que la personne a saisi pendant la démo est gardé avec la sauvegarde', async () => {
    const s = await inDemo();
    const demo = (await s.get<object[]>(STORAGE_KEYS.BODYWEIGHT_ENTRIES))!;
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [...demo, { date: '2026-09-28', weight: 71 }]);
    await restoreBackup(s, backup, merge, DEMO_DAY);
    expect(await s.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual([
      { date: '2026-09-01', weight: 70 },
      { date: '2026-09-28', weight: 71 },
    ]);
  });

  it('restauration impossible (stockage plein) : la démo est toujours là, entière', async () => {
    const s = await inDemo();
    const before = s.snapshot();
    s.setMany = async () => Promise.reject(new DOMException('quota', 'QuotaExceededError'));
    await expect(restoreBackup(s, backup, merge, DEMO_DAY)).rejects.toThrow('quota');
    // Le retour en arrière (ancienne base, clé par clé) ne touche que ce qui a été écrit.
    expect(await s.get(STORAGE_KEYS.DEMO_MANIFEST)).toEqual(before[STORAGE_KEYS.DEMO_MANIFEST]);
  });
});

describe('sauvegarde : données Apple Santé (raccourci iPhone)', () => {
  it('clés Santé sauvegardées, comptées sous « Données Santé » dans l’aperçu', async () => {
    for (const k of [
      STORAGE_KEYS.HEALTH_DAYS,
      STORAGE_KEYS.HEALTH_SESSION_METRICS,
      STORAGE_KEYS.HEALTH_ACTIVITIES,
      STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS,
    ])
      expect(isBackedUpKey(k), k).toBe(true);
    const s = new InMemoryStorage();
    await s.set(STORAGE_KEYS.HEALTH_DAYS, { '2026-12-07': { steps: 1, at: 'x' } });
    const data = await snapshotStorage(s);
    expect(Object.keys(data)).toEqual([STORAGE_KEYS.HEALTH_DAYS]);
    const preview = await previewRestore(s, {
      sessions: [],
      data: {
        [STORAGE_KEYS.HEALTH_DAYS]: {
          '2026-12-06': { steps: 1, at: 'x' },
          '2026-12-07': { steps: 2, at: 'x' },
        },
        [STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS]: ['2026-12-01'],
      },
    });
    expect(preview.lines).toEqual([{ label: 'Données Santé', inBackup: 3, onDevice: 1 }]);
  });

  it('coach transversal : source de la VFC (hrvBy) et sommeil venu de la montre gardés tels quels', async () => {
    const s = new InMemoryStorage();
    const day = { hrv: 52, hrvBy: 'garmin:52', by: 'garmin', at: 'x' };
    const checkIn = {
      date: '2026-12-07',
      sleep: 'good',
      sleepHours: 7.5,
      sleepFrom: 'montre',
      energy: 4,
      soreness: 'none',
    };
    await s.set(STORAGE_KEYS.HEALTH_DAYS, { '2026-12-07': day });
    await s.set(STORAGE_KEYS.WELLNESS_CHECKINS, { '2026-12-07': checkIn });
    const data = await snapshotStorage(s);
    expect(data[STORAGE_KEYS.HEALTH_DAYS]).toEqual({ '2026-12-07': day });
    expect(data[STORAGE_KEYS.WELLNESS_CHECKINS]).toEqual({ '2026-12-07': checkIn });
  });
});

describe('F5q : fusion intelligente par clé à la restauration', () => {
  it('mensurations : les entrées ajoutées depuis la sauvegarde sont gardées, celles de la sauvegarde ajoutées', async () => {
    const s = new InMemoryStorage();
    await s.set(STORAGE_KEYS.MEASUREMENTS_ENTRIES, [{ id: 'm2', date: '2026-12-01', waist: 82 }]);
    await restoreStorage(s, {
      [STORAGE_KEYS.MEASUREMENTS_ENTRIES]: [{ id: 'm1', date: '2026-10-01', waist: 85 }],
    });
    const ids = (await s.get<Array<{ id: string }>>(STORAGE_KEYS.MEASUREMENTS_ENTRIES))?.map(
      (e) => e.id,
    );
    expect(ids?.sort()).toEqual(['m1', 'm2']);
  });

  it('une pesée corrigée sur l appareil après la sauvegarde garde sa version la plus récente', async () => {
    const s = new InMemoryStorage();
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [
      { date: '2026-10-01', weight: 79.5, updatedAt: '2026-11-02T08:00:00Z' },
    ]);
    await restoreStorage(s, {
      [STORAGE_KEYS.BODYWEIGHT_ENTRIES]: [
        { date: '2026-10-01', weight: 80, updatedAt: '2026-10-01T08:00:00Z' },
      ],
    });
    expect(await s.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual([
      { date: '2026-10-01', weight: 79.5, updatedAt: '2026-11-02T08:00:00Z' },
    ]);
  });

  it('une pesée supprimée sur l appareil après la sauvegarde n est pas ressuscitée', async () => {
    const s = new InMemoryStorage();
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ date: '2026-11-01', weight: 79 }]);
    await s.set(STORAGE_KEYS.ITEM_TOMBSTONES(STORAGE_KEYS.BODYWEIGHT_ENTRIES), {
      '2026-10-01': '2026-11-05T08:00:00Z',
    });
    await restoreStorage(s, {
      [STORAGE_KEYS.BODYWEIGHT_ENTRIES]: [
        { date: '2026-10-01', weight: 80 },
        { date: '2026-09-01', weight: 81 },
      ],
    });
    const dates = (await s.get<Array<{ date: string }>>(STORAGE_KEYS.BODYWEIGHT_ENTRIES))?.map(
      (e) => e.date,
    );
    expect(dates?.sort()).toEqual(['2026-09-01', '2026-11-01']);
  });

  it('valeur simple (réglage) : la sauvegarde l emporte, comme avant', async () => {
    const s = new InMemoryStorage();
    await s.set(STORAGE_KEYS.USER_PROFILE, { version: 1, goal: 'endurance' });
    await restoreStorage(s, { [STORAGE_KEYS.USER_PROFILE]: { version: 1, goal: 'muscle' } });
    expect(await s.get(STORAGE_KEYS.USER_PROFILE)).toEqual({ version: 1, goal: 'muscle' });
  });

  it('clé absente de l appareil : la valeur de la sauvegarde est écrite telle quelle', async () => {
    const s = new InMemoryStorage();
    const entries = [{ date: '2026-10-01', weight: 80 }];
    await restoreStorage(s, { [STORAGE_KEYS.BODYWEIGHT_ENTRIES]: entries });
    expect(await s.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual(entries);
  });
});
