/**
 * Accueil de bienvenue : « Voir la démo » n'est proposée qu'à une app vide, sans compte ni
 * sauvegarde sur le téléphone, et c'est revérifié au moment d'écrire. « Plus tard » laisse entrer.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  native: false,
  backup: false,
  account: undefined as undefined | { isAuthenticated: boolean; isGuest: boolean },
  storage: undefined as unknown,
}));
vi.mock('alpinejs', () => ({ default: { store: () => h.account } }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => h.native, getPlatform: () => 'android' },
  registerPlugin: () => ({}),
}));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: { checkPermissions: async () => ({ display: 'prompt' }) },
}));
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage: h.storage }) }));
vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn(), skipOnboarding: vi.fn() }));
vi.mock('../../apps/web/src/lib/full-reload', () => ({ fullReload: vi.fn(async () => undefined) }));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/lib/first-launch-restore', () => ({
  offerFirstLaunchRestore: vi.fn(async () => h.backup),
}));

import { STORAGE_KEYS } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';
import { onboarding } from '../../apps/web/src/pages/onboarding.page.js';
import { skipOnboarding } from '../../apps/web/src/router.js';
import { fullReload } from '../../apps/web/src/lib/full-reload.js';
import { notify } from '../../apps/web/src/lib/notify.js';

let storage: InMemoryStorage;
beforeEach(() => {
  vi.clearAllMocks();
  storage = new InMemoryStorage();
  Object.assign(h, { native: false, backup: false, account: undefined, storage });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});

/** App installée et ouverte, rien de saisi : ce qu'elle écrit d'elle-même. */
async function neverUsed(): Promise<void> {
  await storage.set(STORAGE_KEYS.SCHEMA_VERSION, 7);
  await storage.set(STORAGE_KEYS.TRAINING_CATALOG_VERSION, 3);
  await storage.set(STORAGE_KEYS.TRAINING_EXERCISES, [{ id: 'bp' }]);
  await storage.set(STORAGE_KEYS.VITALITE_LAST_RESET, '2026-12-16');
  await storage.set(STORAGE_KEYS.COACH_HISTORY, []);
}
async function opened() {
  const page = onboarding();
  await page.init();
  // Sur le téléphone, la recherche d'une sauvegarde ne retient pas la page.
  await vi.waitFor(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return page;
}

describe('« Voir la démo »', () => {
  it('proposée dans une app vide, sur le site comme dans l’app installée', async () => {
    await neverUsed();
    expect((await opened()).canDemo).toBe(true);
    h.account = { isAuthenticated: true, isGuest: true }; // app compilée sans serveur
    expect((await opened()).canDemo).toBe(true);
    h.native = true;
    expect((await opened()).canDemo).toBe(true);
  });

  it('jamais avec un compte, un profil, une saisie ou une sauvegarde sur le téléphone', async () => {
    await neverUsed();
    h.account = { isAuthenticated: true, isGuest: false };
    expect((await opened()).canDemo, 'compte').toBe(false);
    h.account = undefined;

    Object.assign(h, { native: true, backup: true });
    expect((await opened()).canDemo, 'sauvegarde').toBe(false);
    Object.assign(h, { native: false, backup: false });

    await storage.set(STORAGE_KEYS.WELLNESS_WATER, { '2026-12-16': [250] });
    expect((await opened()).canDemo, 'un verre d’eau noté').toBe(false);
    await storage.remove(STORAGE_KEYS.WELLNESS_WATER);
    await storage.set(STORAGE_KEYS.USER_PROFILE, { version: 1, weightKg: 70 });
    expect((await opened()).canDemo, 'profil').toBe(false);
  });

  it('stockage illisible : pas proposée', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    storage.keys = async () => Promise.reject(new Error('IDB'));
    expect((await opened()).canDemo).toBe(false);
    warn.mockRestore();
  });

  it('chargée d’un coup, puis l’app redémarre sur l’accueil', async () => {
    await neverUsed();
    const page = await opened();
    await page.startDemo();
    expect(await storage.get(STORAGE_KEYS.DEMO_MANIFEST)).not.toBeNull();
    expect(fullReload).toHaveBeenCalledWith('/');
    // Jusqu'au redémarrage : boutons en attente, et la page n'est pas redessinée pour rien.
    expect(page.opening).toBe(true);
    expect(page.saving).toBe(true);
    expect(window.dispatchEvent).not.toHaveBeenCalled();
  });

  it('données ou compte arrivés entre-temps (autre onglet) : rien n’est écrit, et c’est dit', async () => {
    await neverUsed();
    const page = await opened();
    await storage.set(STORAGE_KEYS.BODYWEIGHT_GOAL, 70);
    const before = storage.snapshot();
    await page.startDemo();
    expect(storage.snapshot()).toEqual(before);
    expect(fullReload).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('info', expect.stringContaining('déjà là'));
    expect(page).toMatchObject({ canDemo: false, opening: false, saving: false });

    await storage.remove(STORAGE_KEYS.BODYWEIGHT_GOAL);
    h.account = { isAuthenticated: true, isGuest: false };
    await page.startDemo();
    expect(storage.has(STORAGE_KEYS.DEMO_MANIFEST)).toBe(false);
  });
});

it('écriture refusée (stockage plein) : c’est dit, et les boutons resservent', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await neverUsed();
  const page = await opened();
  storage.setMany = async () => Promise.reject(new DOMException('quota', 'QuotaExceededError'));
  await page.startDemo();
  expect(notify).toHaveBeenCalledWith('error', 'Impossible de charger la démo.');
  expect(page).toMatchObject({ canDemo: true, opening: false, saving: false });
  expect(fullReload).not.toHaveBeenCalled();
  error.mockRestore();
});

describe('« Plus tard »', () => {
  it('laisse entrer sans profil, sans rien enregistrer', async () => {
    await neverUsed();
    const before = storage.snapshot();
    (await opened()).later();
    expect(skipOnboarding).toHaveBeenCalledTimes(1);
    expect(storage.snapshot()).toEqual(before);
  });
});
