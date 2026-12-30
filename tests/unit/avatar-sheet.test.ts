/**
 * Feuille « Photo de profil » (components/avatar-sheet.ts) : choisir, cadrer, enregistrer,
 * changer, retirer, montrer à ses amis. Le décodage et le dessin sont ceux du navigateur
 * (tests/e2e/avatar.spec.ts), l'enregistrement et l'envoi ceux de tests/unit/friends-photo.test.ts ;
 * ici, ce qui est demandé, ce qui est dit, et la réponse aux doigts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const auth = {
  photo: '',
  photoShared: false,
  setPhoto: vi.fn(async (_: { src?: string; shared?: boolean }) => undefined),
};
const canShowPhoto = vi.fn(() => false);
const sendPhoto = vi.fn(async () => '');
const togglePhoto = vi.fn(async (_: Event) => undefined);
const said = vi.fn();
const failed = vi.fn();
const openPicture = vi.fn();
const cropPicture = vi.fn((..._: unknown[]) => JPEG);

vi.mock('alpinejs', () => ({ default: { store: () => auth } }));
vi.mock('../../apps/web/src/lib/friends/photo.js', () => ({
  canShowPhoto: () => canShowPhoto(),
  sendPhoto: () => sendPhoto(),
  togglePhoto: (e: Event) => togglePhoto(e),
}));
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
  vi.clearAllMocks();
  auth.photoShared = false;
  openPicture.mockImplementation(async () => picture());
  // `URL` reste entier : l'outil de test s'en sert pour charger lib/avatar-crop à la demande.
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoked);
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
    expect(auth.setPhoto).not.toHaveBeenCalled(); // rien d'enregistré avant « Enregistrer »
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
    expect(auth.setPhoto).not.toHaveBeenCalled();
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
    expect(auth.setPhoto).toHaveBeenCalledWith({ src: JPEG, shared: false });
    expect(said).toHaveBeenCalledWith('success', 'Photo de profil enregistrée.');
    expect([sheet.open, sheet.picture]).toEqual([false, '']);
    expect(sendPhoto).toHaveBeenCalledTimes(1);
  });

  it('retirée : la suivante ne sera montrée aux amis que si on le redemande', async () => {
    auth.photoShared = true;
    sheet.show();
    await sheet.remove();
    expect(auth.setPhoto).toHaveBeenCalledWith({ src: '', shared: false });
    expect(said).toHaveBeenCalledWith('success', 'Photo de profil retirée.');
    expect(sheet.open).toBe(false);
    expect(sendPhoto).toHaveBeenCalledTimes(1);
  });

  it('stockage plein : c’est dit, la photo cadrée n’est pas perdue, rien ne part', async () => {
    await pick(chosen());
    auth.setPhoto.mockRejectedValueOnce(new Error('QuotaExceededError'));
    await sheet.save();
    expect(failed).toHaveBeenCalledWith('ta photo', expect.any(Error));
    expect(said).not.toHaveBeenCalled();
    expect(sendPhoto).not.toHaveBeenCalled();
    expect([sheet.open, sheet.busy, sheet.picture]).toEqual([true, false, 'blob:photo']);
  });

  it('photo impossible à préparer (mémoire, navigateur sans JPEG) : c’est dit, le cadrage reste', async () => {
    await pick(chosen());
    cropPicture.mockImplementationOnce(() => {
      throw new Error('JPEG impossible ici');
    });
    await sheet.save();
    expect(failed).toHaveBeenCalledWith('ta photo', expect.any(Error));
    expect(said).not.toHaveBeenCalled(); // jamais « enregistrée »
    expect(auth.setPhoto).not.toHaveBeenCalled();
    expect([sheet.open, sheet.busy, sheet.picture]).toEqual([true, false, 'blob:photo']);
    await sheet.save(); // elle peut être retentée
    expect(sheet.open).toBe(false);
  });

  it('hors ligne : enregistrée, et on sait que les amis la verront plus tard', async () => {
    sendPhoto.mockResolvedValueOnce('Tes amis verront le changement dès que tu auras du réseau.');
    await pick(chosen());
    await sheet.save();
    expect(said.mock.calls.map(([kind]) => kind)).toEqual(['success', 'info']);
    expect(sheet.open).toBe(false);
  });

  it('quitter la page libère la photo', async () => {
    await pick(chosen());
    sheet.destroy();
    expect(revoked).toHaveBeenCalledWith('blob:photo');
  });
});

describe('montrer à mes amis', () => {
  const box = (checked: boolean) => ({ target: { checked } }) as unknown as Event;

  it('proposé seulement si c’est possible, et éteint tant qu’on n’y touche pas', async () => {
    expect([sheet.canShare, sheet.shared]).toEqual([false, false]);
    canShowPhoto.mockReturnValueOnce(true);
    sheet.show();
    expect([sheet.canShare, sheet.shared]).toEqual([true, false]);
    await pick(chosen());
    await sheet.save();
    expect(auth.setPhoto).toHaveBeenCalledWith({ src: JPEG, shared: false });
  });

  it('avec une photo déjà là : tout de suite', async () => {
    await sheet.sharePhoto(box(true));
    expect(togglePhoto).toHaveBeenCalledTimes(1);
  });

  it('pendant le cadrage : avec la photo, à l’enregistrement', async () => {
    await pick(chosen());
    sheet.setShared(box(true));
    expect(togglePhoto).not.toHaveBeenCalled();
    expect(auth.setPhoto).not.toHaveBeenCalled();
    await sheet.save();
    expect(auth.setPhoto).toHaveBeenCalledWith({ src: JPEG, shared: true });
  });

  it('« Annuler » le cadrage : le choix pris avec est oublié', async () => {
    await pick(chosen());
    sheet.setShared(box(true));
    sheet.back();
    expect(sheet.shared).toBe(false);
  });

  it('une autre photo garde le choix déjà pris', async () => {
    auth.photoShared = true;
    sheet.show();
    await pick(chosen());
    await sheet.save();
    expect(auth.setPhoto).toHaveBeenCalledWith({ src: JPEG, shared: true });
  });
});
