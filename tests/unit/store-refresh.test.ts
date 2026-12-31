/**
 * Stores globaux relus quand leurs données changent hors de l'écran : autre compte
 * ouvert sans rechargement (retour de connexion sur mobile) ou synchro d'un autre
 * appareil. Avant, XP, routine et nutrition restaient ceux du compte précédent / de
 * l'état d'avant la synchro jusqu'au redémarrage de l'app.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import { installStoreRefresh, storesTouchedBy } from '../../apps/web/src/lib/store-refresh.js';

describe('storesTouchedBy', () => {
  it('associe chaque clé synchronisée à son store', () => {
    const names = (keys: unknown) => [...storesTouchedBy(keys)].sort();
    expect(names([STORAGE_KEYS.XP])).toEqual(['xp']);
    expect(names([STORAGE_KEYS.STREAK])).toEqual(['xp']); // la série de l'accueil
    expect(names([STORAGE_KEYS.NUTRITION_LOG('2026-12-14')])).toEqual(['nutrition']);
    expect(names([STORAGE_KEYS.NUTRITION_PLAN])).toEqual(['nutrition']);
    // Faits sur un autre appareil, ils comptent aussi dans la série de jours.
    expect(names([STORAGE_KEYS.VITALITE_DONE('2026-12-14')])).toEqual(['streak', 'vitalite']);
    expect(names([STORAGE_KEYS.TRAINING_SESSION_PREFIX + 'abc'])).toEqual(['streak']);
    expect(names([STORAGE_KEYS.MOBILITY_LOG])).toEqual(['streak']);
    expect(names([STORAGE_KEYS.VITALITE_CUSTOM_TASKS, STORAGE_KEYS.REWARDS_THEME])).toEqual([
      'rewards',
      'vitalite',
    ]);
    // « Boire 2,75 L d'eau » : objectif réglé sur la tablette, tâche renommée ici.
    expect(names([STORAGE_KEYS.WELLNESS_WATER_PREFS])).toEqual(['vitalite']);
    expect(names([STORAGE_KEYS.TRAINING_TEMPLATES])).toEqual([]);
    // Prénom et photo de l'avatar : posés sur le téléphone, ils changent sur la tablette.
    expect(names([STORAGE_KEYS.PROFILE])).toEqual(['auth']);
    expect(names([STORAGE_KEYS.AVATAR])).toEqual(['auth']);
  });

  it('lot inconnu (liste absente, vide ou illisible) : tous les stores', () => {
    for (const keys of [undefined, null, [], [42]]) expect(storesTouchedBy(keys).size).toBe(6);
  });
});

describe('installStoreRefresh', () => {
  let target: EventTarget;
  let stores: Record<string, Record<string, ReturnType<typeof vi.fn> | string>>;

  beforeEach(() => {
    vi.useFakeTimers();
    target = new EventTarget();
    stores = {
      xp: { reload: vi.fn() },
      vitalite: { init: vi.fn() },
      nutrition: { init: vi.fn(), showDay: vi.fn(), day: '' },
      rewards: { init: vi.fn() },
      auth: { loadProfile: vi.fn(), init: vi.fn() },
    };
    installStoreRefresh(target as unknown as Window, (name) => stores[name]);
  });
  afterEach(() => vi.useRealTimers());

  const fire = (type: string, detail?: unknown) =>
    target.dispatchEvent(new CustomEvent(type, { detail }));

  it('autre base ouverte : tous les stores relus, une seule fois par lot', async () => {
    fire(STORAGE_KEYS.EVENT_DEPS_READY);
    fire(STORAGE_KEYS.EVENT_DEPS_READY);
    await vi.runAllTimersAsync();
    expect(stores['xp']!['reload']).toHaveBeenCalledTimes(1);
    expect(stores['vitalite']!['init']).toHaveBeenCalledTimes(1);
    expect(stores['vitalite']!['init']).toHaveBeenCalledWith(false); // sans relire Santé
    expect(stores['nutrition']!['init']).toHaveBeenCalledTimes(1);
    expect(stores['rewards']!['init']).toHaveBeenCalledTimes(1);
    expect(stores['auth']!['loadProfile']).toHaveBeenCalledTimes(1);
    expect(stores['auth']!['init']).not.toHaveBeenCalled(); // la session n'est pas relue
  });

  it('synchro : seuls les stores concernés sont relus', async () => {
    fire(STORAGE_KEYS.EVENT_SYNC_APPLIED, { keys: [STORAGE_KEYS.XP], source: 'sync' });
    await vi.runAllTimersAsync();
    expect(stores['xp']!['reload']).toHaveBeenCalledTimes(1);
    expect(stores['vitalite']!['init']).not.toHaveBeenCalled();
    expect(stores['nutrition']!['init']).not.toHaveBeenCalled();
  });

  it('nutrition : le jour passé affiché reste affiché, relu lui aussi', async () => {
    stores['nutrition']!['day'] = '2026-12-10';
    fire(STORAGE_KEYS.EVENT_SYNC_APPLIED, { keys: [STORAGE_KEYS.NUTRITION_LOG('2026-12-10')] });
    await vi.runAllTimersAsync();
    expect(stores['nutrition']!['init']).toHaveBeenCalledTimes(1);
    expect(stores['nutrition']!['showDay']).toHaveBeenCalledWith('2026-12-10');
  });

  it('« tout relire » renvoyé : rattrape une base changée avant l’installation', async () => {
    const t = new EventTarget();
    const xp = { reload: vi.fn() };
    const refreshAll = installStoreRefresh(t as unknown as Window, (n) =>
      n === 'xp' ? xp : undefined,
    );
    refreshAll();
    await vi.runAllTimersAsync();
    expect(xp.reload).toHaveBeenCalledTimes(1);
  });

  it('un store qui échoue n’empêche pas les autres', async () => {
    stores['xp']!['reload'] = vi.fn().mockRejectedValue(new Error('IDB'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fire(STORAGE_KEYS.EVENT_DEPS_READY);
    await vi.runAllTimersAsync();
    expect(stores['rewards']!['init']).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
