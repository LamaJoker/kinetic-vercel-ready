/**
 * F9q : stockage plein pendant une séance — ce qui occupe l'appareil et nettoyage sans risque.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';
import {
  freeSafeSpace,
  isQuotaError,
  spaceLines,
  spaceReport,
} from '../../apps/web/src/lib/storage-space.js';

afterEach(() => vi.unstubAllGlobals());

const isoDaysAgo = (d: number): string =>
  new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);

describe('isQuotaError', () => {
  it('reconnaît les erreurs de stockage plein, pas les autres', () => {
    expect(isQuotaError(new DOMException('x', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaError({ name: 'Error', message: 'The quota has been exceeded.' })).toBe(true);
    expect(isQuotaError(new Error('database or disk is full'))).toBe(true);
    expect(isQuotaError(new Error('UnknownError'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });
});

describe('spaceReport / spaceLines', () => {
  it('occupation, photos (taille connue) et conseil', async () => {
    vi.stubGlobal('navigator', {
      storage: { estimate: async () => ({ usage: 48 * 1024 * 1024, quota: 50 * 1024 * 1024 }) },
    });
    const storage = new InMemoryStorage();
    await storage.set(STORAGE_KEYS.PROGRESS_PHOTOS, [
      { id: 'a', takenAt: '2026-11-01', sizeBytes: 3 * 1024 * 1024 },
      { id: 'b', takenAt: '2026-11-08', sizeBytes: 2 * 1024 * 1024 },
      { id: 'c', takenAt: '2026-11-15' },
    ]);
    const r = await spaceReport(storage);
    expect(r).toMatchObject({ percent: 96, photoCount: 3, photoBytes: 5 * 1024 * 1024 });
    const lines = spaceLines(r);
    expect(lines[0]).toBe('Kinetic occupe 48,0 Mo sur 50,0 Mo autorisés (96 %).');
    expect(lines[1]).toMatch(/^3 photos de progression \(≈ 5,0 Mo\) : après la séance/);
    expect(lines.at(-1)).toMatch(/Libérer de l’espace sur le téléphone/);
  });

  it('sans estimation ni photo : message générique, pas de ligne photos', async () => {
    vi.stubGlobal('navigator', {});
    const lines = spaceLines(await spaceReport(new InMemoryStorage()));
    expect(lines).toEqual([
      'Le téléphone refuse d’enregistrer de nouvelles données.',
      'Libérer de l’espace sur le téléphone (photos, vidéos, apps) aide aussi.',
    ]);
  });

  it('une photo sans taille connue : compte sans taille', () => {
    const lines = spaceLines({
      usedBytes: null,
      quotaBytes: null,
      percent: null,
      photoCount: 1,
      photoBytes: null,
    });
    expect(lines[1]).toMatch(/^1 photo de progression : après la séance/);
  });
});

describe('freeSafeSpace', () => {
  it('retire seulement les clés journalières de plus de 90 jours', async () => {
    const storage = new InMemoryStorage();
    const old = `${STORAGE_KEYS.XP_EARNED_PREFIX}${isoDaysAgo(120)}`;
    const recent = `${STORAGE_KEYS.XP_EARNED_PREFIX}${isoDaysAgo(3)}`;
    await storage.set(old, 10);
    await storage.set(recent, 10);
    await storage.set(STORAGE_KEYS.TRAINING_SESSIONS, [{ id: 's' }]);
    await storage.set(STORAGE_KEYS.PROGRESS_PHOTOS, [{ id: 'p' }]);
    expect(await freeSafeSpace(storage)).toBe(1);
    expect(await storage.get(old)).toBeNull();
    expect(await storage.get(recent)).toBe(10);
    expect(await storage.get(STORAGE_KEYS.TRAINING_SESSIONS)).toEqual([{ id: 's' }]);
    expect(await storage.get(STORAGE_KEYS.PROGRESS_PHOTOS)).toEqual([{ id: 'p' }]);
  });
});
