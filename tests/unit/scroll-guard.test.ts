/**
 * lib/scroll-guard : un geste fait dès l'arrivée n'est pas annulé par le retour en haut
 * différé du routeur ; un défilement doux qui s'arrête à côté (contenu chargé au-dessus
 * pendant le trajet) est rattrapé. Cause de l'échec intermittent de
 * tests/e2e/mensurations-history.spec.ts (« + Mesures »). Une page rouverte garde sa place
 * jusqu'à l'arrivée de sa dernière carte. Dans les navigateurs : tests/e2e/reveal.spec.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  _resetScrollGuardForTesting,
  bringIntoView,
  interactionClock,
  isInViewport,
  pageFilling,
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

describe('page rouverte : sa place est tenue tant qu’elle se remplit', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['performance'] }));
  afterEach(() => vi.useRealTimers());

  /** Rejoue l'ouverture image par image ; renvoie l'instant (ms) où la place n'est plus tenue. */
  function heldFor(
    height: (ms: number) => number,
    inPlace: (ms: number) => boolean = () => true,
    frameMs = 20,
  ): number {
    const filling = pageFilling();
    let ms = 0;
    while (filling(height(ms), inPlace(ms))) {
      vi.advanceTimersByTime(frameMs);
      ms += frameMs;
    }
    return ms;
  }

  it('page complète d’emblée : une seconde', () => {
    expect(heldFor(() => 4000)).toBe(1000);
  });

  it('téléphone lent, carte arrivée après cette seconde : tenue jusqu’à une seconde après elle', () => {
    // Avant : comptée depuis l'affichage, la place était lâchée à 1 000 ms, et la carte du jour
    // (320 px) décalait tout l'historique.
    const height = (ms: number) => (ms < 900 ? 1500 : ms < 1300 ? 3780 : 4100);
    expect(heldFor(height)).toBe(2300);
  });

  it('page encore trop courte : attendue, puis une seconde après sa dernière carte', () => {
    const done = (ms: number) => ms >= 3000;
    expect(heldFor((ms) => (done(ms) ? 4000 : 800), done)).toBe(4000);
  });

  it('quelques images par seconde : au moins dix images sans changement', () => {
    expect(heldFor(() => 4000, undefined, 300)).toBe(3000);
  });

  it('place introuvable, ou page qui change sans cesse : abandon après six secondes', () => {
    expect(
      heldFor(
        () => 800,
        () => false,
      ),
    ).toBe(6000);
    expect(heldFor((ms) => 800 + ms)).toBe(6000);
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

  it('la personne a repris la main pendant le trajet : sa place est respectée', async () => {
    _resetScrollGuardForTesting();
    const [win, el] = [new FakeTarget(), fakeEl(1400)];
    trackUserInteraction(win as unknown as Window);
    const p = revealAfterScroll(el as unknown as Element, { win: win as unknown as Window });
    vi.advanceTimersByTime(200);
    win.fire('touchstart');
    win.fire('scrollend');
    await expect(p).resolves.toBe(false);
    expect(el.scrollIntoView).not.toHaveBeenCalled();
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

describe('bringIntoView', () => {
  let frames: Array<() => void>;
  let reduced: boolean;
  const win = new FakeTarget();
  const frame = () => frames.splice(0).forEach((cb) => cb());

  beforeEach(() => {
    vi.useFakeTimers();
    _resetScrollGuardForTesting();
    [frames, reduced] = [[], false];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
    vi.stubGlobal('window', Object.assign(win, { matchMedia: () => ({ matches: reduced }) }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('part une fois la page redessinée, en douceur, et rattrape un défilement coupé', async () => {
    const form = fakeEl(1400);
    // Moteur qui abandonne le trajet : le formulaire reste où il était.
    form.scrollIntoView.mockImplementationOnce(() => undefined);
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'form' ? form : null) });
    bringIntoView('form');
    frame(); // image où la page change de hauteur
    expect(form.scrollIntoView).not.toHaveBeenCalled();
    frame();
    expect(form.scrollIntoView.mock.calls).toEqual([[{ behavior: 'smooth', block: 'start' }]]);
    win.fire('scrollend');
    expect(form.scrollIntoView.mock.calls.slice(1)).toEqual([
      [{ behavior: 'auto', block: 'start' }],
    ]);
    expect(form.top).toBe(380);
  });

  it('mouvement réduit : d’un coup, à la place demandée', () => {
    reduced = true;
    const field = fakeEl(1400);
    vi.stubGlobal('document', { getElementById: () => field });
    bringIntoView('field', 'center');
    frame();
    frame();
    expect(field.scrollIntoView.mock.calls).toEqual([[{ behavior: 'auto', block: 'center' }]]);
  });

  it('la personne a déjà touché autre chose : rien ne bouge', () => {
    trackUserInteraction(win as unknown as Window);
    const field = fakeEl(1400);
    vi.stubGlobal('document', { getElementById: () => field });
    bringIntoView('field');
    frame();
    vi.advanceTimersByTime(400); // téléphone chargé : la deuxième image tarde
    win.fire('pointerdown');
    frame();
    expect(field.scrollIntoView).not.toHaveBeenCalled();
  });

  it('élément absent : rien', () => {
    vi.stubGlobal('document', { getElementById: () => null });
    bringIntoView('absent');
    frame();
    expect(frame).not.toThrow();
  });
});
