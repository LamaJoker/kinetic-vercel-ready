/**
 * Entrer dans la démo et en sortir : jamais par-dessus de vraies données, en un seul lot, et sans
 * rien laisser derrière (ce que l'app en a déduit, images des photos, alertes masquées, réglages
 * gardés hors de la base) ; ce que la personne a saisi elle-même est gardé, sauf demande.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS, isAutomaticKey } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';

const blobs = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  createStore: () => blobs,
  get: vi.fn(async (key: string) => blobs.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    blobs.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    blobs.delete(key);
  }),
}));

const { buildDemoData, loadDemoData, clearDemoData, demoExit, isDemoPhotoId } =
  await import('../../apps/web/src/lib/demo.js');

const NOW = new Date(2026, 8, 27, 12, 0);

beforeEach(() => blobs.clear());

describe('quitter la démo', () => {
  it('efface les images des photos de démo, pas celles de l’utilisateur', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    // Photos de démo migrées vers le store d'images à la première lecture.
    blobs.set('demo-photo-0', 'svg');
    blobs.set('demo-photo-3', 'svg');
    blobs.set('vraie-photo', 'jpeg');
    await clearDemoData(storage);
    expect([...blobs.keys()]).toEqual(['vraie-photo']);
    expect(await storage.get(STORAGE_KEYS.PROGRESS_PHOTOS)).toBeNull();
  });

  it('efface les alertes de plateau masquées pendant la démo', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    await storage.set(STORAGE_KEYS.PLATEAU_DISMISSED, { ohp: '2026-10-15T00:00:00.000Z' });
    await clearDemoData(storage);
    expect(await storage.get(STORAGE_KEYS.PLATEAU_DISMISSED)).toBeNull();
  });

  it('garde les masquages que l’utilisateur avait avant la démo', async () => {
    const storage = new InMemoryStorage();
    const mine = { squat: '2026-10-15T00:00:00.000Z' };
    await storage.set(STORAGE_KEYS.PLATEAU_DISMISSED, mine);
    expect(await loadDemoData(storage, NOW)).toBeGreaterThan(0);
    await clearDemoData(storage);
    expect(await storage.get(STORAGE_KEYS.PLATEAU_DISMISSED)).toEqual(mine);
  });

  it('démo d’une version antérieure (manifeste sans la clé) : retirée s’il ne reste aucune séance', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    // Avant, la liste ne contenait que les clés écrites par la démo elle-même.
    const manifest = (await storage.get<string[]>(STORAGE_KEYS.DEMO_MANIFEST))!;
    await storage.set(
      STORAGE_KEYS.DEMO_MANIFEST,
      manifest.filter((k) => storage.has(k)),
    );
    await storage.set(STORAGE_KEYS.PLATEAU_DISMISSED, { ohp: '2026-10-15T00:00:00.000Z' });
    await clearDemoData(storage);
    expect(await storage.get(STORAGE_KEYS.PLATEAU_DISMISSED)).toBeNull();
  });

  it('identifiants des photos de démo', () => {
    expect(isDemoPhotoId('demo-photo-2')).toBe(true);
    expect(isDemoPhotoId('photo-123')).toBe(false);
    expect(isDemoPhotoId(undefined)).toBe(false);
  });

  it('F10 : les saisies réelles faites pendant la démo sont gardées (pesée, repas, mensuration, photo)', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    const today = '2026-09-27';
    const withReal = async <T>(key: string, add: T) => {
      const cur = (await storage.get<T[]>(key)) ?? [];
      await storage.set(key, [...cur.filter((e) => (e as { date?: string }).date !== today), add]);
    };
    // Pesée réelle du jour (remplace celle de la démo pour la même date) et autres saisies.
    await withReal(STORAGE_KEYS.BODYWEIGHT_ENTRIES, {
      date: today,
      weight: 82.4,
      bodyFatPct: null,
      note: null,
    });
    await withReal(STORAGE_KEYS.MEASUREMENTS_ENTRIES, { id: 'm-vraie', date: today, waist: 84 });
    await withReal(STORAGE_KEYS.NUTRITION_LOG(today), {
      id: 'meal-vrai',
      mealName: 'Dîner',
      loggedAt: '2026-09-27T19:00:00.000Z',
      items: [],
    });
    await withReal(STORAGE_KEYS.PROGRESS_PHOTOS, { id: 'vraie-photo', takenAt: today });
    blobs.set('vraie-photo', 'jpeg');

    await clearDemoData(storage);

    expect(await storage.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual([
      { date: today, weight: 82.4, bodyFatPct: null, note: null },
    ]);
    expect(await storage.get(STORAGE_KEYS.MEASUREMENTS_ENTRIES)).toEqual([
      { id: 'm-vraie', date: today, waist: 84 },
    ]);
    expect(
      (await storage.get<Array<{ id: string }>>(STORAGE_KEYS.NUTRITION_LOG(today)))?.map(
        (m) => m.id,
      ),
    ).toEqual(['meal-vrai']);
    expect(await storage.get(STORAGE_KEYS.PROGRESS_PHOTOS)).toEqual([
      { id: 'vraie-photo', takenAt: today },
    ]);
    expect(blobs.has('vraie-photo')).toBe(true);
    // Ce qui ne vient que de la démo part toujours.
    expect(await storage.get(STORAGE_KEYS.DEMO_MANIFEST)).toBeNull();
    expect(await storage.get(STORAGE_KEYS.USER_PROFILE)).toBeNull();
    expect((await storage.keys()).filter((k) => k.startsWith('kinetic:training:session:'))).toEqual(
      [],
    );
  });

  it('F10 : sans saisie réelle, toutes les clés de la démo sont retirées', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    await clearDemoData(storage);
    expect(storage.size).toBe(0);
  });

  it('F10 : démo d une version antérieure (pesées non marquées) : pesées retirées comme avant', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    const bw = (await storage.get<Array<Record<string, unknown>>>(
      STORAGE_KEYS.BODYWEIGHT_ENTRIES,
    ))!;
    await storage.set(
      STORAGE_KEYS.BODYWEIGHT_ENTRIES,
      bw.map(({ demo: _d, ...rest }) => rest),
    );
    await clearDemoData(storage);
    expect(await storage.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toBeNull();
  });
});

describe('entrer dans la démo', () => {
  it('jamais par-dessus de vraies données : une séance, ou une clé qu’elle écrirait', async () => {
    const real: Array<[string, unknown]> = [
      [
        STORAGE_KEYS.TRAINING_SESSION('vraie'),
        { id: 'vraie', startedAt: '2026-09-01T10:00:00Z', entries: [] },
      ],
      [STORAGE_KEYS.USER_PROFILE, { version: 1, weightKg: 70 }],
      [STORAGE_KEYS.BODYWEIGHT_ENTRIES, [{ date: '2026-09-01', weight: 70 }]],
      [STORAGE_KEYS.NUTRITION_LOG('2026-09-26'), [{ id: 'repas' }]],
    ];
    for (const [key, value] of real) {
      const storage = new InMemoryStorage();
      await storage.set(key, value);
      expect(await loadDemoData(storage, NOW), key).toBe(0);
      expect(storage.snapshot(), key).toEqual({ [key]: value });
    }
  });

  it('en un seul lot, liste comprise : app fermée au milieu, il n’y a rien', async () => {
    const storage = new InMemoryStorage();
    storage.set = async (key: string) => Promise.reject(new Error(`écriture isolée : ${key}`));
    storage.setMany = async () => Promise.reject(new DOMException('quota', 'QuotaExceededError'));
    await expect(loadDemoData(storage, NOW)).rejects.toThrow('quota');
    expect(storage.size).toBe(0);
  });
});

describe('sortir de la démo sans rien laisser', () => {
  let device: Map<string, string>;
  beforeEach(() => {
    device = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => device.get(k) ?? null,
      setItem: (k: string, v: string) => void device.set(k, v),
      removeItem: (k: string) => void device.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  /** Ce que l'app écrit en parcourant la démo (relevé au navigateur, page par page). */
  const DERIVED: Array<[string, unknown]> = [
    [STORAGE_KEYS.ACHIEVEMENTS_UNLOCKED, [{ id: 'first_session', unlockedAt: '2026-09-27' }]],
    [STORAGE_KEYS.AWARDED_IDS, ['bonus-2026-09-27']],
    [STORAGE_KEYS.COMPLETED_KEYS, ['water:2026-09-27']],
    [STORAGE_KEYS.GOALS_WEEKLY, { week: '2026-W39', sessions: 3 }],
    [STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS, ['2026-09-20']],
    [STORAGE_KEYS.NUTRITION_PLAN, { macros: { proteinG: 160 } }],
    [STORAGE_KEYS.NUTRITION_UNLOGGABLE, { '2026-09-26': { off: true } }],
    [STORAGE_KEYS.PROGRAM_ONE_RMS, { bp: 100 }],
    [STORAGE_KEYS.ACTIVE_PROGRAM, { id: 'ppl' }],
    [STORAGE_KEYS.STRENGTH_SCORE_PROFILE, { bw: 80, sex: 'male' }],
    [STORAGE_KEYS.PROGRAM_TODO_STATUS('2026-09-27'), { squat: true }],
    [STORAGE_KEYS.PROGRAM_COMPLETED_DAYS('2026-W39'), [1, 3]],
    [STORAGE_KEYS.VITALITE_DONE('2026-09-27'), ['water']],
    [STORAGE_KEYS.XP_EARNED('2026-09-27'), 40],
  ];
  const AUTOMATIC: Array<[string, unknown]> = [
    [STORAGE_KEYS.SCHEMA_VERSION, 7],
    [STORAGE_KEYS.TRAINING_EXERCISES, [{ id: 'bp' }]],
  ];
  const fill = async (storage: InMemoryStorage, entries: Array<[string, unknown]>) => {
    for (const [key, value] of entries) await storage.set(key, value);
  };

  it('ce que l’app a déduit de la démo part avec elle', async () => {
    const storage = new InMemoryStorage();
    await fill(storage, AUTOMATIC);
    const empty = storage.snapshot();
    await loadDemoData(storage, NOW);
    await fill(storage, DERIVED);
    await storage.set(STORAGE_KEYS.TRAINING_ACTIVE_SESSION, { v: 1 });
    await clearDemoData(storage);
    expect(storage.snapshot()).toEqual(empty);
  });

  it('… même écrit pendant la lecture (succès débloqués à la première ouverture)', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    // Le Profil ouvert aussitôt : l'app écrit ce qu'elle déduit de la démo au milieu du tri.
    const read = storage.get.bind(storage);
    let late = false;
    storage.get = async <T>(key: Parameters<typeof read>[0]): Promise<T | null> => {
      if (!late && key === STORAGE_KEYS.BODYWEIGHT_ENTRIES) {
        late = true;
        await storage.set(STORAGE_KEYS.ACHIEVEMENTS_UNLOCKED, { first: '2026-09-27' });
      }
      return read<T>(key);
    };
    const { storage: left, commit } = await demoExit(storage);
    expect(late).toBe(true);
    // Rien n'a été saisi : « Effacer aussi ce que j'ai ajouté » n'a pas à être proposé.
    expect((await left.keys()).filter((key) => !isAutomaticKey(key))).toEqual([]);
    await commit();
    expect(await storage.get(STORAGE_KEYS.ACHIEVEMENTS_UNLOCKED)).toBeNull();
  });

  it('… mais jamais ce qui existait avant elle', async () => {
    const storage = new InMemoryStorage();
    const mine: Array<[string, unknown]> = [
      [STORAGE_KEYS.VITALITE_DONE('2026-09-26'), ['stretch']],
      [STORAGE_KEYS.PROGRAM_ONE_RMS, { sq: 140 }],
    ];
    await fill(storage, mine);
    const before = storage.snapshot();
    expect(await loadDemoData(storage, NOW)).toBeGreaterThan(0);
    await clearDemoData(storage);
    expect(storage.snapshot()).toEqual(before);
  });

  it('réglages gardés hors de la base : ceux de la démo partent, les vrais restent', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    device.set(STORAGE_KEYS.DELOAD_WEEK, '{"startedAt":"2026-09-21"}');
    device.set(STORAGE_KEYS.BACKUP_LAST_AT, '2026-09-27T10:00:00.000Z');
    device.set(STORAGE_KEYS.YEAR_STORY_SEEN, '2026');
    device.set(STORAGE_KEYS.ONBOARDED_HINT, '1');
    device.set(STORAGE_KEYS.HOME_TOP, '512');
    device.set(STORAGE_KEYS.THEME_MODE, 'light');
    await clearDemoData(storage);
    expect([...device]).toEqual([[STORAGE_KEYS.THEME_MODE, 'light']]);
  });

  it('en un seul lot, la liste retirée en dernier : app fermée au milieu, la démo reste reconnue', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    const lots: string[][] = [];
    storage.set = async (key: string) => Promise.reject(new Error(`écriture isolée : ${key}`));
    storage.remove = async (key: string) => Promise.reject(new Error(`retrait isolé : ${key}`));
    storage.setMany = async (writes) => void lots.push(writes.map((w) => w.key));
    await clearDemoData(storage);
    expect(lots).toHaveLength(1);
    expect(lots[0]?.at(-1)).toBe(STORAGE_KEYS.DEMO_MANIFEST);
  });

  it('« Effacer aussi ce que j’ai ajouté » : comme une app jamais ouverte, images comprises', async () => {
    const storage = new InMemoryStorage();
    await fill(storage, AUTOMATIC);
    const empty = storage.snapshot();
    await loadDemoData(storage, NOW);
    const photos = (await storage.get<object[]>(STORAGE_KEYS.PROGRESS_PHOTOS))!;
    await fill(storage, [
      [STORAGE_KEYS.PROGRESS_PHOTOS, [...photos, { id: 'vraie-photo', takenAt: '2026-09-27' }]],
      [STORAGE_KEYS.TRAINING_SESSION('essai'), { id: 'essai', entries: [] }],
      [STORAGE_KEYS.NUTRITION_PREFS, { mealsPerDay: 5 }],
    ]);
    blobs.set('vraie-photo', 'jpeg');
    blobs.set('demo-photo-0', 'svg');

    // Sortie ordinaire : la séance, le réglage et la photo resteraient. Rien n'est encore retiré.
    const { storage: kept } = await demoExit(storage);
    expect((await kept.keys()).filter((k) => !isAutomaticKey(k)).sort()).toEqual([
      STORAGE_KEYS.NUTRITION_PREFS,
      STORAGE_KEYS.PROGRESS_PHOTOS,
      STORAGE_KEYS.TRAINING_SESSION('essai'),
    ]);
    expect(storage.has(STORAGE_KEYS.DEMO_MANIFEST)).toBe(true);
    expect(blobs.size).toBe(2);

    await clearDemoData(storage, true);
    expect(storage.snapshot()).toEqual(empty);
    expect(blobs.size).toBe(0);
  });

  it('sans démo, « tout effacer » ne touche à rien', async () => {
    const storage = new InMemoryStorage();
    await storage.set(STORAGE_KEYS.TRAINING_SESSION('vraie'), { id: 'vraie', entries: [] });
    device.set(STORAGE_KEYS.BACKUP_LAST_AT, '2026-09-27T10:00:00.000Z');
    const before = storage.snapshot();
    await clearDemoData(storage, true);
    expect(storage.snapshot()).toEqual(before);
    expect(device.size).toBe(1);
  });

  it('chaque donnée de l’app est rangée : écrite par la démo, partie avec elle, ou gardée exprès', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, NOW);
    const manifest = (await storage.get<string[]>(STORAGE_KEYS.DEMO_MANIFEST))!;
    // Saisies et réglages de la personne : gardés à la sortie (« Effacer aussi ce que j'ai ajouté »).
    const KEPT = [
      'AVAILABLE_EQUIPMENT',
      'AVATAR',
      'HEALTH_ACTIVITIES',
      'LOAD_CAPS',
      'MEASUREMENTS_PHOTOS',
      'NUTRITION_CUSTOM_FOODS',
      'NUTRITION_PREFS',
      'PLATE_PREFS',
      'PREF_UNIT',
      'PROFILE',
      'TRAINING_CUSTOM_EXERCISES',
      'TRAINING_TEMPLATES',
      'VITALITE_CUSTOM_TASKS',
      'VITALITE_HIDDEN_TASKS',
      'VITALITE_TASKS',
      'VITALITE_TASK_EDITS',
      'WELLNESS_WATER_PREFS',
      // Anciennes clés que plus rien n'écrit.
      'GOALS',
      'NOTIFICATIONS_ENABLED',
      'PROGRAM',
      'TRAINING_SESSIONS',
    ];
    // Propres à l'appareil (synchro, reprise d'une ancienne base, annulation d'une restauration,
    // clé Garmin), ou retirée à part (séance en cours).
    const DEVICE =
      /^(SYNC_|ITEM_TOMBSTONES|DEVICE_|GARMIN_|BACKUP_RESTORE_UNDO|TRAINING_ACTIVE_SESSION)/;
    const source = readFileSync(
      resolve(__dirname, '../../packages/core/src/constants/storage-keys.ts'),
      'utf8',
    );
    const unsorted = Object.entries(STORAGE_KEYS).filter(([name, key]) => {
      if (typeof key !== 'string' || name.startsWith('EVENT_') || DEVICE.test(name)) return false;
      if (key === STORAGE_KEYS.DEMO_MANIFEST || key === STORAGE_KEYS.TRAINING_SESSION_PREFIX)
        return false;
      if (inBrowserStorage(source, name)) return false;
      return !manifest.includes(key) && !isAutomaticKey(key) && !KEPT.includes(name);
    });
    expect(unsorted.map(([name]) => name)).toEqual([]);
    // Et rien n'est à la fois gardé et retiré.
    for (const name of KEPT)
      expect(manifest, name).not.toContain(STORAGE_KEYS[name as keyof typeof STORAGE_KEYS]);
    expect(buildDemoData(NOW).values.length).toBeGreaterThan(0);
  });
});

/** Clé de localStorage ou de sessionStorage, d'après le commentaire qui l'accompagne. */
function inBrowserStorage(source: string, name: string): boolean {
  const lines = source.split('\n');
  const at = lines.findIndex((l) => l.trim().startsWith(`${name}:`));
  let from = at;
  // Commentaire placé juste au-dessus (/** … */ ou //), sinon en bout de ligne.
  while (/^\s*(\*|\/\*\*|\/\/)/.test(lines[from - 1] ?? '')) from--;
  return /localStorage|sessionStorage|'system'|'simple'/.test(lines.slice(from, at + 1).join('\n'));
}
