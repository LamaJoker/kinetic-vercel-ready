/**
 * Photos de progrès : poses, regroupement pose par pose, dates (EXIF d'un JPEG,
 * date du fichier, jour choisi) et préremplissage d'un ajout depuis la galerie.
 */
import { describe, it, expect } from 'vitest';
import {
  NO_POSE,
  PHOTO_POSES,
  byTakenAt,
  defaultComparePair,
  defaultComparePose,
  nearestWeight,
  nextPose,
  photoDay,
  photoDayIssue,
  photoTakenAt,
  photoTakenAtSource,
  photosOfPose,
  poseKey,
  poseLabel,
  posesWithPhotos,
  readExifDate,
  suggestPoses,
  takenAtForDay,
} from '@kinetic/core';

// ─── JPEG de test ───────────────────────────────────────────────────────────

interface Tag {
  tag: number;
  type: number;
  count: number;
  /** Valeur inline (LONG) ou chaîne ASCII placée hors de l'entrée. */
  value: number | string;
}

/** TIFF (IFD0 + IFD Exif) dans l'ordre d'octets demandé. */
function tiff(le: boolean, ifd0: Tag[], exif: Tag[] | null): Uint8Array {
  const buf = new Uint8Array(512);
  const v = new DataView(buf.buffer);
  buf.set(le ? [0x49, 0x49] : [0x4d, 0x4d], 0);
  v.setUint16(2, 42, le);
  v.setUint32(4, 8, le);
  let data = 300; // zone des valeurs longues
  const writeIfd = (at: number, tags: Tag[]): number => {
    v.setUint16(at, tags.length, le);
    tags.forEach((t, i) => {
      const e = at + 2 + i * 12;
      v.setUint16(e, t.tag, le);
      v.setUint16(e + 2, t.type, le);
      v.setUint32(e + 4, t.count, le);
      if (typeof t.value === 'number') v.setUint32(e + 8, t.value, le);
      else if (t.count <= 4) {
        for (let k = 0; k < t.value.length; k++) buf[e + 8 + k] = t.value.charCodeAt(k);
      } else {
        v.setUint32(e + 8, data, le);
        for (let k = 0; k < t.value.length; k++) buf[data + k] = t.value.charCodeAt(k);
        data += t.count + 2;
      }
    });
    v.setUint32(at + 2 + tags.length * 12, 0, le);
    return at + 2 + tags.length * 12 + 4;
  };
  const exifAt = 8 + 2 + (ifd0.length + (exif ? 1 : 0)) * 12 + 4;
  writeIfd(8, exif ? [...ifd0, { tag: 0x8769, type: 4, count: 1, value: exifAt }] : ifd0);
  if (exif) writeIfd(exifAt, exif);
  return buf;
}

const ascii = (tag: number, s: string): Tag => ({ tag, type: 2, count: s.length + 1, value: s });

/** SOI + APP0 (JFIF) + APP1 (Exif) + SOS + données. */
function jpeg(t: Uint8Array | null, { app0 = true } = {}): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  if (app0) parts.push(0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46);
  if (t) {
    const len = 2 + 6 + t.length;
    parts.push(0xff, 0xe1, len >> 8, len & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0, ...t);
  }
  parts.push(0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9);
  return new Uint8Array(parts);
}

describe('readExifDate', () => {
  it('lit DateTimeOriginal (big endian, « MM »)', () => {
    const bytes = jpeg(tiff(false, [], [ascii(0x9003, '2026:03:14 09:30:05')]));
    expect(readExifDate(bytes)).toEqual({
      local: '2026-03-14T09:30:05',
      parts: [2026, 3, 14, 9, 30, 5],
    });
  });

  it('lit DateTimeOriginal (little endian, « II ») et son décalage horaire', () => {
    const bytes = jpeg(
      tiff(
        true,
        [ascii(0x0132, '2020:01:01 00:00:00')],
        [ascii(0x9003, '2025:07:01 18:45:00'), ascii(0x9011, '+02:00')],
      ),
    );
    expect(readExifDate(bytes)).toMatchObject({ local: '2025-07-01T18:45:00', offset: '+02:00' });
  });

  it('se replie sur DateTimeDigitized puis sur la DateTime de l’image', () => {
    const digitized = jpeg(tiff(false, [], [ascii(0x9004, '2024:12:31 23:59:59')]));
    expect(readExifDate(digitized)?.local).toBe('2024-12-31T23:59:59');
    const ifd0 = jpeg(tiff(true, [ascii(0x0132, '2023:05:06 07:08:09')], null), { app0: false });
    expect(readExifDate(ifd0)?.local).toBe('2023-05-06T07:08:09');
  });

  it('ignore un décalage invalide et une date vide ou hors bornes', () => {
    const badOffset = jpeg(
      tiff(false, [], [ascii(0x9003, '2025:07:01 18:45:00'), ascii(0x9011, 'n/a')]),
    );
    expect(readExifDate(badOffset)?.offset).toBeUndefined();
    expect(readExifDate(jpeg(tiff(false, [], [ascii(0x9003, '0000:00:00 00:00:00')])))).toBe(null);
    expect(readExifDate(jpeg(tiff(false, [], [ascii(0x9003, '2025:13:01 10:00:00')])))).toBe(null);
    // Mauvais type (LONG au lieu d'ASCII) : ignoré
    expect(
      readExifDate(jpeg(tiff(false, [], [{ tag: 0x9003, type: 4, count: 1, value: 7 }]))),
    ).toBe(null);
  });

  it('JPEG sans EXIF, PNG, vide : null', () => {
    expect(readExifDate(jpeg(null))).toBe(null);
    expect(readExifDate(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe(null);
    expect(readExifDate(new Uint8Array())).toBe(null);
  });

  it('données tronquées ou corrompues : null, jamais d’exception', () => {
    const good = jpeg(tiff(false, [], [ascii(0x9003, '2026:03:14 09:30:05')]));
    for (let n = 0; n < good.length; n += 7) {
      expect(() => readExifDate(good.slice(0, n))).not.toThrow();
    }
    // Ordre d'octets inconnu, mauvais nombre magique, segment de longueur nulle
    const badOrder = good.slice();
    badOrder[20] = 0x41;
    expect(readExifDate(badOrder)).toBe(null);
    const badMagic = good.slice();
    badMagic[23] = 0x00;
    expect(readExifDate(badMagic)).toBe(null);
    expect(readExifDate(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x00]))).toBe(null);
    expect(readExifDate(new Uint8Array([0xff, 0xd8, 0x12, 0x34, 0x00, 0x00]))).toBe(null);
    // Octets aléatoires derrière un SOI
    let seed = 7;
    for (let k = 0; k < 200; k++) {
      const junk = new Uint8Array(64).map(() => (seed = (seed * 1103515245 + 12345) & 0xff));
      junk.set([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x30, 0x45, 0x78, 0x69, 0x66, 0, 0], 0);
      expect(() => readExifDate(junk)).not.toThrow();
    }
  });

  it('octets de remplissage (0xFF) entre segments et vue décalée dans un tampon', () => {
    const t = tiff(false, [], [ascii(0x9003, '2026:01:02 03:04:05')]);
    const base = jpeg(t, { app0: false });
    const padded = new Uint8Array([0xff, 0xd8, 0xff, ...base.slice(2)]);
    expect(readExifDate(padded)?.local).toBe('2026-01-02T03:04:05');
    const big = new Uint8Array(base.length + 10);
    big.set(base, 10);
    expect(readExifDate(big.subarray(10))?.local).toBe('2026-01-02T03:04:05');
  });
});

describe('poses', () => {
  it('libellés, ancienne valeur « side », photos sans type', () => {
    expect(PHOTO_POSES.map((p) => p.key)).toEqual([
      'front',
      'left',
      'right',
      'back',
      'front-flex',
      'back-flex',
    ]);
    expect(poseLabel('front')).toBe('Face');
    expect(poseLabel('side')).toBe('Profil');
    expect(poseLabel('back-flex')).toBe('Dos contracté');
    expect(poseLabel(undefined)).toBe('Sans type');
    expect(poseKey('inconnue')).toBe(NO_POSE);
    expect(poseKey(NO_POSE)).toBe(NO_POSE);
    expect(poseKey(42)).toBe(NO_POSE);
  });

  it('pose suivante logique', () => {
    expect(nextPose('front')).toBe('left');
    expect(nextPose('right')).toBe('back');
    expect(nextPose('back')).toBe('front'); // tour de base : jamais vers une pose contractée
    expect(nextPose('front-flex')).toBe('back-flex');
    expect(nextPose('back-flex')).toBe('front-flex');
    expect(nextPose('side')).toBe('back');
    expect(nextPose(undefined)).toBe('front');
  });

  it('clés héritées d’Object.prototype : pas des poses', () => {
    for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(poseKey(k)).toBe(NO_POSE);
      expect(poseLabel(k)).toBe('Sans type');
    }
  });

  it('suggestPoses : un lot daté par repli (sans EXIF) garde la pose choisie', () => {
    const day = '2026-12-02';
    const twelve = Array.from({ length: 12 }, () => day);
    expect(
      suggestPoses(
        'front',
        twelve,
        twelve.map(() => false),
      ),
    ).toEqual(twelve.map(() => 'front'));
    // Séance datée par l'EXIF : tour de base, sans passer aux poses contractées
    expect(suggestPoses('front', twelve.slice(0, 5), [true, true, true, true, true])).toEqual([
      'front',
      'left',
      'right',
      'back',
      'front',
    ]);
    // Une date de repli au milieu coupe l'enchaînement
    expect(suggestPoses('back', [day, day, day], [true, false, true])).toEqual([
      'back',
      'back',
      'back',
    ]);
  });

  it('suggestPoses : même jour → pose suivante, autre jour → première pose', () => {
    expect(suggestPoses('front', ['2026-03-14', '2026-03-14', '2026-03-14'])).toEqual([
      'front',
      'left',
      'right',
    ]);
    expect(suggestPoses('back', ['2025-01-01', '2025-02-01', '2025-03-01'])).toEqual([
      'back',
      'back',
      'back',
    ]);
    expect(suggestPoses(undefined, ['2025-01-01'])).toEqual(['front']);
    expect(suggestPoses('front', [])).toEqual([]);
  });

  const photos = [
    { id: 'a', takenAt: '2026-01-01T08:00:00Z', label: 'front' },
    { id: 'b', takenAt: '2026-01-01T08:01:00Z', label: 'side' },
    { id: 'c', takenAt: '2026-03-01T08:00:00Z', label: 'front' },
    { id: 'd', takenAt: '2025-12-01T08:00:00Z' },
    { id: 'e', takenAt: '2026-02-01T08:00:00Z', label: 'front' },
  ];

  it('regroupe pose par pose, triées par date de prise de vue', () => {
    expect(posesWithPhotos(photos)).toEqual(['front', 'side', NO_POSE]);
    expect(photosOfPose(photos, 'front').map((p) => p.id)).toEqual(['a', 'e', 'c']);
    expect(photosOfPose(photos, NO_POSE).map((p) => p.id)).toEqual(['d']);
    expect(byTakenAt(photos).map((p) => p.id)).toEqual(['d', 'a', 'b', 'e', 'c']);
  });

  it('pose comparée par défaut et paire pose par pose', () => {
    expect(defaultComparePose(photos)).toBe('front');
    expect(defaultComparePair(photos, 'front')).toEqual({ beforeId: 'a', afterId: 'c' });
    expect(defaultComparePair(photos, 'side')).toBe(null);
    expect(defaultComparePair(photos, 'left')).toBe(null);
    // Dernière photo d'une pose isolée : la plus fournie
    const lastAlone = [...photos, { id: 'f', takenAt: '2026-04-01T00:00:00Z', label: 'back' }];
    expect(defaultComparePose(lastAlone)).toBe('front');
    // Aucune pose à deux photos
    expect(defaultComparePose([photos[0]!, photos[1]!])).toBe(null);
    expect(defaultComparePose([])).toBe(null);
    // Photos sans type comparables entre elles
    const untyped = [
      { id: 'x', takenAt: '2025-01-01T00:00:00Z' },
      { id: 'y', takenAt: '2025-06-01T00:00:00Z', label: 'autre' },
    ];
    expect(defaultComparePair(untyped, NO_POSE)).toEqual({ beforeId: 'x', afterId: 'y' });
  });
});

describe('dates des photos', () => {
  const now = new Date(2026, 11, 2, 15, 0, 0);

  it('EXIF (heure locale ou avec décalage), sinon date du fichier, sinon maintenant', () => {
    const exif = readExifDate(jpeg(tiff(false, [], [ascii(0x9003, '2026:03:14 09:30:05')])));
    expect(photoTakenAt(exif, undefined, now)).toBe(new Date(2026, 2, 14, 9, 30, 5).toISOString());
    expect(
      photoTakenAt(
        { local: '2025-07-01T18:45:00', offset: '+02:00', parts: [2025, 7, 1, 18, 45, 0] },
        undefined,
        now,
      ),
    ).toBe('2025-07-01T16:45:00.000Z');
    const file = new Date(2026, 5, 1, 10).getTime();
    expect(photoTakenAt(null, file, now)).toBe(new Date(file).toISOString());
    expect(photoTakenAt(null, 0, now)).toBe(now.toISOString());
    expect(photoTakenAt(null, undefined, now)).toBe(now.toISOString());
  });

  it('date EXIF antérieure à 2000 (horloge jamais réglée) : ignorée, comme absente', () => {
    const old = { local: '1980-01-01T00:00:00', parts: [1980, 1, 1, 0, 0, 0] } as const;
    const file = new Date(2026, 5, 1, 10).getTime();
    expect(photoTakenAtSource({ ...old, parts: [...old.parts] }, file, now)).toEqual({
      takenAt: new Date(file).toISOString(),
      exif: false,
    });
    expect(photoTakenAt({ ...old, parts: [...old.parts] }, undefined, now)).toBe(now.toISOString());
    expect(photoTakenAt(null, new Date(1999, 11, 31).getTime(), now)).toBe(now.toISOString());
    const ok = { local: '2026-03-14T09:30:00', parts: [2026, 3, 14, 9, 30, 0] } as const;
    expect(photoTakenAtSource({ ...ok, parts: [...ok.parts] }, file, now).exif).toBe(true);
    expect(photoTakenAtSource(null, file, now).exif).toBe(false);
  });

  it('jamais dans le futur', () => {
    const future = { local: '2030-01-01T00:00:00', parts: [2030, 1, 1, 0, 0, 0] } as const;
    expect(photoTakenAt({ ...future, parts: [...future.parts] }, undefined, now)).toBe(
      now.toISOString(),
    );
    expect(photoTakenAt(null, now.getTime() + 86_400_000, now)).toBe(now.toISOString());
    expect(photoDayIssue('2026-12-03', '2026-12-02')).toBe(
      'La date ne peut pas être dans le futur.',
    );
    expect(photoDayIssue('2026-02-30', '2026-12-02')).toBe('Choisis une date valide.');
    expect(photoDayIssue('', '2026-12-02')).toBe('Choisis une date valide.');
    expect(photoDayIssue('2026-03-14', '2026-12-02')).toBe(null);
  });

  it('jour local d’une date, instant gardé si le jour ne change pas, sinon midi', () => {
    const iso = new Date(2026, 2, 14, 9, 30).toISOString();
    expect(photoDay(iso)).toBe('2026-03-14');
    expect(photoDay('pas une date')).toBe('');
    expect(takenAtForDay('2026-03-14', iso)).toBe(iso);
    expect(takenAtForDay('2026-03-10', iso)).toBe(new Date(2026, 2, 10, 12).toISOString());
    expect(takenAtForDay('n/a', iso)).toBe(iso);
  });

  it('poids prérempli : pesée la plus proche (7 jours au plus)', () => {
    const w = [
      { date: '2026-03-01', weight: 82 },
      { date: '2026-03-12', weight: 81.4 },
    ];
    expect(nearestWeight(w, '2026-03-14', 7)).toBe(81.4);
    expect(nearestWeight(w, '2026-04-14', 7)).toBe(null);
  });
});
