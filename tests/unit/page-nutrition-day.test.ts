/**
 * Page Nutrition — jour affiché : naviguer d'un jour à l'autre (bornes, lien
 * `?date=`), libellés et bandeau, toutes les écritures sur le jour AFFICHÉ (ajout,
 * favori, copie de la veille, annulation, suppression), minuit passé page ouverte ;
 * historique : lien « Modifier ce jour ».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => (stored.has(k) ? structuredClone(stored.get(k)) : null)),
  set: vi.fn(async (k: string, v: unknown) => void stored.set(k, structuredClone(v))),
  remove: vi.fn(),
  keys: vi.fn(async () => [...stored.keys()]),
  clear: vi.fn(),
};

vi.mock('../../apps/web/src/deps', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/openfoodfacts.js', () => ({
  normalizeBarcode: (raw: string) => raw,
  fetchFoodByBarcode: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/barcode-camera', () => ({
  cameraScanSupported: () => false,
  scanBarcodeWithCamera: vi.fn(),
  cameraScanMessage: () => '',
}));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
const notifySpy = vi.fn();
vi.mock('../../apps/web/src/lib/notify', () => ({
  notify: (...a: unknown[]) => notifySpy(...a),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));

// Store réel, servi par Alpine.store('nutrition').
import { nutritionStore, type LoggedMeal } from '../../apps/web/src/stores/nutrition.js';
let store: ReturnType<typeof nutritionStore>;
vi.mock('alpinejs', () => ({ default: { store: () => store } }));

import { STORAGE_KEYS } from '@kinetic/core';
import { nutrition, nutritionDayPath } from '../../apps/web/src/pages/nutrition.page.js';
import { dayEditLink, dayRowView } from '../../apps/web/src/pages/nutrition-history.page.js';

const TODAY = '2026-12-02';
const YESTERDAY = '2026-12-01';
const BEFORE = '2026-11-30';
const TOMORROW = '2026-12-03';
const LOG = STORAGE_KEYS.NUTRITION_LOG;
const PLAN = {
  bmrKcal: 1800,
  tdeeKcal: 2700,
  targetKcal: 2500,
  macros: { kcal: 2500, proteinG: 160, carbsG: 300, fatG: 70, fiberG: 30, waterMl: 2500 },
  notes: [],
  weeklyFatLossG: null,
};

const egg = { name: 'Œuf', kcalPer100: 150, proteinPer100: 12, carbsPer100: 1, fatPer100: 10 };
const rice = { name: 'Riz', kcalPer100: 130, proteinPer100: 3, carbsPer100: 28, fatPer100: 0.3 };
const meal = (name: string, food = egg, grams = 100): LoggedMeal => ({
  id: `m-${name}`,
  mealName: name,
  loggedAt: 'x',
  items: [{ food, grams }],
});
const names = (log: unknown) => ((log as LoggedMeal[] | null) ?? []).map((m) => m.mealName);

let listeners: Map<string, () => void>;
let location: { pathname: string; search: string };
const replaceState = vi.fn((_s: unknown, _t: string, url: string) => {
  const [p, q] = url.split('?');
  location.pathname = p!;
  location.search = q ? `?${q}` : '';
});

async function openPage(search = '') {
  location.search = search;
  const p = nutrition();
  await p.init();
  return p;
}

beforeEach(() => {
  stored.clear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 2, 10, 0));
  store = nutritionStore();
  listeners = new Map();
  location = { pathname: '/nutrition', search: '' };
  vi.stubGlobal('window', {
    location,
    history: { state: { kIdx: 3 }, replaceState },
    addEventListener: (t: string, fn: () => void) => listeners.set(t, fn),
    removeEventListener: (t: string) => listeners.delete(t),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ json: async () => [] })),
  );
  stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
  stored.set(LOG(TODAY), [meal('Midi')]);
  stored.set(LOG(YESTERDAY), [meal('Soir', rice, 200)]);
  stored.set(LOG(BEFORE), [meal('Matin', egg, 50)]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ouverture de la page', () => {
  const PROFILE = {
    ...{ sex: 'male', ageYears: 30, heightCm: 180, weightKg: 80, bodyFatPct: null },
    ...{ activity: 'moderate', goal: 'maintain' },
  };

  it('tout est lu en une fois : rien à redessiner entre deux lectures', async () => {
    let arrive = (): void => undefined;
    const held = new Promise<void>((done) => (arrive = done));
    const asked: string[] = [];
    const read = storage.get.getMockImplementation()!;
    storage.get.mockImplementation(async (key) => {
      asked.push(key);
      await held;
      return read(key);
    });
    try {
      const p = nutrition();
      const opening = p.init();
      await new Promise((done) => setTimeout(done, 20));
      const first = asked.length;
      expect(asked).toEqual(
        expect.arrayContaining([
          STORAGE_KEYS.NUTRITION_PLAN,
          STORAGE_KEYS.USER_PROFILE,
          STORAGE_KEYS.NUTRITION_FAVORITES,
          STORAGE_KEYS.BODYWEIGHT_ENTRIES,
          LOG(TODAY),
          LOG(BEFORE),
        ]),
      );
      arrive();
      await opening;
      expect(asked).toHaveLength(first);
      expect(store.consumed.kcal).toBe(150);
    } finally {
      storage.get.mockImplementation(read);
    }
  });

  it('plan recalculé à chaque visite, enregistré seulement s’il a changé', async () => {
    const written = () =>
      storage.set.mock.calls.filter(([key]) => key === STORAGE_KEYS.NUTRITION_PLAN).length;
    stored.set(STORAGE_KEYS.USER_PROFILE, PROFILE);
    await openPage();
    const kcal = store.plan!.targetKcal;
    expect(kcal).not.toBe(PLAN.targetKcal); // l'ancien plan ne correspondait plus au profil
    expect(written()).toBe(1);
    store = nutritionStore();
    await openPage();
    expect([store.plan!.targetKcal, written()]).toEqual([kcal, 1]);
    stored.set(STORAGE_KEYS.USER_PROFILE, { ...PROFILE, weightKg: 70 });
    await openPage();
    expect(store.plan!.targetKcal).toBeLessThan(kcal);
    expect(written()).toBe(2);
  });
});

describe('navigation entre les jours', () => {
  it('ouvre aujourd’hui ; précédent → hier (bandeau, titre, journal), retour à aujourd’hui', async () => {
    const p = await openPage();
    expect(p.shownDay).toBe(TODAY);
    expect(p.isToday).toBe(true);
    expect(p.dayTitle).toBe("Aujourd'hui");
    expect(p.journalTitle).toBe('Journal du jour');
    expect(p.dayBannerTitle).toBe('');
    expect(p.copyPrevText).toBe('Copier le repas d’hier');
    expect(p.sections.find((s) => s.mealName === 'Midi')?.items).toHaveLength(1);

    p.shiftDay(-1);
    await vi.waitFor(() => expect(names(store.dayLog)).toEqual(['Soir']));
    expect(p.dayTitle).toBe('Hier');
    expect(p.dayAnnounce).toBe('Journal : Hier');
    expect(p.journalTitle).toBe("Journal d'hier");
    expect(p.dayBannerTitle).toBe("Tu modifies le journal d'hier");
    expect(p.dayBannerNote).toContain('plan actuel');
    expect(p.copyPrevText).toBe('Copier le repas de la veille');
    expect(p.copyPrevAria('Matin')).toBe('Copier le repas de la veille dans Matin');
    expect(location.search).toBe(`?date=${YESTERDAY}`);
    // Totaux du jour affiché, objectif du plan actuel.
    expect(store.consumed.kcal).toBe(260);
    // La veille d'hier (avant-hier) propose « Copier » pour le repas Matin.
    await vi.waitFor(() =>
      expect(p.sections.find((s) => s.mealName === 'Matin')?.canCopyYesterday).toBe(true),
    );
    // Aujourd'hui intact.
    expect(names(store.todayLog)).toEqual(['Midi']);

    p.goToday();
    await vi.waitFor(() => expect(names(store.dayLog)).toEqual(['Midi']));
    expect(p.isToday).toBe(true);
    expect(location.search).toBe('');
    expect(location.pathname).toBe('/nutrition');
  });

  it('jour à venir : « Demain », repas prévus, « prévu » sous l’anneau', async () => {
    const p = await openPage();
    p.shiftDay(1);
    await vi.waitFor(() => expect(p.shownDay).toBe(TOMORROW));
    expect(p.isPlanned).toBe(true);
    expect(p.dayTitle).toBe('Demain');
    expect(p.journalTitle).toBe('Repas prévus');
    expect(p.consumedLabel).toBe('Prévu');
    expect(p.dayAnnounce).toBe('Demain, repas prévus');
    expect(p.dayBannerTitle).toBe('Repas prévus de demain');
  });

  it('jour passé lointain : « Journal du lun. 30 nov. »', async () => {
    const p = await openPage(`?date=${BEFORE}`);
    expect(p.shownDay).toBe(BEFORE);
    expect(p.journalTitle).toBe('Journal du lun. 30 nov.');
    expect(p.consumedLabel).toBe('Consommé');
  });

  it('lien ?date= : ouvert tel quel, ramené dans les bornes, invalide → aujourd’hui', async () => {
    expect((await openPage(`?date=${YESTERDAY}`)).shownDay).toBe(YESTERDAY);
    expect((await openPage('?date=2030-01-01')).shownDay).toBe('2026-12-16');
    expect((await openPage('?date=2019-05-05')).shownDay).toBe('2025-12-02');
    expect((await openPage('?date=demain')).shownDay).toBe(TODAY);
  });

  it('bornes : précédent désactivé à un an, suivant à 14 jours', async () => {
    const p = await openPage('?date=2025-12-02');
    expect(p.prevDisabled).toBe(true);
    expect(p.nextDisabled).toBe(false);
    p.shiftDay(-1);
    expect(p.shownDay).toBe('2025-12-02');
    await p.openDay('2026-12-16');
    expect(p.nextDisabled).toBe(true);
    expect(p.dayMin).toBe('2025-12-02');
    expect(p.dayMax).toBe('2026-12-16');
  });

  it('sélecteur de date : un jour choisi l’ouvre, un champ vidé ne change rien', async () => {
    const p = await openPage();
    p.pickDay('');
    expect(p.shownDay).toBe(TODAY);
    p.pickDay(BEFORE);
    await vi.waitFor(() => expect(names(store.dayLog)).toEqual(['Matin']));
    // showPicker absent ou refusé : pas d'exception.
    expect(() => p.openPicker({ target: {} } as unknown as Event)).not.toThrow();
    const showPicker = vi.fn(() => {
      throw new Error('NotAllowedError');
    });
    expect(() => p.openPicker({ target: { showPicker } } as unknown as Event)).not.toThrow();
    expect(showPicker).toHaveBeenCalled();
  });

  it('nutritionDayPath : /nutrition aujourd’hui, sinon ?date=', () => {
    expect(nutritionDayPath(TODAY, TODAY)).toBe('/nutrition');
    expect(nutritionDayPath(YESTERDAY, TODAY)).toBe('/nutrition?date=2026-12-01');
  });

  it('adresse intacte hors de /nutrition (page quittée entre-temps)', async () => {
    const p = await openPage();
    location.pathname = '/';
    replaceState.mockClear();
    await p.openDay(YESTERDAY);
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe('écritures sur le jour affiché', () => {
  it('ajout manuel sur hier : enregistré hier, absent d’aujourd’hui, notification datée', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    p.newMeal = {
      mealName: 'Collation',
      name: 'Yaourt',
      grams: 125,
      kcal: 60,
      protein: 5,
      carbs: 4,
      fat: 3,
    };
    await p.logFood();
    expect(names(stored.get(LOG(YESTERDAY)))).toEqual(['Soir', 'Collation']);
    expect(names(stored.get(LOG(TODAY)))).toEqual(['Midi']);
    expect(notifySpy).toHaveBeenCalledWith('success', 'Yaourt ajouté · Hier ✓');
    expect(p.sheetTitle).toBe('Ajouter un aliment · Hier');
    await p.openDay(TODAY);
    expect(p.sheetTitle).toBe('Ajouter un aliment');
  });

  it('ajout rapide (récent, favori) et annulation : sur le jour du geste, même après changement de jour', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    p.recents = [{ food: rice, grams: 80, usedAt: 'x' }];
    p.favorites = [egg];
    p.newMeal.mealName = 'Midi';
    await p.quickAddRecent(0);
    await p.quickAddFavorite(0);
    const yLog = stored.get(LOG(YESTERDAY)) as LoggedMeal[];
    expect(yLog.find((m) => m.mealName === 'Midi')!.items.map((i) => i.food.name)).toEqual([
      'Riz',
      'Œuf',
    ]);
    expect(names(stored.get(LOG(TODAY)))).toEqual(['Midi']);
    expect((stored.get(LOG(TODAY)) as LoggedMeal[])[0]!.items).toHaveLength(1);

    // « Annuler » encore affiché : un ajout de plus, puis annulation → hier rétabli.
    await p.quickAddRecent(0);
    expect(p.undoDay).toBe(YESTERDAY);
    await p.undoLast();
    expect(
      (stored.get(LOG(YESTERDAY)) as LoggedMeal[]).find((m) => m.mealName === 'Midi')!.items,
    ).toHaveLength(2);
    expect((stored.get(LOG(TODAY)) as LoggedMeal[])[0]!.items).toHaveLength(1);
  });

  it('annulation après un changement de jour : rétablit le jour du geste, pas le jour affiché', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    p.recents = [{ food: rice, grams: 80, usedAt: 'x' }];
    p.newMeal.mealName = 'Soir';
    await p.quickAddRecent(0);
    const undo = { log: p.undoLog, day: p.undoDay };
    // Le changement de jour retire « Annuler » de l'écran…
    await p.openDay(TODAY);
    expect(p.undoLog).toBeNull();
    // …et même rappelé, il viserait hier (jour du geste).
    p.undoLog = undo.log;
    p.undoDay = undo.day;
    await p.undoLast();
    expect((stored.get(LOG(YESTERDAY)) as LoggedMeal[])[0]!.items).toHaveLength(1);
    expect(names(stored.get(LOG(TODAY)))).toEqual(['Midi']);
  });

  it('corbeille : « Annuler » remet l’aliment à sa place', async () => {
    const p = await openPage();
    p.newMeal.mealName = 'Midi';
    p.favorites = [egg];
    await p.quickAddFavorite(0);
    const before = structuredClone(stored.get(LOG(TODAY)));
    await p.removeItem('Midi', 0);
    expect((stored.get(LOG(TODAY)) as LoggedMeal[])[0]!.items).toHaveLength(1);
    expect(p.undoLabel).toMatch(/ retiré$/);
    await p.undoLast();
    expect(stored.get(LOG(TODAY))).toEqual(before);
    // Rang inconnu : ni retrait, ni « Annuler » fantôme.
    await p.removeItem('Midi', 9);
    expect(p.undoLog).toBeNull();
  });

  it('un « Annuler » resté à l’écran n’efface pas ce qui est noté ensuite', async () => {
    const p = await openPage();
    p.favorites = [egg];
    p.newMeal.mealName = 'Midi';
    await p.quickAddFavorite(0);
    expect(p.undoLog).not.toBeNull();
    // Dans les 6 secondes : un aliment noté dans la feuille.
    Object.assign(p.newMeal, { name: 'Gratin', grams: 200, kcal: 120 });
    await p.logFood();
    await p.undoLast();
    const items = (stored.get(LOG(TODAY)) as LoggedMeal[]).flatMap((m) => m.items);
    expect(items.map((i) => i.food.name)).toContain('Gratin');
  });

  it('copier le repas de la veille : d’avant-hier vers hier', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    await p.copyYesterday('Matin');
    expect(names(stored.get(LOG(YESTERDAY)))).toEqual(['Soir', 'Matin']);
    expect(p.undoLabel).toBe('Repas de la veille copié (1 aliment) · Hier');
    await p.copyYesterday('Goûter');
    expect(notifySpy).toHaveBeenCalledWith('info', 'Aucun repas « Goûter » la veille.');
  });

  it('copie depuis un autre jour : vers le jour affiché, source jusqu’aux jours prévus', async () => {
    stored.set(LOG(TOMORROW), [meal('Prévu', rice, 300)]);
    const p = await openPage();
    await p.openCopy('Soir');
    expect(p.copyDate).toBe(YESTERDAY);
    expect(p.copyDayLabel).toBe('Hier');
    p.shiftCopyDay(1);
    p.shiftCopyDay(1);
    await vi.waitFor(() => expect(p.copyMeals.map((m) => m.mealName)).toEqual(['Prévu']));
    expect(p.copyDayLabel).toBe('Demain');
    await p.copyFrom('Prévu');
    const today = stored.get(LOG(TODAY)) as LoggedMeal[];
    expect(today.find((m) => m.mealName === 'Soir')!.items[0]!.grams).toBe(300);
    // Bornes de la source : rien après 14 jours.
    p.copyDate = '2026-12-16';
    expect(p.copyAtEnd).toBe(true);
    p.shiftCopyDay(1);
    expect(p.copyDate).toBe('2026-12-16');
  });

  it('copie depuis un autre jour quand hier est affiché : la source par défaut est avant-hier', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    await p.openCopy('Matin');
    expect(p.copyDate).toBe(BEFORE);
    await p.copyFrom('Matin');
    expect(names(stored.get(LOG(YESTERDAY)))).toEqual(['Soir', 'Matin']);
    expect(names(stored.get(LOG(TODAY)))).toEqual(['Midi']);
  });

  it('menu d’un aliment (appui long) : retirer et ajouter encore sur le jour affiché', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    let items: Array<{ label: string; run: () => unknown }> = [];
    p.itemMenu({ show: (list: typeof items) => (items = list) } as never, 'Soir', 0);
    await items.find((i) => i.label === 'Ajouter encore')!.run();
    expect((stored.get(LOG(YESTERDAY)) as LoggedMeal[])[0]!.items).toHaveLength(2);
    // Le jour affiché change avant le geste : le retrait vise toujours hier.
    await p.openDay(TODAY);
    await items.find((i) => i.label === 'Retirer du repas')!.run();
    expect((stored.get(LOG(YESTERDAY)) as LoggedMeal[])[0]!.items).toHaveLength(1);
    expect(names(stored.get(LOG(TODAY)))).toEqual(['Midi']);
  });

  it('« Annuler » dit le jour visé hors d’aujourd’hui ; rien d’ajouté aujourd’hui', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    p.recents = [{ food: rice, grams: 80, usedAt: 'x' }];
    p.newMeal.mealName = 'Soir';
    await p.quickAddRecent(0);
    expect(p.undoLabel).toBe('Riz ajouté · Hier');
    await p.openDay(TODAY);
    await p.quickAddRecent(0);
    expect(p.undoLabel).toBe('Riz ajouté');
  });

  it('notification d’ajout : le jour du geste, même si l’on change de jour pendant l’écriture', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    p.newMeal = {
      mealName: 'Soir',
      name: 'Pomme',
      grams: 150,
      kcal: 52,
      protein: 0,
      carbs: 14,
      fat: 0,
    };
    const logging = p.logFood();
    const moving = p.openDay(TODAY);
    await Promise.all([logging, moving]);
    expect(notifySpy).toHaveBeenCalledWith('success', 'Pomme ajouté · Hier ✓');
    expect(names(stored.get(LOG(TODAY)))).toEqual(['Midi']);
  });

  it('« + Ajouter » sur un autre jour garde le dernier repas choisi (pas celui de l’heure)', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    p.openAdd('Dîner');
    p.closeSheet();
    p.openAdd('');
    expect(p.newMeal.mealName).toBe('Dîner');
    await p.openDay(TODAY);
    p.openAdd('');
    expect(p.newMeal.mealName).toBe('Matin'); // 10 h : repas de l'heure, comme avant
  });

  it('changement de jour : la veille de l’ancien jour ne sert plus à « Copier » pendant la lecture', async () => {
    const p = await openPage();
    expect(names(p.yesterdayLog)).toEqual(['Soir']);
    const opening = p.openDay(YESTERDAY);
    expect(p.yesterdayLog).toEqual([]);
    await opening;
    expect(names(p.yesterdayLog)).toEqual(['Matin']);
  });

  it('copie : une date tapée hors des bornes est ramenée à la plus proche', async () => {
    const p = await openPage();
    await p.openCopy('Soir');
    p.copyDate = '2027-06-01';
    await p.loadCopyDay();
    expect(p.copyDate).toBe('2026-12-16');
  });
});

describe('minuit, page ouverte', () => {
  it('qui suivait aujourd’hui passe au nouveau jour', async () => {
    const p = await openPage();
    vi.setSystemTime(new Date(2026, 11, 3, 0, 1));
    listeners.get(STORAGE_KEYS.EVENT_NEW_DAY)!();
    await vi.waitFor(() => expect(p.shownDay).toBe(TOMORROW));
    expect(p.today).toBe(TOMORROW);
    expect(p.dayTitle).toBe("Aujourd'hui");
    await vi.waitFor(() => expect(store.dayLog).toEqual([]));
    expect(names(store.todayLog)).toEqual([]);
  });

  it('un jour choisi exprès reste affiché ; son libellé suit (« Hier » → avant-hier)', async () => {
    const p = await openPage(`?date=${YESTERDAY}`);
    vi.setSystemTime(new Date(2026, 11, 3, 0, 1));
    listeners.get(STORAGE_KEYS.EVENT_NEW_DAY)!();
    expect(p.shownDay).toBe(YESTERDAY);
    expect(p.dayTitle).toBe('mar. 1er déc.');
    expect(names(store.dayLog)).toEqual(['Soir']);
    // Même jour : rien ne change.
    listeners.get(STORAGE_KEYS.EVENT_NEW_DAY)!();
    expect(p.shownDay).toBe(YESTERDAY);
  });

  it('« Demain » devenu aujourd’hui : son journal (pas celui de la veille), adresse sans date', async () => {
    stored.set(LOG(TOMORROW), [meal('Dîner', rice, 100)]);
    const p = await openPage(`?date=${TOMORROW}`);
    expect(location.search).toBe(`?date=${TOMORROW}`);
    vi.setSystemTime(new Date(2026, 11, 3, 0, 1));
    listeners.get(STORAGE_KEYS.EVENT_NEW_DAY)!();
    expect(p.dayTitle).toBe("Aujourd'hui");
    await vi.waitFor(() => expect(names(store.todayLog)).toEqual(['Dîner']));
    expect(names(store.dayLog)).toEqual(['Dîner']);
    expect(store.consumed.kcal).toBe(130);
    expect(location.search).toBe('');
    await vi.waitFor(() => expect(names(p.yesterdayLog)).toEqual(['Midi']));
    // Appui long → « Ajouter encore » : le bon aliment, sur le bon jour.
    let items: Array<{ label: string; run: () => unknown }> = [];
    p.itemMenu({ show: (list: typeof items) => (items = list) } as never, 'Dîner', 0);
    await items.find((i) => i.label === 'Ajouter encore')!.run();
    const log = stored.get(LOG(TOMORROW)) as LoggedMeal[];
    expect(log[0]!.items.map((i) => i.food.name)).toEqual(['Riz', 'Riz']);
  });

  it('init rappelé (tirer pour rafraîchir) : une seule écoute du changement de jour', async () => {
    const added: Array<() => void> = [];
    const removed: Array<() => void> = [];
    vi.stubGlobal('window', {
      location,
      history: { state: { kIdx: 3 }, replaceState },
      addEventListener: (_t: string, fn: () => void) => added.push(fn),
      removeEventListener: (_t: string, fn: () => void) => removed.push(fn),
    });
    const p = await openPage();
    await p.init();
    expect(added).toHaveLength(2);
    expect(removed).toEqual([added[0]]);
  });

  it('destroy retire l’écoute du changement de jour', async () => {
    const p = await openPage();
    expect(listeners.has(STORAGE_KEYS.EVENT_NEW_DAY)).toBe(true);
    p.destroy();
    expect(listeners.has(STORAGE_KEYS.EVENT_NEW_DAY)).toBe(false);
  });
});

describe('historique : « Modifier ce jour »', () => {
  it('aujourd’hui → journal du jour ; jour passé → ?date= ; plus d’un an → aucun lien', () => {
    expect(dayEditLink(TODAY, TODAY)).toEqual({
      href: '/nutrition',
      text: 'Modifier dans le journal du jour',
    });
    expect(dayEditLink(YESTERDAY, TODAY)).toEqual({
      href: '/nutrition?date=2026-12-01',
      text: 'Modifier ce jour',
    });
    expect(dayEditLink('2025-06-01', TODAY)).toEqual({ href: '', text: '' });
  });

  it('dayRowView porte le lien', () => {
    const row = dayRowView(
      {
        date: YESTERDAY,
        kcal: 2000,
        proteinG: 100,
        carbsG: 200,
        fatG: 60,
        logged: true,
        meals: [],
      },
      null,
      TODAY,
    );
    expect(row.editHref).toBe('/nutrition?date=2026-12-01');
    expect(row.editText).toBe('Modifier ce jour');
  });
});

describe('journée « impossible à noter »', () => {
  it('se marque sur un jour passé ou aujourd’hui, pas sur un jour à venir', async () => {
    const p = await openPage('?date=' + YESTERDAY);
    expect(p.canMarkUnloggable).toBe(true);
    await p.setUnloggable(true);
    expect(p.dayUnloggable).toBe(true);
    expect(p.canMarkUnloggable).toBe(false);
    expect(notifySpy).toHaveBeenCalledWith('info', 'Journée non comptée dans tes moyennes');
    expect(stored.get(STORAGE_KEYS.NUTRITION_UNLOGGABLE)).toMatchObject({
      [YESTERDAY]: { off: true },
    });
    await p.openDay(TODAY);
    expect(p.dayUnloggable).toBe(false);
    expect(p.canMarkUnloggable).toBe(true);
    await p.openDay(TOMORROW);
    expect(p.canMarkUnloggable).toBe(false);
  });

  it('« La compter » : de nouveau dans les moyennes', async () => {
    stored.set(STORAGE_KEYS.NUTRITION_UNLOGGABLE, { [TODAY]: { off: true, at: 'x' } });
    const p = await openPage();
    expect(p.dayUnloggable).toBe(true);
    await p.setUnloggable(false);
    expect(p.dayUnloggable).toBe(false);
    expect(notifySpy).toHaveBeenCalledWith('info', 'Journée de nouveau comptée');
  });
});
