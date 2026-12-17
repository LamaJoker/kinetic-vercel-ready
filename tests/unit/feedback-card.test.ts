import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const shared: Array<{ title: string; text: string; url: string }> = [];
vi.mock('../../apps/web/src/lib/friends/share', () => ({
  shareLink: vi.fn(async (t: { title: string; text: string; url: string }) => {
    shared.push(t);
    return 'shared';
  }),
}));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));

import { feedbackCard } from '../../apps/web/src/components/feedback-card';
import { usageEnabled, readUsage } from '../../apps/web/src/lib/usage-stats';

// Environnement node : stockage et fenêtre minimaux (événements de changement d'écran).
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
});
vi.stubGlobal('window', new EventTarget());
vi.stubGlobal('location', { pathname: '/profile' });

beforeEach(() => {
  store.clear();
  shared.length = 0;
});

describe('Profil › Une idée, un souci ?', () => {
  it('comptage désactivé par défaut ; l’activer puis changer d’écran compte, le couper efface', () => {
    const c = feedbackCard();
    c.init();
    expect(c.usageOn).toBe(false);
    expect(usageEnabled()).toBe(false);
    c.toggleUsage();
    expect(c.usageOn).toBe(true);
    window.dispatchEvent(
      new CustomEvent('kinetic:route-changed', { detail: { path: '/seances?tab=2' } }),
    );
    window.dispatchEvent(
      new CustomEvent('kinetic:route-changed', { detail: { path: '/seances' } }),
    );
    expect(readUsage()?.screens).toEqual({ '/seances': 2 });
    c.toggleUsage();
    expect(c.usageOn).toBe(false);
    expect(readUsage()).toBeNull();
    window.dispatchEvent(new CustomEvent('kinetic:route-changed', { detail: { path: '/x' } }));
    expect(readUsage()).toBeNull();
    expect(store.size).toBe(0);
  });

  it('envoi : message partagé tel qu’affiché dans l’aperçu, sans lien', async () => {
    const c = feedbackCard();
    c.init();
    c.openSheet();
    expect(c.canSend).toBe(false);
    c.setKind('bug');
    c.text = 'Le minuteur se coupe';
    expect(c.canSend).toBe(true);
    const preview = c.preview;
    expect(preview).toContain('Kinetic — Un souci');
    expect(preview).toContain('Navigateur');
    await c.send();
    expect(shared).toEqual([{ title: 'Kinetic — retour', text: preview, url: '' }]);
    expect(c.sheetOpen).toBe(false);
    expect(c.text).toBe('');
  });

  it('infos techniques décochées : message seul', () => {
    const c = feedbackCard();
    c.text = 'Une idée';
    c.withTech = false;
    expect(c.preview).toBe('Kinetic — Une idée\n\nUne idée');
  });

  it('Profil : section, interrupteur et feuille présents', () => {
    const html = readFileSync(resolve(__dirname, '../../apps/web/src/pages/profile.html'), 'utf8');
    expect(html).toContain('x-data="feedbackCard"');
    expect(html).toContain('data-feedback-usage');
    expect(html).toContain('Écrire un retour');
  });
});
