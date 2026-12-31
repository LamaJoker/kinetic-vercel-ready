/**
 * Mensurations : saisie rapide et lecture (lot « mensurations rapides, comparables,
 * photos dans Corps ») — logique de page, sans navigateur.
 *   - « Reprendre mes dernières valeurs », − / + par 0,5 cm ;
 *   - toucher une tuile : zone retenue sur l'appareil, défilement jusqu'au résultat ;
 *   - textes : fusion sans « .. », période réellement couverte, dernière mesure, rappel ;
 *   - comparer deux dates ; carte Photos de progrès et anciennes photos.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const stored = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => stored.get(k) ?? null),
  set: vi.fn(async (k: string, v: unknown) => void stored.set(k, v)),
  remove: vi.fn(async (k: string) => void stored.delete(k)),
  keys: vi.fn(async () => [...stored.keys()]),
  clear: vi.fn(),
};

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/haptics.js', () => ({
  hapticLight: vi.fn(),
  hapticSuccess: vi.fn(),
}));

import { STORAGE_KEYS } from '@kinetic/core';
import { mensurations, type MeasurementEntry } from '../../apps/web/src/pages/mensurations.page.js';

/** localStorage minimal (ou qui lève, comme en navigation privée stricte). */
function fakeLocalStorage(throwing = false) {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: vi.fn((k: string) => {
      if (throwing) throw new Error('SecurityError');
      return m.get(k) ?? null;
    }),
    setItem: vi.fn((k: string, v: string) => {
      if (throwing) throw new Error('QuotaExceededError');
      m.set(k, v);
    }),
  };
}

let ls = fakeLocalStorage();
const scrolled: Array<{ id: string; opts: unknown }> = [];
const focused: string[] = [];
let reduceMotion = false;
/** Position du champ à la fin du défilement doux (-1 : resté hors de l'écran). */
let topAfterScroll = 300;
const winListeners = new Map<string, Set<() => void>>();

function el(id: string) {
  return {
    isConnected: true,
    scrollIntoView: (opts: unknown) => scrolled.push({ id, opts }),
    focus: () => focused.push(id),
    getBoundingClientRect: () => ({ top: topAfterScroll, bottom: topAfterScroll + 40, height: 40 }),
  };
}

function fireWindow(type: string): void {
  for (const fn of [...(winListeners.get(type) ?? [])]) fn();
}

async function loaded(entries: MeasurementEntry[], extra: Record<string, unknown> = {}) {
  stored.set(STORAGE_KEYS.MEASUREMENTS_ENTRIES, entries);
  for (const [k, v] of Object.entries(extra)) stored.set(k, v);
  const s = mensurations();
  await s.init();
  return s;
}

/** Jour local décalé de `offset` jours (« AAAA-MM-JJ »). */
function localDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

beforeEach(() => {
  stored.clear();
  storage.set.mockClear();
  scrolled.length = 0;
  focused.length = 0;
  reduceMotion = false;
  topAfterScroll = 300;
  winListeners.clear();
  ls = fakeLocalStorage();
  vi.stubGlobal('localStorage', ls);
  vi.stubGlobal('window', {
    dispatchEvent: () => true,
    matchMedia: () => ({ matches: reduceMotion }),
    innerHeight: 800,
    addEventListener: (type: string, fn: () => void) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: () => void) => winListeners.get(type)?.delete(fn),
  });
  vi.stubGlobal('document', { getElementById: (id: string) => el(id) });
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => cb());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('saisie rapide', () => {
  const E: MeasurementEntry[] = [
    { id: 'a', date: '2026-10-01', waist: 84, chest: 100, neck: 38 },
    { id: 'b', date: '2026-11-01', waist: 82.6, chest: 100.5 },
  ];

  it('« Reprendre mes dernières valeurs » : chaque champ vide reçoit la dernière valeur de sa zone', async () => {
    const s = await loaded(E);
    s.prefillLast();
    expect(s.fWaist).toBe(82.6);
    expect(s.fChest).toBe(100.5);
    // Cou absent de la dernière date : sa dernière valeur connue.
    expect(s.fNeck).toBe(38);
    // Jamais mesurée : champ vide.
    expect(s.fHips).toBeNull();
    expect(s.canSave).toBe(true);
  });

  it('« Reprendre » après une saisie : ce qui est déjà tapé est gardé', async () => {
    const s = await loaded(E);
    s.fWaist = 81.4;
    (s as unknown as Record<string, unknown>)['fChest'] = '99,5';
    s.prefillLast();
    expect(s.fWaist).toBe(81.4);
    expect((s as unknown as Record<string, unknown>)['fChest']).toBe('99,5');
    // Les autres champs vides sont remplis.
    expect(s.fNeck).toBe(38);
  });

  it('− / + : champ vide → part de la dernière valeur ± 0,5, arrondi au dixième', async () => {
    const s = await loaded(E);
    s.bump('waist', 1);
    expect(s.fWaist).toBe(83.1);
    s.bump('waist', -1);
    s.bump('waist', -1);
    expect(s.fWaist).toBe(82.1);
    // Valeur saisie à la française (chaîne « 84,6 ») : on part d'elle, pas de 0.
    (s as unknown as Record<string, unknown>)['fChest'] = '84,6';
    s.bump('chest', 1);
    expect(s.fChest).toBe(85.1);
    // 0,1 + 0,2 : pas de 0,30000000000000004.
    s.fNeck = 37.2;
    s.bump('neck', 1);
    expect(s.fNeck).toBe(37.7);
    // Zone jamais mesurée, champ vide : aucun point de départ plausible (partir de 0
    // donnerait 0,5 cm, hors bornes) → − / + inactifs, rien n'est écrit.
    expect(s.canStep('hips')).toBe(false);
    s.bump('hips', 1);
    expect(s.fHips).toBeNull();
    expect(s.canStep('waist')).toBe(true);
    // Une fois une valeur tapée, − / + partent d'elle ; jamais négatif.
    s.fHips = 96;
    expect(s.canStep('hips')).toBe(true);
    s.bump('hips', 1);
    expect(s.fHips).toBe(96.5);
    s.fHips = 0.4;
    s.bump('hips', -1);
    expect(s.fHips).toBeNull();
  });

  it('placeholder : « préc. » + dernière valeur (ne ressemble pas à une saisie), sinon « Optionnel »', async () => {
    const s = await loaded(E);
    expect(s.placeholderFor('waist')).toBe('préc. 82,6');
    expect(s.placeholderFor('hips')).toBe('Optionnel');
  });

  it('« + Mesures » : premier champ (Cou) à l’écran et actif', async () => {
    const s = await loaded(E);
    s.startEntry();
    expect(scrolled.at(-1)).toEqual({
      id: 'f-mensurations-1',
      opts: { block: 'center', behavior: 'smooth' },
    });
    expect(focused).toEqual(['f-mensurations-1']);
    expect(s.formGroups[0]!.fields[0]).toMatchObject({ key: 'neck', id: 'f-mensurations-1' });
  });

  it('« + Mesures » : défilement arrêté à côté (contenu chargé au-dessus) → rattrapé', async () => {
    const s = await loaded(E);
    topAfterScroll = 2000; // le champ a été repoussé sous l'écran pendant le trajet
    s.startEntry();
    expect(scrolled).toHaveLength(1);
    fireWindow('scrollend');
    await Promise.resolve();
    expect(scrolled.at(-1)).toEqual({
      id: 'f-mensurations-1',
      opts: { block: 'center', behavior: 'auto' },
    });
  });

  it('« + Mesures » : champ arrivé à l’écran → aucun second défilement', async () => {
    const s = await loaded(E);
    s.startEntry();
    fireWindow('scrollend');
    await Promise.resolve();
    expect(scrolled).toHaveLength(1);
  });

  it('ordre du corps, de haut en bas, identique pour les tuiles et le formulaire', async () => {
    const s = await loaded([]);
    const order = [
      'neck',
      'shoulders',
      'chest',
      'leftBicep',
      'rightBicep',
      'waist',
      'hips',
      'leftThigh',
      'rightThigh',
      'leftCalf',
      'rightCalf',
    ];
    expect(s.metrics.map((m) => m.key)).toEqual(order);
    expect(s.formGroups.flatMap((g) => g.fields.map((f) => f.key))).toEqual(order);
    // Le champ Taille garde son id (f-mensurations-6) et ses bornes viennent du lot 1.
    const waist = s.formGroups.flatMap((g) => g.fields).find((f) => f.key === 'waist')!;
    expect(waist).toMatchObject({
      id: 'f-mensurations-6',
      prop: 'fWaist',
      min: 40,
      max: 200,
      minus: 'Diminuer la taille de 0,5 cm',
      plus: 'Augmenter la taille de 0,5 cm',
    });
  });
});

describe('toucher une tuile', () => {
  it('affiche sa courbe, la retient sur l’appareil et fait défiler jusqu’au résultat', async () => {
    const s = await loaded([]);
    expect(s.activeMetric).toBe('chest');
    s.selectMetric('waist');
    expect(s.activeMetric).toBe('waist');
    expect(scrolled.at(-1)).toEqual({
      id: 'mens-active-title',
      opts: { behavior: 'smooth', block: 'start' },
    });
    expect(JSON.parse(ls.map.get(STORAGE_KEYS.MENS_PREFS)!)).toEqual({ m: 'waist' });
    // Prochaine ouverture : la zone retenue.
    const again = await loaded([]);
    expect(again.activeMetric).toBe('waist');
  });

  it('mouvement réduit : défilement sans animation', async () => {
    reduceMotion = true;
    const s = await loaded([]);
    s.selectMetric('hips');
    expect(scrolled.at(-1)!.opts).toEqual({ behavior: 'auto', block: 'start' });
  });

  it('zone retenue inconnue ou illisible : la poitrine par défaut', async () => {
    ls.map.set(STORAGE_KEYS.MENS_PREFS, JSON.stringify({ m: 'nose' }));
    expect((await loaded([])).activeMetric).toBe('chest');
    ls.map.set(STORAGE_KEYS.MENS_PREFS, '{oups');
    expect((await loaded([])).activeMetric).toBe('chest');
  });

  it('localStorage qui lève : la tuile répond quand même, rien ne casse', async () => {
    ls = fakeLocalStorage(true);
    vi.stubGlobal('localStorage', ls);
    const s = await loaded([{ id: 'a', date: '2026-10-01', waist: 84 }]);
    expect(s.activeMetric).toBe('chest');
    expect(s.remindDays).toBe(14);
    expect(() => s.selectMetric('waist')).not.toThrow();
    expect(s.activeMetric).toBe('waist');
    expect(() => s.setRemind(28)).not.toThrow();
    expect(s.remindDays).toBe(28);
  });
});

describe('textes', () => {
  it('fusion : « le 2 déc. Les compléter ? » (un seul point)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 10, 12)); // l'année n'est écrite que si elle est passée
    const s = await loaded([{ id: 'a', date: '2026-12-02', waist: 84 }]);
    s.fDate = '2026-12-02';
    expect(s.mergeMessage).toContain('le 2 déc. Les compléter ?');
    // Mois sans abréviation (« 7 mai ») : le point reste.
    s.entries = [{ id: 'b', date: '2026-05-07', waist: 84 }];
    s.fDate = '2026-05-07';
    expect(s.mergeMessage).toContain('le 7 mai. Les compléter ?');
    vi.setSystemTime(new Date(2027, 0, 2, 12));
    s.fDate = '2026-05-07';
    expect(s.mergeMessage).toContain('le 7 mai 2026. Les compléter ?');
  });

  it('période de 90 j, données sur 56 j : « depuis le … », pas « sur 90 jours »', async () => {
    const s = await loaded([
      { id: 'a', date: localDay(-56), waist: 84.6 },
      { id: 'b', date: localDay(-28), waist: 83.8 },
      { id: 'c', date: localDay(0), waist: 82.2 },
    ]);
    s.activeMetric = 'waist';
    expect(s.period).toBe(90);
    expect(s.periodLabel).toBe(`depuis le ${s.formatDate(localDay(-56))}`);
    expect(s.tilesPeriodLabel).toBe('Écart sur 90 j');
    // Données qui couvrent toute la période : le libellé de la période.
    s.entries = [
      { id: 'd', date: localDay(-89), waist: 85 },
      { id: 'c', date: localDay(0), waist: 82.2 },
    ];
    expect(s.periodLabel).toBe('sur 90 jours');
    s.period = 9999;
    expect(s.periodLabel).toBe('depuis le début');
    expect(s.tilesPeriodLabel).toBe('Écart depuis le début');
  });

  it('dernière valeur plus ancienne que la période : sa date', async () => {
    const s = await loaded([{ id: 'a', date: localDay(-120), waist: 84.6 }]);
    s.activeMetric = 'waist';
    expect(s.metricDelta('waist')).toBeNull();
    expect(s.lastValueText).toBe(`Dernière valeur le ${s.formatDate(localDay(-120))}`);
    s.period = 365;
    expect(s.lastValueText).toBe('Dernière valeur relevée');
    s.activeMetric = 'hips';
    expect(s.lastValueText).toBe('Pas encore mesuré');
  });

  it('dernière mesure et rappel (14 j par défaut, 28 j mémorisé sur l’appareil)', async () => {
    const s = await loaded([{ id: 'a', date: localDay(-18), waist: 84 }]);
    expect(s.lastMeasuredText).toBe('Dernière mesure il y a 18 jours');
    expect(s.due.due).toBe(true);
    s.setRemind(28);
    expect(s.due.due).toBe(false);
    expect(JSON.parse(ls.map.get(STORAGE_KEYS.MENS_PREFS)!)).toEqual({ r: 28 });
    // Aucune nouvelle clé synchronisée : rien d'écrit dans le stockage de l'app.
    expect(storage.set).not.toHaveBeenCalled();
    expect((await loaded([{ id: 'a', date: localDay(-18), waist: 84 }])).remindDays).toBe(28);
    s.entries = [{ id: 'b', date: localDay(0), waist: 84 }];
    expect(s.lastMeasuredText).toBe("Dernière mesure aujourd'hui");
    s.entries = [];
    expect(s.lastMeasuredText).toBe('');
  });

  it('consigne du tour de taille selon le sexe du profil (US Navy)', async () => {
    const male = await loaded([]);
    expect(male.waistGroupLabel).toBe('Taille (au nombril) et hanches');
    expect(male.groupLabel('trunk')).toBe('Taille (au nombril) et hanches · cm');
    expect(male.groupLabel('legs')).toBe('Jambes · cm');
    expect(male.waistHowTo).toMatch(/^Au nombril/);
    expect(male.fieldHint('waist')).toBe(male.waistHowTo);
    const female = await loaded([], {
      [STORAGE_KEYS.USER_PROFILE]: { version: 1, sex: 'female', heightCm: 165 },
    });
    expect(female.waistGroupLabel).toBe('Taille (au plus étroit) et hanches');
    expect(female.waistHowTo).toMatch(/^Au plus étroit/);
    expect(female.fieldHint('waist')).toBe(female.waistHowTo);
    // Une consigne pour chaque mesure, courte, avec un repère précis.
    for (const g of female.formGroups)
      for (const f of g.fields) {
        const hint = female.fieldHint(f.key);
        expect(hint.length, f.key).toBeGreaterThan(20);
        expect(hint.length, f.key).toBeLessThanOrEqual(90);
        expect(hint, f.key).toMatch(/\.$/);
      }
    expect(female.fieldHint('neck')).toMatch(/pomme d’Adam/);
    expect(female.fieldHint('leftThigh')).toBe(female.fieldHint('rightThigh'));
  });

  it('la même consigne en image : un mètre ruban par mesure, plus haut à la taille pour une femme', async () => {
    const { moves } = JSON.parse(
      readFileSync(resolve(__dirname, '../../apps/web/src/lib/mannequin/moves.json'), 'utf8'),
    ) as { moves: Record<string, unknown> };
    const male = await loaded([]);
    const female = await loaded([], {
      [STORAGE_KEYS.USER_PROFILE]: { version: 1, sex: 'female', heightCm: 165 },
    });
    const fields = male.formGroups.flatMap((g) => g.fields);
    const ids = (page: typeof male) => fields.map((f) => page.tapeId(f.key));
    for (const id of [...ids(male), ...ids(female)]) expect(moves, id).toHaveProperty(id);
    expect(new Set(ids(male)).size).toBe(11);
    expect(ids(male).filter((id) => !ids(female).includes(id))).toEqual(['tape-waist']);
    expect(female.tapeId('waist')).toBe('tape-waist-narrow');

    const waist = fields.find((f) => f.key === 'waist')!;
    expect(male.tapeFigure(waist)).toEqual({
      id: 'tape-waist',
      name: 'Où placer le ruban : Taille',
      tape: true,
    });
    // Une à la fois ; la toucher encore la referme, enregistrer ou annuler aussi.
    male.toggleTape('waist');
    male.toggleTape('neck');
    expect(male.tapeFor).toBe('neck');
    male.toggleTape('neck');
    expect(male.tapeFor).toBe('');
    male.toggleTape('waist');
    male.cancelEdit();
    expect(male.tapeFor).toBe('');
  });
});

describe('comparer deux dates', () => {
  it('paire par défaut, lignes « avant → après » et écart, puis le poids de chaque jour', async () => {
    const s = await loaded(
      [
        { id: 'a', date: localDay(-56), waist: 84.6, chest: 101 },
        { id: 'b', date: localDay(-28), waist: 83.8 },
        { id: 'c', date: localDay(0), waist: 82.2, chest: 102.6, hips: 96 },
      ],
      {
        [STORAGE_KEYS.BODYWEIGHT_ENTRIES]: [
          { date: localDay(-28), weight: 80.2 },
          { date: localDay(0), weight: 79.4 },
        ],
      },
    );
    expect(s.compareDates.map((d) => d.v)).toEqual([localDay(0), localDay(-28), localDay(-56)]);
    // Il y a 30 jours : la mesure d'il y a 28 jours ; puis la dernière.
    expect([s.cmpFrom, s.cmpTo]).toEqual([localDay(-28), localDay(0)]);
    expect(s.compareRows).toEqual([
      { key: 'waist', label: 'Taille', value: '83,8 → 82,2 cm', delta: '−1,6 cm' },
      { key: 'weight', label: 'Poids', value: '80,2 → 79,4 kg', delta: '−0,8 kg' },
    ]);
    // Deux gestes : choisir l'autre date.
    s.cmpFrom = localDay(-56);
    expect(s.compareRows.map((r) => [r.label, r.value, r.delta])).toEqual([
      ['Poitrine', '101 → 102,6 cm', '+1,6 cm'],
      ['Taille', '84,6 → 82,2 cm', '−2,4 cm'],
      ['Poids', '— → 79,4 kg', 'pesée manquante'],
    ]);
    // Une date choisie qui disparaît (suppression) : retour à la paire par défaut.
    s.entries = s.entries.filter((e) => e.id !== 'a');
    expect(s.cmpFrom).toBe(localDay(-28));
  });

  it('« Avant » plus récent que « Après » : les menus sont remis dans l’ordre', async () => {
    const s = await loaded([
      { id: 'a', date: localDay(-56), waist: 84.6 },
      { id: 'b', date: localDay(-28), waist: 83.8 },
      { id: 'c', date: localDay(0), waist: 82.2 },
    ]);
    s.cmpTo = localDay(-56);
    expect([s.cmpFrom, s.cmpTo]).toEqual([localDay(-56), localDay(-28)]);
    s.cmpFrom = localDay(0);
    expect([s.cmpFrom, s.cmpTo]).toEqual([localDay(-28), localDay(0)]);
    expect(s.compareRows[0]).toMatchObject({ value: '83,8 → 82,2 cm', delta: '−1,6 cm' });
  });

  it('moins de 2 dates : rien à comparer', async () => {
    const s = await loaded([{ id: 'a', date: localDay(0), waist: 82 }]);
    expect(s.compareDates).toHaveLength(1);
    expect(s.cmpFrom).toBe('');
    expect(s.compareRows).toEqual([]);
  });
});

describe('carte Photos de progrès', () => {
  it('nombre lu dans PROGRESS_PHOTOS ; pas d’anciennes photos : rien à afficher', async () => {
    const s = await loaded([], {
      [STORAGE_KEYS.PROGRESS_PHOTOS]: [
        { id: 'p1', takenAt: '2026-10-01T08:00:00Z' },
        { id: 'p2', takenAt: '2026-11-01T08:00:00Z' },
        { id: 'p3', takenAt: '2026-12-01T08:00:00Z' },
      ],
    });
    expect(s.progressPhotoCount).toBe(3);
    expect(s.progressPhotoText).toBe('3 photos');
    expect(s.photos).toEqual([]);
    stored.clear();
    const none = await loaded([]);
    expect(none.progressPhotoText).toBe("Aucune photo pour l'instant");
  });

  it('anciennes photos (clé séparée) : affichées, supprimables, rien de migré', async () => {
    const s = await loaded([], {
      [STORAGE_KEYS.MEASUREMENTS_PHOTOS]: [
        { id: 'o1', date: '2025-01-01', takenAt: '2025-01-01T08:00:00Z' },
        { id: 'o2', date: '2025-02-01', takenAt: '2025-02-01T08:00:00Z' },
      ],
      [STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('o1')]: { base64: 'data:image/jpeg;base64,AAA' },
      [STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('o2')]: { base64: 'data:image/jpeg;base64,BBB' },
    });
    expect(s.legacyPhotosLabel).toBe('Anciennes photos (2)');
    expect(s.photosDesc.map((p) => [p.id, p.base64])).toEqual([
      ['o2', 'data:image/jpeg;base64,BBB'],
      ['o1', 'data:image/jpeg;base64,AAA'],
    ]);
    expect(storage.set).not.toHaveBeenCalled();
    await s.deletePhoto('o1');
    expect(stored.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS)).toEqual([
      { id: 'o2', date: '2025-02-01', takenAt: '2025-02-01T08:00:00Z' },
    ]);
    expect(stored.has(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('o1'))).toBe(false);
    expect(stored.has(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('o2'))).toBe(true);
    expect(s.legacyPhotosLabel).toBe('Anciennes photos (1)');
  });

  it('tout premier format (image inline) : lu tel quel, la suppression ne perd pas les autres images', async () => {
    const s = await loaded([], {
      [STORAGE_KEYS.MEASUREMENTS_PHOTOS]: [
        { id: 'i1', date: '2025-01-01', takenAt: '2025-01-01T08:00:00Z', base64: 'data:x,1' },
        { id: 'i2', date: '2025-02-01', takenAt: '2025-02-01T08:00:00Z', base64: 'data:x,2' },
      ],
    });
    expect(s.photos.map((p) => p.base64)).toEqual(['data:x,1', 'data:x,2']);
    // Pas de migration à l'ouverture.
    expect(storage.set).not.toHaveBeenCalled();
    await s.deletePhoto('i1');
    expect(stored.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS)).toEqual([
      { id: 'i2', date: '2025-02-01', takenAt: '2025-02-01T08:00:00Z', base64: 'data:x,2' },
    ]);
  });
});

describe('anciennes photos : clé synchronisée intacte', () => {
  it('formats mêlés (fusion par id) : la suppression ne recopie pas les images des clés séparées', async () => {
    const meta = [
      { id: 'i1', date: '2025-01-01', takenAt: '2025-01-01T08:00:00Z', base64: 'data:x,1' },
      { id: 's1', date: '2025-02-01', takenAt: '2025-02-01T08:00:00Z' },
      { id: 's2', date: '2025-03-01', takenAt: '2025-03-01T08:00:00Z' },
    ];
    const s = await loaded([], {
      [STORAGE_KEYS.MEASUREMENTS_PHOTOS]: meta,
      [STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('s1')]: { base64: 'data:x,S1' },
      [STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('s2')]: { base64: 'data:x,S2' },
    });
    expect(s.photos.map((p) => p.base64)).toEqual(['data:x,1', 'data:x,S1', 'data:x,S2']);
    await s.deletePhoto('s1');
    // Chaque élément restant est réécrit tel qu'il était stocké : pas de base64 ajouté.
    expect(stored.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS)).toEqual([meta[0], meta[2]]);
    expect(stored.has(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('s1'))).toBe(false);
    expect(stored.has(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA('s2'))).toBe(true);
    await s.deletePhoto('i1');
    expect(stored.get(STORAGE_KEYS.MEASUREMENTS_PHOTOS)).toEqual([meta[2]]);
    expect(s.photos.map((p) => p.id)).toEqual(['s2']);
  });
});

describe('gabarit de saisie', () => {
  const html = readFileSync(
    resolve(__dirname, '../../apps/web/src/pages/mensurations.html'),
    'utf8',
  );

  it('le titre de la zone active défile sous la barre compacte (zone sûre incluse)', () => {
    expect(html).toMatch(
      /<h2\s+id="mens-active-title"[^>]*scroll-mt-\[calc\(env\(safe-area-inset-top\)\+3\.5rem\)\]/,
    );
  });

  it('− / + inactifs sans point de départ ; unité « cm » annoncée avec le nom du champ', () => {
    expect(html.match(/:disabled="!canStep\(f\.key\)"/g)).toHaveLength(2);
    expect(html).toMatch(/<span x-text="f\.label"><\/span><span class="sr-only"> en cm<\/span>/);
  });
});

describe('historique : actions derrière « Modifier »', () => {
  it('fermé par défaut, s’ouvre et se referme', async () => {
    const s = await loaded([{ id: 'a', date: '2026-10-01', waist: 84 }]);
    expect(s.listEditing).toBe(false);
    s.listEditing = !s.listEditing;
    expect(s.listEditing).toBe(true);
  });
});
