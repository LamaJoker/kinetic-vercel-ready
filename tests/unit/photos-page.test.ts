/**
 * Page Photos : ajout depuis la galerie (plusieurs photos, type et date de chacune,
 * annulation), modification d'une photo (pose, date, poids), comparaison pose par
 * pose et anciennes photos de Mensurations.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, isDeviceLocalKey, type StoragePort } from '@kinetic/core';
import type { PhotoEntry } from '../../apps/web/src/lib/photos';

const data = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => (data.has(k) ? data.get(k) : null)),
  set: vi.fn(async (k: string, v: unknown) => void data.set(k, v)),
  remove: vi.fn(async (k: string) => void data.delete(k)),
  keys: vi.fn(async () => [...data.keys()]),
  clear: vi.fn(),
} as unknown as StoragePort;

vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({ storage })),
}));

const notified: string[] = [];
vi.mock('../../apps/web/src/lib/notify', () => ({
  notify: (_kind: string, message: string) => void notified.push(message),
}));

const compress = vi.fn(async (f: File) => new Blob([f.name], { type: 'image/jpeg' }));
/** Aperçu réduit : illisible pour un HEIC ou un fichier « casse » (comme dans Chromium). */
const preview = vi.fn(async (f: File) => {
  if (/heic|casse/i.test(f.name)) throw new Error('Image load failed');
  return new Blob(['p'], { type: 'image/jpeg' });
});
vi.mock('../../apps/web/src/lib/photos', async (orig) => {
  const real = await orig<typeof import('../../apps/web/src/lib/photos')>();
  return {
    ...real,
    compressImageFile: (f: File) => compress(f),
    makePhotoPreview: (f: File) => preview(f),
    getPhotoObjectUrl: vi.fn(async () => 'blob:photo'),
  };
});

import { photosPage, MAX_PHOTOS_PER_ADD } from '../../apps/web/src/pages/photos.page';

/** JPEG avec date EXIF (DateTimeOriginal « AAAA:MM:JJ HH:MM:SS »). */
function exifJpeg(dateTime: string, name: string): File {
  const tiff = new Uint8Array(64);
  const v = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49], 0);
  v.setUint16(2, 42, true);
  v.setUint32(4, 8, true);
  v.setUint16(8, 1, true);
  v.setUint16(10, 0x8769, true);
  v.setUint16(12, 4, true);
  v.setUint32(14, 1, true);
  v.setUint32(18, 26, true);
  v.setUint16(26, 1, true);
  v.setUint16(28, 0x9003, true);
  v.setUint16(30, 2, true);
  v.setUint32(32, 20, true);
  v.setUint32(36, 44, true);
  for (let i = 0; i < dateTime.length; i++) tiff[44 + i] = dateTime.charCodeAt(i);
  const len = 2 + 6 + tiff.length;
  const bytes = new Uint8Array([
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
  return new File([bytes], name, { type: 'image/jpeg', lastModified: Date.now() });
}

const pickEvent = (files: File[]) => {
  const input = { files, value: 'C:\\fakepath\\x.jpg' };
  return { ev: { target: input } as unknown as Event, input };
};
const valueEvent = (value: string) => ({ target: { value } }) as unknown as Event;

async function freshPage() {
  const page = photosPage();
  await page.init();
  return page;
}

let urlSeq = 0;
const created: string[] = [];
const revoked: string[] = [];
URL.createObjectURL = vi.fn(() => {
  const u = `blob:preview-${++urlSeq}`;
  created.push(u);
  return u;
});
URL.revokeObjectURL = vi.fn((u: string) => void revoked.push(u));
/** URL d'aperçu encore ouvertes (créées, jamais libérées). */
const leaked = () => created.filter((u) => !revoked.includes(u));

beforeEach(() => {
  data.clear();
  compress.mockClear();
  preview.mockClear();
  created.length = 0;
  revoked.length = 0;
  data.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ date: '2026-03-13', weight: 81.4 }]);
});

describe('ajout depuis la galerie', () => {
  it('plusieurs photos : triées par date EXIF, types suggérés, poids prérempli, puis ajoutées', async () => {
    const page = await freshPage();
    const { ev, input } = pickEvent([
      exifJpeg('2026:03:14 09:31:00', 'profil.jpg'),
      exifJpeg('2026:03:14 09:30:00', 'face.jpg'),
      exifJpeg('2025:01:10 18:00:00', 'ancienne.jpg'),
    ]);
    await page.onPickFiles(ev);
    expect(input.value).toBe('');
    expect(page.addSheetOpen).toBe(true);
    expect(page.drafts.map((d) => d.day)).toEqual(['2025-01-10', '2026-03-14', '2026-03-14']);
    // Autre jour → « Face » ; même jour que la précédente → pose suivante
    expect(page.drafts.map((d) => d.label)).toEqual(['front', 'front', 'left']);
    expect(page.drafts.map((d) => d.weightText)).toEqual(['', '81.4', '81.4']);
    expect(page.draftTitle(0)).toBe('Photo 1 sur 3');
    expect(page.addDraftsLabel).toBe('Ajouter 3 photos');
    expect(page.canAddDrafts).toBe(true);

    // Réglages : pose, date (pas dans le futur), poids
    const [old, , side] = page.drafts;
    page.setDraftPose(side!.id, 'right');
    page.setDraftDay(old!.id, valueEvent('2999-01-01'));
    expect(page.draftIssue(old!)).toBe('La date ne peut pas être dans le futur.');
    expect(page.canAddDrafts).toBe(false);
    page.setDraftDay(old!.id, valueEvent('2026-03-12'));
    expect(old!.weightText).toBe('81.4'); // pesée la plus proche du nouveau jour
    page.setDraftWeight(old!.id, valueEvent('500'));
    expect(page.draftIssue(old!)).toMatch(/kg/);
    page.setDraftWeight(old!.id, valueEvent('80,2'));
    page.setDraftDay(old!.id, valueEvent('2026-01-01'));
    expect(old!.weightText).toBe('80,2'); // saisi à la main : gardé
    expect(page.draftIssue(old!)).toBe('');

    await page.confirmDrafts();
    expect(compress).toHaveBeenCalledTimes(3);
    expect(page.addSheetOpen).toBe(false);
    const stored = data.get(STORAGE_KEYS.PROGRESS_PHOTOS) as PhotoEntry[];
    expect(stored.map((p) => [p.label, p.bodyweightKg])).toEqual([
      ['front', 80.2],
      ['front', 81.4],
      ['right', 81.4],
    ]);
    expect(stored[0]!.takenAt).toBe(new Date(2026, 0, 1, 12).toISOString());
    expect(stored[1]!.takenAt).toBe(new Date(2026, 2, 14, 9, 30).toISOString());
    // Galerie par date de prise de vue, comparaison Face (2 photos), prochaine pose suivante
    expect(page.galleryPhotos.map((p) => p.label)).toEqual(['right', 'front', 'front']);
    expect(page.comparePose).toBe('front');
    expect([page.compareBeforeId, page.compareAfterId]).toEqual([stored[0]!.id, stored[1]!.id]);
    // La pose choisie en haut ne change pas toute seule après un ajout
    expect(page.newLabel).toBe('front');
    // Aperçus réduits (un par photo), tous libérés une fois le lot ajouté
    expect(preview).toHaveBeenCalledTimes(3);
    expect(created.length).toBeGreaterThanOrEqual(3);
    expect(leaked()).toEqual([]);
  });

  it('lot sans EXIF (date du fichier, même jour) : la pose choisie pour toutes, raccourci « toutes »', async () => {
    const page = await freshPage();
    page.setNewPose('front');
    const t = new Date(2026, 10, 20, 10).getTime();
    await page.prepareDrafts(
      Array.from(
        { length: 12 },
        (_, i) => new File(['x'], `recue-${i}.jpg`, { type: 'image/jpeg', lastModified: t + i }),
      ),
    );
    expect(page.drafts).toHaveLength(12);
    expect(new Set(page.drafts.map((d) => d.label))).toEqual(new Set(['front']));
    expect(page.allDraftsAre('front')).toBe(true);
    page.setDraftPose(page.drafts[3]!.id, 'back');
    expect(page.allDraftsAre('front')).toBe(false);
    page.setAllDraftPoses('left');
    expect(page.drafts.every((d) => d.label === 'left')).toBe(true);
    expect(page.allDraftsAre('left')).toBe(true);
    page.cancelDrafts();
    expect(page.allDraftsAre('left')).toBe(false);
  });

  it('URL d’aperçu libérées : retirer, annuler, destroy ; feuille annulée pendant la préparation', async () => {
    const page = await freshPage();
    await page.prepareDrafts([
      exifJpeg('2026:03:14 09:30:00', 'a.jpg'),
      exifJpeg('2026:03:15 09:30:00', 'b.jpg'),
      exifJpeg('2026:03:16 09:30:00', 'c.jpg'),
    ]);
    expect(page.drafts.every((d) => d.previewUrl.startsWith('blob:preview'))).toBe(true);
    const first = page.drafts[0]!.previewUrl;
    page.removeDraft(page.drafts[0]!.id);
    expect(revoked).toContain(first);
    page.cancelDrafts();
    expect(leaked()).toEqual([]);

    await page.prepareDrafts([exifJpeg('2026:03:14 09:30:00', 'd.jpg')]);
    page.destroy();
    expect(leaked()).toEqual([]);

    // Annulée pendant la préparation des aperçus : l'aperçu arrivé ensuite est libéré
    let release: () => void = () => undefined;
    preview.mockImplementationOnce(
      (f: File) =>
        new Promise<Blob>((resolve) => {
          release = () => resolve(new Blob([f.name]));
        }),
    );
    const pending = page.prepareDrafts([exifJpeg('2026:03:14 09:30:00', 'e.jpg')]);
    await vi.waitFor(() => expect(page.drafts).toHaveLength(1));
    expect(page.drafts[0]!.previewUrl).toBe('');
    page.adding = false; // annulation possible pendant la préparation
    page.cancelDrafts();
    release();
    await pending;
    expect(page.drafts).toEqual([]);
    expect(leaked()).toEqual([]);
  });

  it('stockage plein : arrêt du lot (pas de compression inutile), message « stockage plein ? »', async () => {
    const page = await freshPage();
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await page.prepareDrafts([
      exifJpeg('2026:03:14 09:30:00', 'a.jpg'),
      exifJpeg('2026:03:15 09:30:00', 'b.jpg'),
      exifJpeg('2026:03:16 09:30:00', 'c.jpg'),
    ]);
    const quota = Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
    const realSet = storage.set;
    let writes = 0;
    storage.set = vi.fn(async (k: string, v: unknown) => {
      if (k === STORAGE_KEYS.PROGRESS_PHOTOS && ++writes === 2) throw quota;
      data.set(k, v);
    }) as typeof storage.set;
    try {
      await page.confirmDrafts();
    } finally {
      storage.set = realSet;
    }
    expect(compress).toHaveBeenCalledTimes(2);
    expect((data.get(STORAGE_KEYS.PROGRESS_PHOTOS) as PhotoEntry[]).length).toBe(1);
    expect(err).toHaveBeenCalledWith(
      expect.stringContaining('échec d’écriture (tes photos)'),
      quota,
    );
    expect(page.addSheetOpen).toBe(false);
    err.mockRestore();
  });

  it('annuler n’enregistre rien ; retirer une photo du lot', async () => {
    const page = await freshPage();
    await page.prepareDrafts([
      exifJpeg('2026:03:14 09:30:00', 'a.jpg'),
      exifJpeg('2026:03:15 09:30:00', 'b.jpg'),
    ]);
    page.removeDraft(page.drafts[0]!.id);
    page.removeDraft('ghost');
    expect(page.drafts).toHaveLength(1);
    expect(page.addDraftsLabel).toBe('Ajouter la photo');
    page.cancelDrafts();
    expect(page.addSheetOpen).toBe(false);
    expect(compress).not.toHaveBeenCalled();
    expect(data.has(STORAGE_KEYS.PROGRESS_PHOTOS)).toBe(false);
  });

  it('HEIC illisible et fichier abîmé : signalés et laissés de côté ; non-images refusées', async () => {
    const page = await freshPage();
    await page.prepareDrafts([
      new File(['x'], 'IMG_1.HEIC', { type: 'image/heic', lastModified: 1_700_000_000_000 }),
      new File(['x'], 'casse.jpg', { type: 'image/jpeg' }),
      new File(['%PDF'], 'doc.pdf', { type: 'application/pdf' }),
      exifJpeg('2026:03:14 09:30:00', 'ok.jpg'),
    ]);
    expect(page.drafts).toHaveLength(3);
    // Aperçu réduit impossible : signalé dès la préparation, sans image cassée
    const heic = page.drafts.find((d) => d.day === '2023-11-14')!;
    expect(page.draftIssue(heic)).toMatch(/HEIC/);
    expect(page.draftIssue(heic)).not.toMatch(/Réglages/);
    expect(heic.previewUrl).toBe('');
    const broken = page.drafts.find((d) => d !== heic && d.day !== '2026-03-14')!;
    expect(page.draftIssue(broken)).toBe('Image illisible : elle ne sera pas ajoutée.');
    // Aperçu qui échoue à l'affichage malgré tout : même message, URL libérée
    const ok = page.drafts.find((d) => d.day === '2026-03-14')!;
    const okUrl = ok.previewUrl;
    page.previewFailed(ok.id);
    expect(page.draftIssue(ok)).toBe('Image illisible : elle ne sera pas ajoutée.');
    expect(revoked).toContain(okUrl);
    ok.error = '';
    expect(page.readyDrafts).toHaveLength(1);
    expect(page.canAddDrafts).toBe(true);
    await page.confirmDrafts();
    expect(compress).toHaveBeenCalledTimes(1);
    expect((data.get(STORAGE_KEYS.PROGRESS_PHOTOS) as PhotoEntry[]).length).toBe(1);
  });

  it('au plus 20 photos à la fois ; une compression ratée n’empêche pas les autres', async () => {
    const page = await freshPage();
    const many = Array.from({ length: MAX_PHOTOS_PER_ADD + 3 }, (_, i) =>
      exifJpeg(`2026:03:${String((i % 28) + 1).padStart(2, '0')} 09:30:00`, `p${i}.jpg`),
    );
    await page.prepareDrafts(many);
    expect(page.drafts).toHaveLength(MAX_PHOTOS_PER_ADD);
    compress.mockRejectedValueOnce(new Error('mémoire'));
    await page.confirmDrafts();
    expect((data.get(STORAGE_KEYS.PROGRESS_PHOTOS) as PhotoEntry[]).length).toBe(
      MAX_PHOTOS_PER_ADD - 1,
    );
    // Rien à faire : liste vide ou déjà en cours
    await page.prepareDrafts([]);
    expect(page.addSheetOpen).toBe(false);
  });

  it('appareil photo : une photo, datée maintenant, du type choisi', async () => {
    const page = await freshPage();
    page.setNewPose('back');
    await page.onPickFiles(pickEvent([new File(['x'], 'image.jpg', { type: 'image/jpeg' })]).ev);
    expect(page.drafts[0]!.label).toBe('back');
    expect(page.drafts[0]!.day).toBe(page.today);
    await page.confirmDrafts();
    expect((data.get(STORAGE_KEYS.PROGRESS_PHOTOS) as PhotoEntry[])[0]!.label).toBe('back');
    expect(page.newLabel).toBe('back');
    // Une seule photo « Dos » : rien à comparer encore
    expect(page.comparePose).toBe('back');
    expect(page.canCompare).toBe(false);
  });
});

describe('modification et comparaison pose par pose', () => {
  const seed = () =>
    data.set(STORAGE_KEYS.PROGRESS_PHOTOS, [
      { id: 'a', takenAt: '2026-01-01T08:00:00.000Z', label: 'front' },
      { id: 'b', takenAt: '2026-01-01T08:05:00.000Z', label: 'side' },
      { id: 'c', takenAt: '2026-03-01T08:00:00.000Z', label: 'front', bodyweightKg: 79 },
      { id: 'd', takenAt: '2026-02-01T08:00:00.000Z' },
    ]);

  it('pastilles des poses présentes, listes Avant / Après de la pose choisie', async () => {
    seed();
    const page = await freshPage();
    expect(page.poses).toEqual(['front', 'side', 'none']);
    expect(page.poseName('none')).toBe('Sans type');
    expect(page.comparePose).toBe('front');
    expect(page.compareList.map((p) => p.id)).toEqual(['c', 'a']);
    expect([page.compareBeforeId, page.compareAfterId]).toEqual(['a', 'c']);
    page.setComparePose('side');
    expect(page.canCompare).toBe(false);
    expect(page.compareHint).toBe('Ajoute une 2e photo « Profil » pour comparer.');
    // … et c'est possible : « Profil » reste proposé à l'ajout tant que la série existe
    expect(page.poseOptions.map((o) => o.key)).toContain('side');
    page.setComparePose('none');
    expect(page.compareHint).toMatch(/Sans type/);
    // Galerie filtrée, retour à « Toutes » si la pose n'a plus de photo
    page.setGalleryPose('front');
    expect(page.galleryPhotos.map((p) => p.id)).toEqual(['c', 'a']);
    expect(page.galleryAll).toBe(false);
    page.setGalleryPose('back');
    expect(page.galleryAll).toBe(true);
    expect(page.galleryPhotos.map((p) => p.id)).toEqual(['c', 'd', 'b', 'a']);
    expect(page.photoCaption(page.galleryPhotos[0]!)).toBe('Face · 79 kg');
    expect(page.isUntyped(page.galleryPhotos[1]!)).toBe(true);
    expect(page.photoEditLabel(page.galleryPhotos[1]!)).toMatch(
      /^Modifier la photo du .+\(Sans type\)$/,
    );
  });

  it('donner un type à une photo sans type et changer sa date', async () => {
    seed();
    const page = await freshPage();
    page.openEdit(page.comparePhoto('d')!);
    expect(page.editing).toMatchObject({ id: 'd', label: '', legacy: false });
    // Consigne, pas une erreur annoncée dès l'ouverture ; enregistrement bloqué
    expect(page.editIssue).toBe('');
    expect(page.editNeedsPose).toBe(true);
    expect(page.canSaveEdit).toBe(false);
    page.setEditPose('front');
    expect(page.canSaveEdit).toBe(true);
    page.setEditDay(valueEvent('2026-03-12'));
    expect(page.editing!.weightText).toBe('81.4'); // pesée la plus proche du jour choisi
    page.setEditDay(valueEvent('2026-02-10'));
    expect(page.editing!.weightText).toBe('');
    page.setEditWeight(valueEvent('80'));
    page.setEditDay(valueEvent('2026-03-13'));
    expect(page.editing!.weightText).toBe('80'); // saisi : gardé
    page.setEditDay(valueEvent('2026-02-10'));
    expect(page.editIssue).toBe('');
    await page.saveEdit();
    expect(page.editing).toBe(null);
    const d = (data.get(STORAGE_KEYS.PROGRESS_PHOTOS) as PhotoEntry[]).find((p) => p.id === 'd')!;
    expect(d).toMatchObject({
      label: 'front',
      bodyweightKg: 80,
      takenAt: new Date(2026, 1, 10, 12).toISOString(),
    });
    expect(typeof d.updatedAt).toBe('string');
    expect(page.poses).toEqual(['front', 'side']);
    expect(page.compareList.map((p) => p.id)).toEqual(['c', 'd', 'a']);
    // Ancien « Profil » : reste proposé, même après une fausse touche sur une autre pose
    page.openEdit(page.comparePhoto('b')!);
    expect(page.editPoseOptions.map((o) => o.key)).toContain('side');
    page.setEditPose('front');
    expect(page.editPoseOptions.map((o) => o.key)).toContain('side');
    page.setEditPose('side');
    page.setEditDay(valueEvent('2999-01-01'));
    expect(page.editIssue).toBe('La date ne peut pas être dans le futur.');
    await page.saveEdit(); // refusé
    expect(page.editing).not.toBe(null);
    page.closeEdit();
    expect(page.editPoseOptions.map((o) => o.key)).toContain('side'); // la série « Profil » existe
  });

  it('pose « Profil » absente du compte : ni à l’ajout ni à la modification', async () => {
    data.set(STORAGE_KEYS.PROGRESS_PHOTOS, [
      { id: 'a', takenAt: '2026-01-01T08:00:00.000Z', label: 'front' },
    ]);
    const page = await freshPage();
    expect(page.poseOptions.map((o) => o.key)).not.toContain('side');
    page.openEdit(page.comparePhoto('a')!);
    expect(page.editPoseOptions.map((o) => o.key)).not.toContain('side');
  });

  it('supprimer depuis la feuille de modification : deux touches', async () => {
    seed();
    const page = await freshPage();
    page.openEdit(page.comparePhoto('a')!);
    expect(page.deleteLabel).toBe('Supprimer la photo');
    await page.deleteEditing();
    expect(page.photos.map((p) => p.id)).toContain('a'); // pas encore
    expect(page.deleteLabel).toBe('Confirmer la suppression');
    await page.deleteEditing();
    expect(page.photos.map((p) => p.id)).not.toContain('a');
    expect(page.compareList).toHaveLength(1);
    // Rouverte : il faut de nouveau confirmer
    page.openEdit(page.comparePhoto('c')!);
    expect(page.deleteLabel).toBe('Supprimer la photo');
  });

  it('paire choisie à la main gardée quand on supprime une autre photo', async () => {
    data.set(STORAGE_KEYS.PROGRESS_PHOTOS, [
      { id: 'a', takenAt: '2026-01-01T08:00:00.000Z', label: 'front' },
      { id: 'b', takenAt: '2026-02-01T08:00:00.000Z', label: 'front' },
      { id: 'c', takenAt: '2026-03-01T08:00:00.000Z', label: 'front' },
      { id: 'x', takenAt: '2026-03-02T08:00:00.000Z', label: 'back' },
    ]);
    const page = await freshPage();
    page.compareBeforeId = 'b';
    await page.removePhoto('x');
    expect([page.compareBeforeId, page.compareAfterId]).toEqual(['b', 'c']);
    await page.removePhoto('c'); // dans la paire : paire par défaut
    expect([page.compareBeforeId, page.compareAfterId]).toEqual(['a', 'b']);
  });

  it('menus Avant / Après : l’heure quand deux photos de la pose sont du même jour', async () => {
    data.set(STORAGE_KEYS.PROGRESS_PHOTOS, [
      { id: 'a', takenAt: new Date(2026, 11, 2, 8, 15).toISOString(), label: 'front' },
      { id: 'b', takenAt: new Date(2026, 11, 2, 18, 40).toISOString(), label: 'front' },
      { id: 'c', takenAt: new Date(2026, 9, 2, 8, 0).toISOString(), label: 'front' },
    ]);
    const page = await freshPage();
    const label = (id: string) => page.photoOptionLabel(page.comparePhoto(id)!);
    expect(label('a')).toMatch(/2026 · 08:15$/);
    expect(label('b')).toMatch(/2026 · 18:40$/);
    expect(label('c')).not.toMatch(/·/);
  });

  it('photo supprimée sur un autre appareil pendant la modification : erreur, rien d’écrit', async () => {
    seed();
    data.set(STORAGE_KEYS.MEASUREMENTS_PHOTOS, [{ id: 'm', date: '2025-06-01' }]);
    const page = await freshPage();
    notified.length = 0;
    {
      page.openEdit(page.comparePhoto('a')!);
      page.setEditPose('back');
      data.set(STORAGE_KEYS.PROGRESS_PHOTOS, []); // supprimée ailleurs
      await page.saveEdit();
      expect(data.get(STORAGE_KEYS.PROGRESS_PHOTOS)).toEqual([]);
      expect(page.editing).toBe(null);
      expect(page.photos.map((p) => p.id)).not.toContain('a');

      page.openEdit(page.comparePhoto('m')!);
      page.setEditPose('front');
      data.set(STORAGE_KEYS.MEASUREMENTS_PHOTOS, []);
      await page.saveEdit();
      expect(data.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS)).toEqual([]);
      expect(notified).toEqual([
        'Cette photo n’existe plus (supprimée sur un autre appareil ?).',
        'Cette photo n’existe plus (supprimée sur un autre appareil ?).',
      ]);
      expect(notified).not.toContain('Photo modifiée ✓');
    }
  });
});

describe('anciennes photos de Mensurations', () => {
  const IMG = 'data:image/jpeg;base64,/9j/AA==';

  it('affichées « Sans type », typées et redatées sans quitter leur clé synchronisée', async () => {
    data.set(STORAGE_KEYS.PROGRESS_PHOTOS, [
      { id: 'p', takenAt: '2026-03-01T08:00:00.000Z', label: 'front' },
    ]);
    data.set(STORAGE_KEYS.MEASUREMENTS_PHOTOS, [
      { id: 'm', date: '2025-06-01', takenAt: '2025-06-01T09:00:00.000Z' },
    ]);
    data.set(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('m'), { base64: IMG });
    const page = await freshPage();
    const m = page.comparePhoto('m')!;
    expect(m.legacy).toBe(true);
    expect(page.photoUrl(m)).toBe(IMG);
    expect(page.poses).toEqual(['front', 'none']);

    page.openEdit(m);
    expect(page.editing!.legacy).toBe(true);
    expect(page.editUrl).toBe(IMG);
    page.setEditPose('front');
    page.setEditDay(valueEvent('2025-05-20'));
    await page.saveEdit();
    const legacy = data.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS) as Array<Record<string, unknown>>;
    expect(legacy[0]).toMatchObject({ id: 'm', label: 'front', date: '2025-05-20' });
    expect(data.get(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('m'))).toEqual({ base64: IMG });
    expect((data.get(STORAGE_KEYS.PROGRESS_PHOTOS) as PhotoEntry[]).map((p) => p.id)).toEqual([
      'p',
    ]);
    // Comparable avec les photos de face récentes, y compris après rechargement
    expect([page.compareBeforeId, page.compareAfterId]).toEqual(['m', 'p']);
    const reloaded = await freshPage();
    expect(reloaded.comparePhoto('m')).toMatchObject({ label: 'front', legacy: true });
    expect([reloaded.compareBeforeId, reloaded.compareAfterId]).toEqual(['m', 'p']);

    // Un ajout garde les anciennes photos affichées ; suppression d'une ancienne photo
    await reloaded.prepareDrafts([exifJpeg('2026:04:01 09:00:00', 'n.jpg')]);
    await reloaded.confirmDrafts();
    expect(reloaded.photos.map((p) => p.id)).toContain('m');
    await reloaded.removePhoto('m');
    expect(data.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS)).toEqual([]);
    expect(data.has(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('m'))).toBe(false);
    expect(reloaded.photos.map((p) => p.id)).not.toContain('m');
    reloaded.destroy();
  });
});

describe('phrase de confidentialité', () => {
  it('ne promet « aucune envoyée » que si c’est vrai (anciennes photos de Mensurations)', async () => {
    data.clear();
    const page = photosPage();
    await page.init();
    expect(page.privacyNote).toContain('aucune n’est envoyée à un serveur');

    // L'image d'une ancienne photo de Mensurations fait partie des données du compte.
    expect(isDeviceLocalKey(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('m'))).toBe(false);
    data.set(STORAGE_KEYS.MEASUREMENTS_PHOTOS, [{ id: 'm', date: '2025-05-20' }]);
    data.set(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('m'), { base64: 'data:image/jpeg;base64,AA' });
    const before = photosPage();
    await before.init();
    expect(before.photos).toHaveLength(1);
    expect(before.privacyNote).not.toContain('aucune');
    expect(before.privacyNote).toContain('Mensurations');
  });
});
