/**
 * Feuille « Photo de profil » (components/avatar-sheet.ts) : choisir, cadrer, enregistrer,
 * changer, retirer. Le décodage et le dessin sont ceux du navigateur (tests/e2e/avatar.spec.ts) ;
 * ici, ce qui est écrit, ce qui est dit, et la réponse aux doigts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const kv = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (key: string) => kv.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => void kv.set(key, value)),
};
const loadProfile = vi.fn(async () => undefined);
const said = vi.fn();
const failed = vi.fn();
const openPicture = vi.fn();
const cropPicture = vi.fn((..._: unknown[]) => JPEG);

vi.mock('alpinejs', () => ({ default: { store: () => ({ loadProfile }) } }));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: async () => ({ storage }) }));
vi.mock('../../apps/web/src/lib/haptics.js', () => ({ hapticSuccess: vi.fn() }));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: (...a: unknown[]) => said(...a) }));
vi.mock('../../apps/web/src/lib/write-errors.js', () => ({
  notifyWriteFailed: (...a: unknown[]) => failed(...a),
}));
vi.mock('../../apps/web/src/lib/avatar-crop.js', async (original) => ({
  ...(await original<object>()),
  openPicture: (file: unknown) => openPicture(file),
  cropPicture: (...a: unknown[]) => cropPicture(...a),
}));

import { avatarSheet } from '../../apps/web/src/components/avatar-sheet.js';

const AVATAR = STORAGE_KEYS.AVATAR;
const revoked = vi.fn();
let sheet: ReturnType<typeof avatarSheet>;

/** Photo de 2000 × 1000 points. */
const picture = (src = 'blob:photo') => ({ src, naturalWidth: 2000, naturalHeight: 1000 });
const chosen = (file: unknown = { name: 'moi.jpg' }) => ({
  target: { files: file ? [file] : [], value: 'C:\\fakepath\\moi.jpg' },
});
const pick = (e: ReturnType<typeof chosen>) => sheet.pick(e as unknown as Event);
/** Doigt posé, déplacé ou levé sur un cadre de 200 points placé en (100, 300). */
const finger = (id: number, x: number, y: number) =>
  ({
    pointerId: id,
    clientX: 100 + x,
    clientY: 300 + y,
    deltaY: 0,
    currentTarget: {
      setPointerCapture: vi.fn(),
      getBoundingClientRect: () => ({ left: 100, top: 300, width: 200, height: 200 }),
    },
  }) as unknown as PointerEvent & WheelEvent;

beforeEach(() => {
  kv.clear();
  vi.clearAllMocks();
  openPicture.mockImplementation(async () => picture());
  vi.stubGlobal('URL', { revokeObjectURL: revoked });
  sheet = avatarSheet();
  sheet.show();
});

describe('choisir', () => {
  it('photo lue : elle se cadre, au milieu et au plus large', async () => {
    const e = chosen();
    await pick(e);
    expect(sheet.picture).toBe('blob:photo');
    expect(sheet.crop).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
    expect(sheet.place).toBe('max-width:none;width:200%;left:-50%;top:0%');
    expect(e.target.value).toBe(''); // la même photo peut être rechoisie
    expect(kv.size).toBe(0); // rien d'enregistré avant « Enregistrer »
  });

  it('photo illisible : c’est dit, et la feuille reste utilisable', async () => {
    openPicture.mockRejectedValueOnce(new Error('illisible'));
    await pick(chosen());
    expect(sheet.error).toMatch(/^Photo illisible ici/);
    expect([sheet.open, sheet.busy, sheet.picture]).toEqual([true, false, '']);
    await pick(chosen());
    expect([sheet.error, sheet.picture]).toEqual(['', 'blob:photo']);
  });

  it('choix abandonné dans la galerie : rien ne change', async () => {
    await pick(chosen(null));
    expect(openPicture).not.toHaveBeenCalled();
    expect(sheet.busy).toBe(false);
  });
});

describe('cadrer', () => {
  beforeEach(() => pick(chosen()));

  it('un doigt déplace la photo ; levé, il ne déplace plus rien', () => {
    sheet.grab(finger(1, 100, 100));
    sheet.drag(finger(1, 50, 100)); // un quart du cadre vers la gauche : 250 points sur 2000
    expect(sheet.crop.x).toBeCloseTo(0.5 + 0.125, 6);
    sheet.release(finger(1, 50, 100));
    sheet.drag(finger(1, 0, 100));
    expect(sheet.crop.x).toBeCloseTo(0.625, 6);
  });

  it('deux doigts qui s’écartent zooment, la photo reste sous leur milieu', () => {
    sheet.grab(finger(1, 80, 100));
    sheet.grab(finger(2, 120, 100));
    for (let i = 1; i <= 10; i++) {
      sheet.drag(finger(1, 80 - i * 2, 100));
      sheet.drag(finger(2, 120 + i * 2, 100));
    }
    expect(sheet.crop.zoom).toBeCloseTo(2, 1); // écart doublé
    expect(sheet.crop.x).toBeCloseTo(0.5, 2);
    expect(sheet.crop.y).toBeCloseTo(0.5, 2);
  });

  it('curseur, molette et clavier donnent le même réglage', () => {
    sheet.zoomTo({ target: { value: '2.5' } } as unknown as Event);
    expect(sheet.crop.zoom).toBe(2.5);
    sheet.wheel(Object.assign(finger(1, 100, 100), { deltaY: -400 }));
    expect(sheet.crop.zoom).toBe(4); // jamais au-delà
    const before = sheet.crop;
    const key = (name: string) => {
      const e = { key: name, preventDefault: vi.fn() };
      sheet.nudge(e as unknown as KeyboardEvent);
      return e.preventDefault.mock.calls.length;
    };
    expect(key('ArrowRight')).toBe(1);
    expect(sheet.crop.x).toBeLessThan(before.x);
    expect(key('Tab')).toBe(0); // les autres touches gardent leur rôle
  });

  it('« Annuler » rend la photo choisie, sans rien enregistrer', () => {
    sheet.back();
    expect([sheet.open, sheet.picture]).toEqual([true, '']);
    expect(revoked).toHaveBeenCalledWith('blob:photo');
    expect(kv.size).toBe(0);
  });
});

describe('enregistrer, changer, retirer', () => {
  it('écrit la partie cadrée, montre l’avatar et ferme', async () => {
    await pick(chosen());
    await sheet.save();
    expect(cropPicture).toHaveBeenCalledWith(expect.objectContaining({ src: 'blob:photo' }), {
      x: 0.5,
      y: 0.5,
      zoom: 1,
    });
    expect(kv.get(AVATAR)).toEqual({ src: JPEG, at: expect.any(String), shared: false });
    expect(loadProfile).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledWith('success', 'Photo de profil enregistrée.');
    expect([sheet.open, sheet.picture]).toEqual([false, '']);
  });

  it('une autre photo garde le choix de partage', async () => {
    kv.set(AVATAR, {
      src: 'data:image/jpeg;base64,AAAA',
      at: '2026-01-01T00:00:00Z',
      shared: true,
    });
    await pick(chosen());
    await sheet.save();
    expect(kv.get(AVATAR)).toMatchObject({ src: JPEG, shared: true });
  });

  it('retirée : la trace reste, pour que les autres appareils la retirent aussi', async () => {
    kv.set(AVATAR, { src: JPEG, at: '2026-01-01T00:00:00Z', shared: false });
    await sheet.remove();
    const kept = kv.get(AVATAR) as { src: string; at: string };
    expect(kept.src).toBe('');
    expect(kept.at > '2026-01-01').toBe(true);
    expect(said).toHaveBeenCalledWith('success', 'Photo de profil retirée.');
    expect(sheet.open).toBe(false);
  });

  it('stockage plein : c’est dit, la photo cadrée n’est pas perdue', async () => {
    await pick(chosen());
    storage.set.mockRejectedValueOnce(new Error('QuotaExceededError'));
    await sheet.save();
    expect(failed).toHaveBeenCalledWith('ta photo', expect.any(Error));
    expect(said).not.toHaveBeenCalled();
    expect([sheet.open, sheet.busy, sheet.picture]).toEqual([true, false, 'blob:photo']);
  });

  it('quitter la page libère la photo', async () => {
    await pick(chosen());
    sheet.destroy();
    expect(revoked).toHaveBeenCalledWith('blob:photo');
  });
});
