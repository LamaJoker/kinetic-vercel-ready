/**
 * Première installation : la visite guidée est en attente, donc pas de « Nouveautés de la
 * version … » (rien n'est nouveau pour cette personne). La visite se marque « faite » dès
 * son ouverture : les nouveautés ne doivent pas la relire à ce moment-là.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RELEASE_NOTES, STORAGE_KEYS } from '@kinetic/core';
import { showWhatsNewIfNeeded } from '../../apps/web/src/lib/whats-new.js';

// La liste n'en garde que quelques-unes : les deux plus récentes y sont toujours.
const [NOW = '', BEFORE = ''] = RELEASE_NOTES.map((n) => n.version);

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  });
  vi.stubGlobal('window', { location: { pathname: '/' } });
  // `querySelector` null : accueil quitté, la feuille n'est pas construite dans ce test.
  vi.stubGlobal('document', {
    documentElement: { hasAttribute: () => false },
    querySelector: vi.fn(() => null),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('nouveautés et première installation', () => {
  it('visite en attente : rien, version notée, même si la visite s’est déjà marquée faite', async () => {
    kept.set(STORAGE_KEYS.FIRST_RUN_TOUR, 'done');
    expect(await showWhatsNewIfNeeded(true, NOW, 0)).toBe(false);
    expect(kept.get(STORAGE_KEYS.WHATS_NEW_SEEN)).toBe(NOW);
    expect(document.querySelector).not.toHaveBeenCalled();
  });

  it('mise à jour (visite faite depuis longtemps) : les nouveautés sont proposées', async () => {
    kept.set(STORAGE_KEYS.FIRST_RUN_TOUR, 'done');
    kept.set(STORAGE_KEYS.WHATS_NEW_SEEN, BEFORE);
    await showWhatsNewIfNeeded(false, NOW, 0);
    expect(document.querySelector).toHaveBeenCalled();
  });
});
