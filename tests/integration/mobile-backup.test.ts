/**
 * Mobile — sauvegarde complète puis restauration, aller-retour sans perte.
 *
 * Code réel : `buildFullBackup` (sauvegarde automatique de l'app native, identique à
 * l'export JSON), `parseKineticJson`, `previewRestore` / `restoreBackup` /
 * `undoLastRestore` (lib/backup.ts, audit F5/F6) et `mergeIntoStorage`, sur la
 * SyncedStorage d'un téléphone réinstallé (IndexedDB en mémoire), puis synchro.
 */
import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS, type StoragePort } from '@kinetic/core';
import { buildFullBackup } from '../../apps/web/src/lib/auto-backup';
import {
  lastRestoreUndo,
  previewRestore,
  restoreBackup,
  snapshotStorage,
  undoLastRestore,
} from '../../apps/web/src/lib/backup';
import { mergeIntoStorage, parseKineticJson } from '../../apps/web/src/lib/training/import';
import {
  loadCustomExercises,
  loadSessions,
  saveCustomExercises,
  saveSession,
  saveTemplates,
} from '../../apps/web/src/lib/training/storage';
import { writeActiveSession } from '../../apps/web/src/lib/training/active-session';
import { runMigrationsIfNeeded } from '../../apps/web/src/lib/migrations';
import type { Exercise } from '../../apps/web/src/lib/training/types';
import { FakeSyncServer, cloudSessions, phoneOf, workout } from '../support/phone';

const ALICE = 'user-alice';

const custom: Exercise = {
  id: 'custom-landmine',
  name: 'Landmine press',
  custom: true,
} as unknown as Exercise;

async function fillDevice(s: StoragePort): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const w = workout(`w${i}`, `Séance ${i}`, 5 + i, 18 + i);
    w.entries[0]!.exerciseId = i === 4 ? custom.id : 'squat';
    await saveSession(s, w);
  }
  await saveCustomExercises(s, [custom]);
  await saveTemplates(s, [
    { id: 't1', name: 'Push', createdAt: '2026-11-01T00:00:00.000Z', exercises: [] },
  ]);
  await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [
    { date: '2026-11-18', weight: 80.4, bodyFatPct: null, note: null },
    { date: '2026-11-22', weight: 80.1, bodyFatPct: 16, note: 'matin' },
  ]);
  await s.set(STORAGE_KEYS.MEASUREMENTS_ENTRIES, [{ id: 'm1', date: '2026-11-20', waist: 84 }]);
  await s.set(STORAGE_KEYS.NUTRITION_LOG('2026-11-24'), [
    { id: 'meal-1', mealName: 'Déjeuner', loggedAt: '2026-11-24T12:00:00.000Z', items: [] },
  ]);
  await s.set(STORAGE_KEYS.USER_PROFILE, { name: 'Alice', goal: 'force' });
  await s.set(STORAGE_KEYS.XP, { xp: 4200 });
  // État propre à l'appareil : ne doit pas voyager dans la sauvegarde.
  await runMigrationsIfNeeded(s);
  await s.set(STORAGE_KEYS.PENDING_TASK_MUTATION, { taskId: 'water', xp: 10 });
  await writeActiveSession(s, {
    v: 1,
    session: { id: 'live', name: 'En cours', startedAt: '2026-11-25T09:00:00.000Z', entries: [] },
    restEndsAtMs: 0,
    restTotalSec: 90,
    restPresetSec: 90,
    activeExerciseId: null,
    savedAtMs: 0,
  });
}

describe('Mobile — sauvegarde complète et restauration', () => {
  it('aller-retour sur un téléphone réinstallé : toutes les données reviennent, sans état propre à l appareil, puis partent au cloud', async () => {
    const server = new FakeSyncServer();
    // Téléphone d'origine : compte sans synchro réussie (sauvegarde = seule copie).
    const source = await phoneOf(server, ALICE);
    source.offline();
    await fillDevice(source.storage);
    const file = await buildFullBackup(source.storage);
    const expectedData = await snapshotStorage(source.storage);
    const expectedSessions = await loadSessions(source.storage);
    source.dispose();

    const bundle = parseKineticJson(file);
    expect(bundle.sessions).toHaveLength(5);
    expect(bundle.data?.[STORAGE_KEYS.SCHEMA_VERSION]).toBeUndefined();
    expect(bundle.data?.[STORAGE_KEYS.PENDING_TASK_MUTATION]).toBeUndefined();
    expect(bundle.data?.[STORAGE_KEYS.TRAINING_ACTIVE_SESSION]).toBeUndefined();

    // Nouveau téléphone (le cloud ne connaît rien : l'ancien n'avait jamais synchronisé).
    const target = await phoneOf(server, ALICE);
    const s = target.storage;
    const preview = await previewRestore(s, bundle);
    expect(preview.sessions).toBe(5);
    expect(preview.tooNew).toBe(false);
    await restoreBackup(s, bundle, (j) => mergeIntoStorage(j, bundle, 'kinetic-json'));

    expect(await snapshotStorage(s)).toEqual(expectedData);
    expect(await loadSessions(s)).toEqual(expectedSessions);
    expect((await loadCustomExercises(s)).map((e) => e.id)).toContain(custom.id);
    expect(await s.get(STORAGE_KEYS.PENDING_TASK_MUTATION)).toBeNull();
    expect(await s.get(STORAGE_KEYS.TRAINING_ACTIVE_SESSION)).toBeNull();

    await s.sync({ ignoreBackoff: true });
    expect(Object.keys(cloudSessions(server, ALICE)).sort()).toEqual([
      'w0',
      'w1',
      'w2',
      'w3',
      'w4',
    ]);
    expect(server.live(ALICE)[STORAGE_KEYS.BODYWEIGHT_ENTRIES]).toEqual(
      expectedData[STORAGE_KEYS.BODYWEIGHT_ENTRIES],
    );
    // La copie de secours de la restauration reste sur l'appareil.
    expect(server.live(ALICE)[STORAGE_KEYS.BACKUP_RESTORE_UNDO]).toBeUndefined();
    target.dispose();
  });

  it('un an de repas notés : restaurer sa sauvegarde sur le même téléphone marche, et ne renvoie pas tout au cloud', async () => {
    const server = new FakeSyncServer();
    const phone = await phoneOf(server, ALICE);
    phone.offline();
    const s = phone.storage;
    const day = (i: number) => new Date(Date.UTC(2025, 10, 1 + i)).toISOString().slice(0, 10);
    // 12 aliments par jour : ≈ 3 Ko, soit plus de 1 Mo sur l'année (limite d'une valeur).
    const items = Array.from({ length: 12 }, (_, i) => ({
      id: `aliment-${i}`,
      name: 'Fromage blanc nature 3,2 % de matière grasse',
      grams: 150,
      kcal: 113,
      proteinG: 11.7,
      carbsG: 5.4,
      fatG: 4.8,
      fiberG: 0,
      per100: { kcal: 75, proteinG: 7.8, carbsG: 3.6, fatG: 3.2 },
      meal: 'collation',
      loggedAt: '2025-11-01T16:00:00.000Z',
    }));
    const year = Array.from({ length: 400 }, (_, i) => day(i));
    await s.setMany(year.map((d) => ({ key: STORAGE_KEYS.NUTRITION_LOG(d), value: items })));
    await saveSession(s, workout('w1', 'Push', 5, 20));
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ date: '2026-11-01', weight: 80 }]);
    const bundle = parseKineticJson(await buildFullBackup(s));

    // Une pesée de plus, un repas effacé : seules ces clés sont à écrire.
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ date: '2026-11-20', weight: 79 }]);
    await s.remove(STORAGE_KEYS.NUTRITION_LOG(day(3)));
    const before = await snapshotStorage(s);
    await restoreBackup(s, bundle, (j) => mergeIntoStorage(j, bundle, 'kinetic-json'));

    expect(await s.get(STORAGE_KEYS.NUTRITION_LOG(day(3)))).toEqual(items);
    expect(await s.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toHaveLength(2);
    expect((await lastRestoreUndo(s))?.keys).toBe(2);
    await undoLastRestore(s);
    expect(await snapshotStorage(s)).toEqual(before);
    phone.dispose();
  });

  it('app tuée ou téléphone plein au milieu de la restauration : au lancement suivant, tout est comme avant', async () => {
    const server = new FakeSyncServer();
    const source = await phoneOf(server, 'user-source');
    await fillDevice(source.storage);
    const bundle = parseKineticJson(await buildFullBackup(source.storage));
    source.dispose();

    const phone = await phoneOf(server, ALICE);
    await saveSession(phone.storage, workout('ici', 'Déjà là', 5, 1));
    await phone.storage.flushPendingWrites();
    const before = await snapshotStorage(phone.storage);
    const restore = (s: StoragePort) =>
      restoreBackup(s, bundle, (j) => mergeIntoStorage(j, bundle, 'kinetic-json'));

    // À la troisième séance, plus aucune écriture n'aboutit, retour arrière compris.
    let dead = false;
    let armed = true;
    phone.fake.failNext(
      (op) => {
        if (op.kind === 'put' && String(op.key).endsWith(':w2')) dead = armed;
        return dead && (op.kind === 'put' || op.kind === 'delete');
      },
      'QuotaExceededError',
      Infinity,
    );
    await expect(restore(phone.storage)).rejects.toThrow();
    expect(dead).toBe(true);
    phone.kill();
    dead = armed = false;

    const s = await phone.boot();
    expect((await loadSessions(s)).map((x) => x.id)).toEqual(['ici']);
    expect(await snapshotStorage(s)).toEqual(before);
    await s.flushPendingWrites();
    expect(Object.keys(cloudSessions(server, ALICE))).toEqual(['ici']);

    await restore(s);
    const ids = (await loadSessions(s)).map((x) => x.id).sort();
    expect(ids).toEqual(['ici', 'w0', 'w1', 'w2', 'w3', 'w4']);
    phone.dispose();
  });

  it('restauration d une vieille sauvegarde par erreur : « Annuler » remet exactement l état d avant (séances et pesées comprises)', async () => {
    const server = new FakeSyncServer();
    const phone = await phoneOf(server, ALICE);
    const s = phone.storage;
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ date: '2026-10-01', weight: 82 }]);
    await saveSession(s, workout('old', 'Ancienne', 5, 1));
    const oldBackup = parseKineticJson(await buildFullBackup(s));

    // Un mois plus tard : nouvelles pesées et séances.
    await s.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [
      { date: '2026-10-01', weight: 82 },
      { date: '2026-11-01', weight: 80 },
    ]);
    await saveSession(s, workout('recent', 'Récente', 5, 24));
    await s.flushPendingWrites();
    const before = await snapshotStorage(s);
    const sessionsBefore = await loadSessions(s);

    const preview = await previewRestore(s, oldBackup);
    expect(preview.lines).toContainEqual({ label: 'Pesées', inBackup: 1, onDevice: 2 });
    await restoreBackup(s, oldBackup, (j) => mergeIntoStorage(j, oldBackup, 'kinetic-json'));
    // F5q : la pesée du 1er novembre, notée après la sauvegarde, est gardée (fusion par clé).
    expect(await s.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual([
      { date: '2026-10-01', weight: 82 },
      { date: '2026-11-01', weight: 80 },
    ]);
    // Les séances ne sont jamais retirées par une restauration (seulement ajoutées).
    expect(Object.keys(cloudSessions(server, ALICE)).sort()).toEqual(['old', 'recent']);

    await undoLastRestore(s);
    expect(await snapshotStorage(s)).toEqual(before);
    expect(await loadSessions(s)).toEqual(sessionsBefore);
    await s.sync({ ignoreBackoff: true });
    expect(server.live(ALICE)[STORAGE_KEYS.BODYWEIGHT_ENTRIES]).toEqual(
      before[STORAGE_KEYS.BODYWEIGHT_ENTRIES],
    );
    phone.dispose();
  });
});
