/**
 * lib/photos : modification (pose, date, poids) des photos, anciennes photos de
 * Mensurations (pose écrite à côté, image laissée en place), formats acceptés et
 * lecture de la date EXIF d'un fichier.
 */
import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, type StoragePort } from '@kinetic/core';
import {
  deleteLegacyPhoto,
  isHeic,
  isImageFile,
  loadLegacyPhotos,
  loadPhotos,
  readPhotoExifDate,
  savePhotos,
  updateLegacyPhoto,
  updatePhoto,
} from '../../apps/web/src/lib/photos';

function memoryStorage(init: Array<[string, unknown]> = []) {
  const map = new Map<string, unknown>(init);
  const storage = {
    get: vi.fn(async (k: string) => (map.has(k) ? map.get(k) : null)),
    set: vi.fn(async (k: string, v: unknown) => void map.set(k, v)),
    remove: vi.fn(async (k: string) => void map.delete(k)),
    keys: vi.fn(async () => [...map.keys()]),
    clear: vi.fn(async () => map.clear()),
  };
  return { map, storage: storage as unknown as StoragePort };
}

const NOW = '2026-12-02T10:00:00.000Z';
const IMG = 'data:image/jpeg;base64,/9j/AA==';

describe('updatePhoto', () => {
  it('change pose, date et poids, horodate la modification, garde le reste', async () => {
    const { storage } = memoryStorage();
    await savePhotos(storage, [
      { id: 'a', takenAt: '2026-01-01T08:00:00Z', label: 'side', bodyweightKg: 80, sizeBytes: 9 },
      { id: 'b', takenAt: '2026-02-01T08:00:00Z' },
    ]);
    const next = await updatePhoto(
      storage,
      'a',
      { label: 'left', takenAt: '2025-12-24T11:00:00.000Z', bodyweightKg: null },
      NOW,
    );
    expect(next?.[0]).toEqual({
      id: 'a',
      takenAt: '2025-12-24T11:00:00.000Z',
      label: 'left',
      sizeBytes: 9,
      updatedAt: NOW,
    });
    expect(next?.[1]).toEqual({ id: 'b', takenAt: '2026-02-01T08:00:00Z' });
    expect(await loadPhotos(storage)).toEqual(next);

    const withKg = await updatePhoto(
      storage,
      'b',
      { label: 'front', takenAt: '2026-02-01T08:00:00Z', bodyweightKg: 79.5 },
      NOW,
    );
    expect(withKg?.[1]!.bodyweightKg).toBe(79.5);
  });

  it('photo disparue (supprimée sur un autre appareil) : null, rien d’écrit', async () => {
    const { storage } = memoryStorage();
    await savePhotos(storage, [{ id: 'a', takenAt: '2026-01-01T08:00:00Z' }]);
    storage.set = vi.fn();
    expect(
      await updatePhoto(storage, 'ghost', { label: 'front', takenAt: NOW, bodyweightKg: null }),
    ).toBe(null);
    expect(storage.set).not.toHaveBeenCalled();
  });
});

describe('anciennes photos de Mensurations', () => {
  const legacy = [
    { id: 'inline', date: '2025-05-01', takenAt: '2025-05-01T09:00:00Z', base64: IMG, note: 'n' },
    { id: 'keyed', date: '2025-06-01', takenAt: '2025-06-01T09:00:00Z' },
    { id: 'dayonly', date: '2025-07-01', takenAt: 'n/a' },
    { id: 'nodate' },
    null,
  ];

  it('lues au format de la page, image inline ou dans sa clé, sans réécriture', async () => {
    const { storage } = memoryStorage([
      [STORAGE_KEYS.MEASUREMENTS_PHOTOS, legacy],
      [STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('keyed'), { base64: IMG }],
    ]);
    const out = await loadLegacyPhotos(storage);
    expect(out.map((o) => o.entry)).toEqual([
      { id: 'inline', takenAt: '2025-05-01T09:00:00Z', legacy: true },
      { id: 'keyed', takenAt: '2025-06-01T09:00:00Z', legacy: true },
      { id: 'dayonly', takenAt: '2025-07-01T12:00:00.000Z', legacy: true },
    ]);
    expect(out.map((o) => o.url)).toEqual([IMG, IMG, '']);
    expect(storage.set).not.toHaveBeenCalled();
    // Rien de stocké
    expect(await loadLegacyPhotos(memoryStorage().storage)).toEqual([]);
  });

  it('modifier : pose, date et poids écrits dans l’entrée, image et autres champs intacts', async () => {
    const { storage, map } = memoryStorage([[STORAGE_KEYS.MEASUREMENTS_PHOTOS, legacy]]);
    const takenAt = new Date(2025, 4, 3, 12).toISOString();
    expect(
      await updateLegacyPhoto(
        storage,
        'inline',
        { label: 'front', takenAt, bodyweightKg: 81 },
        NOW,
      ),
    ).toBe(true);
    const saved = map.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS) as Array<Record<string, unknown>>;
    expect(saved[0]).toEqual({
      id: 'inline',
      date: '2025-05-03',
      takenAt,
      base64: IMG,
      note: 'n',
      label: 'front',
      bodyweightKg: 81,
      updatedAt: NOW,
    });
    expect(saved.slice(1)).toEqual(legacy.slice(1));
    // Relue avec sa pose et son poids
    const again = await loadLegacyPhotos(storage);
    expect(again[0]!.entry).toEqual({
      id: 'inline',
      takenAt,
      label: 'front',
      bodyweightKg: 81,
      legacy: true,
    });
    // Id inconnu : rien d'écrit
    storage.set = vi.fn();
    expect(
      await updateLegacyPhoto(storage, 'ghost', { label: 'back', takenAt, bodyweightKg: null }),
    ).toBe(false);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('supprimer : image séparée effacée, image inline partie avec son entrée', async () => {
    const { storage, map } = memoryStorage([
      [STORAGE_KEYS.MEASUREMENTS_PHOTOS, legacy],
      [STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('keyed'), { base64: IMG }],
    ]);
    await deleteLegacyPhoto(storage, 'keyed');
    expect(map.has(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('keyed'))).toBe(false);
    await deleteLegacyPhoto(storage, 'inline');
    expect(storage.remove).toHaveBeenCalledTimes(1);
    const ids = (map.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS) as Array<{ id: string } | null>).map(
      (m) => m?.id,
    );
    expect(ids).toEqual(['dayonly', 'nodate', undefined]);
    await deleteLegacyPhoto(storage, 'ghost');
    await deleteLegacyPhoto(memoryStorage().storage, 'x');
  });
});

describe('formats et date EXIF', () => {
  it('HEIC reconnu par son type ou son nom ; images seulement', () => {
    expect(isHeic({ type: 'image/heic', name: 'a' })).toBe(true);
    expect(isHeic({ type: '', name: 'IMG_0001.HEIC' })).toBe(true);
    expect(isHeic({ type: 'image/jpeg', name: 'a.jpg' })).toBe(false);
    expect(isImageFile({ type: 'image/png', name: 'a.png' })).toBe(true);
    expect(isImageFile({ type: '', name: 'b.heif' })).toBe(true);
    expect(isImageFile({ type: 'application/pdf', name: 'c.pdf' })).toBe(false);
  });

  const exifJpeg = (): Uint8Array<ArrayBuffer> => {
    const tiff = new Uint8Array(64);
    const v = new DataView(tiff.buffer);
    tiff.set([0x4d, 0x4d], 0);
    v.setUint16(2, 42);
    v.setUint32(4, 8);
    v.setUint16(8, 1);
    v.setUint16(10, 0x8769);
    v.setUint16(12, 4);
    v.setUint32(14, 1);
    v.setUint32(18, 26);
    v.setUint16(26, 1);
    v.setUint16(28, 0x9003);
    v.setUint16(30, 2);
    v.setUint32(32, 20);
    v.setUint32(36, 44);
    const s = '2026:03:14 09:30:05';
    for (let i = 0; i < s.length; i++) tiff[44 + i] = s.charCodeAt(i);
    const len = 2 + 6 + tiff.length;
    return new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe1,
      len >> 8,
      len & 0xff,
      0x45,
      0x78,
      0x69,
      0x66,
      0,
      0,
      ...tiff,
      0xff,
      0xd9,
    ]);
  };

  it('lit la date EXIF du début du fichier ; null sans EXIF ou en cas d’erreur', async () => {
    const blob = new Blob([exifJpeg()], { type: 'image/jpeg' });
    expect((await readPhotoExifDate(blob))?.local).toBe('2026-03-14T09:30:05');
    expect(await readPhotoExifDate(new Blob([new Uint8Array([1, 2, 3])]))).toBe(null);
    const broken = { slice: () => ({ arrayBuffer: () => Promise.reject(new Error('io')) }) };
    expect(await readPhotoExifDate(broken as unknown as Blob)).toBe(null);
  });

  it('repli FileReader quand Blob.arrayBuffer manque (vieux WebView)', async () => {
    const bytes = exifJpeg();
    (globalThis as Record<string, unknown>).FileReader = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      result: ArrayBuffer | null = null;
      readAsArrayBuffer() {
        this.result = bytes.buffer.slice(0) as ArrayBuffer;
        queueMicrotask(() => this.onload?.());
      }
    };
    try {
      const old = { slice: () => ({}) } as unknown as Blob;
      expect((await readPhotoExifDate(old))?.local).toBe('2026-03-14T09:30:05');
    } finally {
      delete (globalThis as Record<string, unknown>).FileReader;
    }
  });
});
