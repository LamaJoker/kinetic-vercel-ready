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
}));

vi.mock('alpinejs', () => ({ default: { store: () => ({ syncHealth: h.syncHealth }) } }));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: h.notify }));
vi.mock('../../apps/web/src/lib/health.js', () => ({
  healthPlatform: () => h.platform,
  healthAvailability: vi.fn(async () => 'available'),
  healthEnabled: () => false,
  enableHealth: h.enable,
  disableHealth: vi.fn(),
  openHealthSettings: vi.fn(async () => undefined),
}));

import { profile } from '../../apps/web/src/pages/profile.page.js';

beforeEach(() => {
  h.notify.mockReset();
  h.enable.mockReset();
  h.syncHealth.mockClear();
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
});
