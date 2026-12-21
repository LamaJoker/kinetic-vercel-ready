/**
 * lib/scroll-guard : un geste fait dès l'arrivée n'est pas annulé par le retour en haut
 * différé du routeur ; un défilement doux qui s'arrête à côté (contenu chargé au-dessus
 * pendant le trajet) est rattrapé. Cause de l'échec intermittent de
 * tests/e2e/mensurations-history.spec.ts (« + Mesures »).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  _resetScrollGuardForTesting,
  interactionClock,
  isInViewport,
  revealAfterScroll,
  trackUserInteraction,
  userActedSince,
} from '../../apps/web/src/lib/scroll-guard.js';

class FakeTarget {
  listeners = new Map<string, Set<() => void>>();
  innerHeight = 800;
  addEventListener(type: string, fn: () => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void): void {
    this.listeners.get(type)?.delete(fn);
  }
  fire(type: string): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn();
  }
}

function fakeEl(top: number, height = 40) {
  const el = {
    top,
    isConnected: true,
    getBoundingClientRect: () => ({ top: el.top, bottom: el.top + height, height }),
    scrollIntoView: vi.fn(() => {
      el.top = 380;
    }),
  };
  return el;
}

describe('geste de la personne et retour en haut différé', () => {
  beforeEach(() => _resetScrollGuardForTesting());

  it('aucun geste : le routeur peut remettre la page en haut', () => {
    const t = new FakeTarget();
    trackUserInteraction(t as unknown as Window);
    expect(userActedSince(interactionClock())).toBe(false);
  });

  it.each(['pointerdown', 'keydown', 'wheel', 'touchstart'])(
    '%s après l’affichage : retour en haut annulé',
    async (type) => {
      const t = new FakeTarget();
      trackUserInteraction(t as unknown as Window);
      const swappedAt = interactionClock();
      await new Promise((r) => setTimeout(r, 2));
      t.fire(type);
      expect(userActedSince(swappedAt)).toBe(true);
    },
  );

  it('un geste AVANT l’affichage (le lien touché) ne compte pas', async () => {
    const t = new FakeTarget();
    trackUserInteraction(t as unknown as Window);
    t.fire('pointerdown');
    await new Promise((r) => setTimeout(r, 2));
    expect(userActedSince(interactionClock())).toBe(false);
  });

  it('écoute posée une seule fois', () => {
    const t = new FakeTarget();
    trackUserInteraction(t as unknown as Window);
    trackUserInteraction(t as unknown as Window);
    expect(t.listeners.get('pointerdown')?.size).toBe(1);
  });
});

describe('isInViewport', () => {
  it('partiellement visible compte ; au-dessus ou en dessous, non', () => {
    expect(isInViewport(fakeEl(100) as unknown as Element, 800)).toBe(true);
    expect(isInViewport(fakeEl(790) as unknown as Element, 800)).toBe(true);
    expect(isInViewport(fakeEl(-30) as unknown as Element, 800)).toBe(true);
    expect(isInViewport(fakeEl(-50) as unknown as Element, 800)).toBe(false);
    expect(isInViewport(fakeEl(820) as unknown as Element, 800)).toBe(false);
  });
});

describe('revealAfterScroll', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('défilement arrêté à côté : rattrapé sans animation à la fin (scrollend)', async () => {
    const win = new FakeTarget();
    const el = fakeEl(1400);
    const p = revealAfterScroll(el as unknown as Element, { win: win as unknown as Window });
    win.fire('scrollend');
    await expect(p).resolves.toBe(true);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
    expect(win.listeners.get('scrollend')?.size ?? 0).toBe(0);
  });

  it('déjà à l’écran : rien à corriger', async () => {
    const win = new FakeTarget();
    const el = fakeEl(300);
    const p = revealAfterScroll(el as unknown as Element, { win: win as unknown as Window });
    win.fire('scrollend');
    await expect(p).resolves.toBe(false);
    expect(el.scrollIntoView).not.toHaveBeenCalled();
  });

  it('sans événement scrollend (iOS ancien) : vérifié après le délai', async () => {
    const win = new FakeTarget();
    const el = fakeEl(-500);
    const p = revealAfterScroll(el as unknown as Element, {
      win: win as unknown as Window,
      settleMs: 900,
    });
    vi.advanceTimersByTime(899);
    expect(el.scrollIntoView).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await expect(p).resolves.toBe(true);
  });

  it('élément retiré entre-temps (page quittée) : rien', async () => {
    const win = new FakeTarget();
    const el = fakeEl(1400);
    el.isConnected = false;
    const p = revealAfterScroll(el as unknown as Element, { win: win as unknown as Window });
    win.fire('scrollend');
    await expect(p).resolves.toBe(false);
    expect(el.scrollIntoView).not.toHaveBeenCalled();
  });
});
