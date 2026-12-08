/**
 * Profil › Santé : libellé et messages selon la plateforme (Health Connect sur Android,
 * Apple Santé dans l'IPA d'essai iPhone). Module santé simulé.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  platform: 'android' as 'android' | 'ios' | null,
  enable: vi.fn(async () => true),
  notify: vi.fn(),
  syncHealth: vi.fn(async () => undefined),
  openSettings: vi.fn(async () => undefined),
  hcState: vi.fn(async () => ({ missing: 0, label: 'Jamais importé' })),
  requestHc: vi.fn(async (): Promise<string[]> => []),
  sync: vi.fn(async () => undefined),
}));

vi.mock('alpinejs', () => ({ default: { store: () => ({ syncHealth: h.syncHealth }) } }));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: h.notify }));
vi.mock('../../apps/web/src/lib/health.js', () => ({
  healthPlatform: () => h.platform,
  healthAvailability: vi.fn(async () => 'available'),
  healthEnabled: () => false,
  enableHealth: h.enable,
  disableHealth: vi.fn(),
  openHealthSettings: h.openSettings,
}));
vi.mock('../../apps/web/src/lib/device-health.js', () => ({
  hcProfileState: h.hcState,
  requestHcPermissions: h.requestHc,
  deviceHealthSync: h.sync,
}));

import { STORAGE_KEYS } from '@kinetic/core';
import { forgetDeviceHealth, profile } from '../../apps/web/src/pages/profile.page.js';

beforeEach(() => {
  h.notify.mockReset();
  h.enable.mockReset();
  h.syncHealth.mockClear();
  h.openSettings.mockClear();
  h.hcState.mockReset();
  h.hcState.mockResolvedValue({ missing: 0, label: 'Jamais importé' });
  h.requestHc.mockReset();
  h.requestHc.mockResolvedValue([]);
  h.sync.mockClear();
});

describe('profil — Santé', () => {
  it('Android : Health Connect, message de refus inchangé', async () => {
    h.platform = 'android';
    const page = profile();
    page.healthState = 'available';
    expect(page.healthLabel).toBe('Health Connect');
    h.enable.mockResolvedValueOnce(false);
    await page.toggleHealth();
    expect(h.notify).toHaveBeenCalledWith(
      'error',
      'Accès refusé. Tu peux l’autoriser dans Health Connect.',
    );
    h.notify.mockReset();
    h.enable.mockResolvedValueOnce(true);
    await page.toggleHealth();
    expect(page.healthOn).toBe(true);
    expect(h.syncHealth).toHaveBeenCalled();
    expect(h.notify).not.toHaveBeenCalled();
  });

  it('iPhone : chemin des accès (valable iOS 15 à 18+) affiché longtemps après activation', async () => {
    h.platform = 'ios';
    const page = profile();
    page.healthState = 'available';
    expect(page.healthLabel).toBe('Apple Santé');
    h.enable.mockResolvedValueOnce(true);
    await page.toggleHealth();
    // « Réglages › Santé » n'existe plus depuis iOS 18 : chemin par l'app Santé.
    expect(h.notify).toHaveBeenCalledWith(
      'success',
      expect.stringContaining('app Santé › ta photo › Apps › Kinetic'),
      10000,
    );
  });

  it('iPhone : refus HealthKit → cause probable et quoi faire, affichés longtemps', async () => {
    h.platform = 'ios';
    const page = profile();
    page.healthState = 'available';
    h.enable.mockResolvedValueOnce(false);
    await page.toggleHealth();
    expect(h.notify).toHaveBeenLastCalledWith(
      'error',
      expect.stringMatching(/HealthKit.*Réinstalle l’app normale/),
      10000,
    );
  });

  it('accès refusé : la case revient sur « éteint » (Alpine ne la recale pas seul)', async () => {
    for (const platform of ['ios', 'android'] as const) {
      h.platform = platform;
      const page = profile();
      page.healthState = 'available';
      // Le navigateur a déjà coché la case au toucher ; healthOn reste false → false.
      const box = { checked: true };
      h.enable.mockResolvedValueOnce(false);
      await page.toggleHealth({ target: box } as unknown as Event);
      expect(page.healthOn).toBe(false);
      expect(box.checked).toBe(false);
      // Accès accordé : la case reste cochée.
      h.enable.mockResolvedValueOnce(true);
      box.checked = true;
      await page.toggleHealth({ target: box } as unknown as Event);
      expect(box.checked).toBe(true);
    }
  });

  it('Android : sous-titre élargi ; iPhone : inchangé (pas de cœur ni d’activités lus)', () => {
    h.platform = 'android';
    expect(profile().healthHint).toContain('ton cœur et tes activités (montre Garmin comprise)');
    h.platform = 'ios';
    expect(profile().healthHint).toBe(
      'Enregistre tes pesées, lit tes pas et ton sommeil pour cocher la routine',
    );
  });

  it('Android : « Autoriser les nouvelles données » seulement s’il manque une permission', async () => {
    h.platform = 'android';
    const page = profile();
    page.healthOn = true;
    await page._loadHc();
    expect(page.hcExtra).toBe(true);
    expect(page.hcNeedsPerms).toBe(false);
    expect(page.hcLastLabel).toBe('Jamais importé');
    h.hcState.mockResolvedValueOnce({ missing: 3, label: 'Jamais importé' });
    await page._loadHc();
    expect(page.hcNeedsPerms).toBe(true);
    // Health Connect éteint, ou iPhone : rien n'est demandé, lignes masquées.
    page.healthOn = false;
    expect(page.hcNeedsPerms).toBe(false);
    h.platform = 'ios';
    page.healthOn = true;
    expect(page.hcExtra).toBe(false);
    h.hcState.mockClear();
    await page._loadHc();
    expect(h.hcState).not.toHaveBeenCalled();
  });

  it('Android : demande sur un toucher ; encore refusé → chemin, puis réglages de Health Connect', async () => {
    h.platform = 'android';
    const page = profile();
    page.healthOn = true;
    page.hcMissing = 2;
    h.requestHc.mockResolvedValueOnce(['workouts']);
    await page.askHcPerms();
    expect(h.requestHc).toHaveBeenCalledTimes(1);
    expect(page.hcMissing).toBe(1);
    expect(h.notify).toHaveBeenCalledWith(
      'info',
      'Ouvre Health Connect › Autorisations des applis › Kinetic et active tout.',
    );
    expect(page.hcPermsHint).toContain('Autorisations des applis');
    // La ligne dit ce qu'elle fait maintenant.
    expect(page.hcPermsTitle).toBe('Ouvrir Health Connect');
    // 2e toucher : Android ne montre plus la feuille → réglages.
    await page.askHcPerms();
    expect(h.requestHc).toHaveBeenCalledTimes(1);
    expect(h.openSettings).toHaveBeenCalledTimes(1);
  });

  it('Android : tout accordé → import lancé ; « Importer maintenant » sans import en double', async () => {
    h.platform = 'android';
    const page = profile();
    page.healthOn = true;
    page.hcMissing = 2;
    await page.askHcPerms();
    expect(page.hcNeedsPerms).toBe(false);
    expect(h.sync).toHaveBeenCalledWith({ manual: true, only: 'hc' });
    h.sync.mockClear();
    page.hcBusy = true;
    await page.importHc();
    expect(h.sync).not.toHaveBeenCalled();
    page.hcBusy = false;
    await page.importHc();
    expect(h.sync).toHaveBeenCalledTimes(1);
    expect(page.hcBusy).toBe(false);
  });

  it('Android : textes sans sigle, « Import en cours… », guide Garmin', () => {
    h.platform = 'android';
    const page = profile();
    expect(page.hcPermsTitle).toBe('Autoriser les nouvelles données');
    expect(page.hcPermsHint).not.toMatch(/\bFC\b/);
    page.hcLastLabel = 'Dernier import : aujourd’hui à 10 h 28';
    expect(page.hcImportHint).toBe('Dernier import : aujourd’hui à 10 h 28');
    page.hcBusy = true;
    expect(page.hcImportHint).toBe('Import en cours…');
    const steps = page.hcGuide.split('\n');
    expect(steps).toHaveLength(4);
    expect(steps[0]).toContain('Garmin Connect');
    expect(steps[0]).toContain('Health Connect');
    expect(steps[3]).toContain('Body Battery');
  });

  it('Android : import automatique (ouverture de l’app) → « Dernier import » relu ; écoute retirée', async () => {
    const listeners = new Map<string, () => void>();
    vi.stubGlobal('window', {
      addEventListener: (t: string, f: () => void) => void listeners.set(t, f),
      removeEventListener: (t: string) => void listeners.delete(t),
    });
    h.platform = 'android';
    const page = profile();
    page.healthOn = true;
    page._watchHc();
    page._watchHc(); // une seule écoute
    h.hcState.mockResolvedValueOnce({ missing: 0, label: 'Dernier import : aujourd’hui à 9 h 00' });
    listeners.get('kinetic:health-imported')?.();
    await vi.waitFor(() => expect(page.hcLastLabel).toBe('Dernier import : aujourd’hui à 9 h 00'));
    page.destroy();
    expect(listeners.size).toBe(0);
    // iPhone : rien n'est écouté.
    h.platform = 'ios';
    const ios = profile();
    ios._watchHc();
    expect(listeners.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it('Android : après l’activation, « Dernier import » mis à jour à la fin du premier import', async () => {
    h.platform = 'android';
    h.enable.mockResolvedValueOnce(true);
    let finish: () => void = () => undefined;
    h.sync.mockImplementationOnce(
      () => new Promise<undefined>((r) => (finish = () => r(undefined))),
    );
    h.hcState.mockResolvedValueOnce({ missing: 0, label: 'Jamais importé' });
    h.hcState.mockResolvedValueOnce({
      missing: 0,
      label: 'Dernier import : aujourd’hui à 20 h 00',
    });
    const page = profile();
    page.healthState = 'available';
    await page.toggleHealth();
    await vi.waitFor(() => expect(h.sync).toHaveBeenCalledWith({ manual: false, only: 'hc' }));
    expect(page.hcImportHint).toBe('Import en cours…');
    finish();
    await vi.waitFor(() => expect(page.hcBusy).toBe(false));
    expect(page.hcLastLabel).toBe('Dernier import : aujourd’hui à 20 h 00');
  });

  it('effacer l’appareil ou le compte : clé Garmin et états des imports effacés', async () => {
    const local = new Map<string, string>([
      [STORAGE_KEYS.GARMIN_KEY, 'clé-inventée'],
      [STORAGE_KEYS.GARMIN_KEY_EXPIRES, '2027-01-01'],
      [STORAGE_KEYS.GARMIN_STATE, '{}'],
      [STORAGE_KEYS.HEALTH_HC_STATE, '{}'],
      ['kinetic:autre', 'gardé'],
    ]);
    vi.stubGlobal('localStorage', { removeItem: (k: string) => void local.delete(k) });
    try {
      forgetDeviceHealth();
    } finally {
      vi.unstubAllGlobals();
    }
    expect([...local.keys()]).toEqual(['kinetic:autre']);
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const src = readFileSync(
      resolve(__dirname, '../../apps/web/src/pages/profile.page.ts'),
      'utf8',
    );
    for (const fn of ['async doReset()', 'async confirmDeleteAccount()'])
      expect(src.slice(src.indexOf(fn)).split('\n    },')[0]).toContain('forgetDeviceHealth();');
  });
});
