import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
  holdInterval,
  bindHoldRepeat,
  HOLD_DELAY_MS,
  HOLD_MIN_INTERVAL_MS,
  HOLD_FIRST_INTERVAL_MS,
  HOLD_MAX_REPEATS,
  HOLD_MOVE_CANCEL_PX,
  HOLD_CLICK_SWALLOW_MS,
} from '../../apps/web/src/lib/hold-repeat.js';

describe('appui maintenu : rythme', () => {
  it('accélère puis plafonne', () => {
    expect(holdInterval(0)).toBe(HOLD_FIRST_INTERVAL_MS);
    expect(holdInterval(3)).toBeLessThan(holdInterval(1));
    expect(holdInterval(100)).toBe(HOLD_MIN_INTERVAL_MS);
  });
});

class FakeBtn extends EventTarget {
  disabled = false;
  classes = new Set<string>();
  classList = {
    add: (c: string) => void this.classes.add(c),
    remove: (c: string) => void this.classes.delete(c),
  };
}

const ptr = (type: string, x = 0, y = 0, pointerType = 'touch') =>
  Object.assign(new Event(type), {
    pointerId: 1,
    pointerType,
    button: 0,
    clientX: x,
    clientY: y,
  });
const click = (detail: number) => Object.assign(new Event('click'), { detail });

describe('appui maintenu : branchement', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('toucher bref : une seule exécution, au relâcher (le clic qui suit est ignoré)', () => {
    const btn = new FakeBtn();
    const step = vi.fn();
    bindHoldRepeat(btn as unknown as HTMLElement, step);
    btn.dispatchEvent(ptr('pointerdown'));
    expect(step).not.toHaveBeenCalled();
    btn.dispatchEvent(ptr('pointerup'));
    btn.dispatchEvent(click(1));
    expect(step).toHaveBeenCalledOnce();
  });

  it('appui maintenu : répétitions de plus en plus rapides, arrêt au relâcher', () => {
    const btn = new FakeBtn();
    const step = vi.fn();
    bindHoldRepeat(btn as unknown as HTMLElement, step);
    btn.dispatchEvent(ptr('pointerdown'));
    vi.advanceTimersByTime(HOLD_DELAY_MS);
    expect(step).toHaveBeenCalledTimes(1);
    expect(btn.classes.has('is-holding')).toBe(true);
    vi.advanceTimersByTime(1500);
    const n = step.mock.calls.length;
    expect(n).toBeGreaterThan(10); // accéléré : bien plus que 1500 / 170
    btn.dispatchEvent(ptr('pointerup'));
    vi.advanceTimersByTime(1000);
    expect(step).toHaveBeenCalledTimes(n); // pas d'exécution de plus au relâcher
    expect(btn.classes.has('is-holding')).toBe(false);
  });

  it('défilement (doigt qui bouge) ou annulation : rien', () => {
    const btn = new FakeBtn();
    const step = vi.fn();
    bindHoldRepeat(btn as unknown as HTMLElement, step);
    btn.dispatchEvent(ptr('pointerdown', 0, 0));
    btn.dispatchEvent(ptr('pointermove', 0, 30));
    btn.dispatchEvent(ptr('pointerup', 0, 30));
    btn.dispatchEvent(ptr('pointerdown'));
    btn.dispatchEvent(ptr('pointercancel'));
    vi.advanceTimersByTime(2000);
    expect(step).not.toHaveBeenCalled();
  });

  it('clavier (clic sans pointeur) : une exécution', () => {
    const btn = new FakeBtn();
    const step = vi.fn();
    bindHoldRepeat(btn as unknown as HTMLElement, step);
    btn.dispatchEvent(click(0));
    expect(step).toHaveBeenCalledOnce();
  });

  it('nettoyage : plus aucun écouteur', () => {
    const btn = new FakeBtn();
    const step = vi.fn();
    const off = bindHoldRepeat(btn as unknown as HTMLElement, step);
    off();
    btn.dispatchEvent(ptr('pointerdown'));
    btn.dispatchEvent(ptr('pointerup'));
    btn.dispatchEvent(click(0));
    expect(step).not.toHaveBeenCalled();
  });

  it('relâcher hors du bouton : la répétition s’arrête quand même', () => {
    const win = new EventTarget();
    vi.stubGlobal('window', win);
    try {
      const btn = new FakeBtn();
      const step = vi.fn();
      bindHoldRepeat(btn as unknown as HTMLElement, step);
      btn.dispatchEvent(ptr('pointerdown'));
      vi.advanceTimersByTime(HOLD_DELAY_MS + 500);
      const n = step.mock.calls.length;
      win.dispatchEvent(ptr('pointerup')); // reçu par la fenêtre, pas par le bouton
      vi.advanceTimersByTime(2000);
      expect(step).toHaveBeenCalledTimes(n);
      expect(btn.classes.has('is-holding')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('bouton retiré, désactivé ou appui interminable : arrêt automatique', () => {
    const btn = Object.assign(new FakeBtn(), { isConnected: true });
    const step = vi.fn();
    bindHoldRepeat(btn as unknown as HTMLElement, step);
    btn.dispatchEvent(ptr('pointerdown'));
    vi.advanceTimersByTime(HOLD_DELAY_MS + 300);
    btn.isConnected = false;
    const n = step.mock.calls.length;
    vi.advanceTimersByTime(2000);
    expect(step).toHaveBeenCalledTimes(n);

    const btn2 = new FakeBtn();
    const step2 = vi.fn();
    bindHoldRepeat(btn2 as unknown as HTMLElement, step2);
    btn2.dispatchEvent(ptr('pointerdown'));
    vi.advanceTimersByTime(60_000);
    expect(step2).toHaveBeenCalledTimes(HOLD_MAX_REPEATS);
  });
});

/**
 * Fenêtre factice qui respecte l'ordre de propagation du navigateur pour un
 * évènement visant le bouton : écouteurs de CAPTURE de la fenêtre, puis le
 * bouton, puis écouteurs de BOUILLONNEMENT de la fenêtre.
 */
class FakeWindow {
  private listeners: { type: string; fn: (e: Event) => void; capture: boolean }[] = [];
  addEventListener(type: string, fn: (e: Event) => void, opt?: boolean | AddEventListenerOptions) {
    const capture = typeof opt === 'boolean' ? opt : !!opt?.capture;
    this.listeners.push({ type, fn, capture });
  }
  removeEventListener(
    type: string,
    fn: (e: Event) => void,
    opt?: boolean | AddEventListenerOptions,
  ) {
    const capture = typeof opt === 'boolean' ? opt : !!opt?.capture;
    this.listeners = this.listeners.filter(
      (l) => !(l.type === type && l.fn === fn && l.capture === capture),
    );
  }
  private run(e: Event, capture: boolean) {
    for (const l of [...this.listeners]) if (l.type === e.type && l.capture === capture) l.fn(e);
  }
  /** Livre `e` au bouton comme le ferait le navigateur (capture → cible → bouillonnement). */
  deliver(btn: EventTarget, e: Event) {
    this.run(e, true);
    btn.dispatchEvent(e);
    this.run(e, false);
  }
  /** Évènement reçu par la fenêtre seule (relâcher hors du bouton). */
  direct(e: Event) {
    this.run(e, true);
    this.run(e, false);
  }
  get count() {
    return this.listeners.length;
  }
}

describe('appui maintenu : séquences iOS (WKWebView) avec une vraie fenêtre', () => {
  let win: FakeWindow;
  beforeEach(() => {
    vi.useFakeTimers();
    win = new FakeWindow();
    vi.stubGlobal('window', win);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const setup = () => {
    const btn = new FakeBtn();
    const step = vi.fn();
    const off = bindHoldRepeat(btn as unknown as HTMLElement, step);
    const fire = (e: Event) => win.deliver(btn, e);
    return { btn, step, off, fire };
  };

  it('toucher bref : exécuté au relâcher (le garde-fou de la fenêtre ne l’annule plus)', () => {
    // Régression : la fenêtre écoutait pointerup en capture, donc AVANT le bouton,
    // et annulait le geste : un toucher bref ne modifiait jamais la charge.
    const { step, fire } = setup();
    fire(ptr('pointerdown', 100, 100));
    fire(ptr('pointerup', 100, 100));
    fire(click(1));
    expect(step).toHaveBeenCalledOnce();
    expect(win.count).toBe(0); // garde-fous retirés après le geste
  });

  it('petit mouvement du pouce (≤ tolérance) : toucher pris en compte, une seule fois', () => {
    for (const d of [1, 5, 10, HOLD_MOVE_CANCEL_PX]) {
      const { step, fire } = setup();
      fire(ptr('pointerdown', 100, 100));
      fire(ptr('pointermove', 100 + d, 100 - Math.min(d, 4)));
      fire(ptr('pointerup', 100 + d, 100));
      fire(click(1));
      expect(step, `mouvement ${d} px`).toHaveBeenCalledOnce();
    }
  });

  it('doigt qui part (défilement) : rien, et le clic éventuel est absorbé', () => {
    const { step, fire } = setup();
    fire(ptr('pointerdown', 100, 100));
    fire(ptr('pointermove', 100, 100 + HOLD_MOVE_CANCEL_PX + 4));
    fire(ptr('pointerup', 100, 140));
    fire(click(1));
    vi.advanceTimersByTime(2000);
    expect(step).not.toHaveBeenCalled();
  });

  it('pointercancel envoyé par iOS avant le relâcher : rien ; après le relâcher : ignoré', () => {
    const a = setup();
    a.fire(ptr('pointerdown'));
    a.fire(ptr('pointercancel'));
    a.fire(click(1));
    vi.advanceTimersByTime(2000);
    expect(a.step).not.toHaveBeenCalled();

    const b = setup();
    b.fire(ptr('pointerdown'));
    b.fire(ptr('pointerup'));
    b.fire(ptr('pointercancel')); // tardif
    b.fire(click(1));
    vi.advanceTimersByTime(2000);
    expect(b.step).toHaveBeenCalledOnce();
  });

  it('pointerleave d’un doigt resté sur le bouton (WebKit) : le toucher compte', () => {
    const { step, fire } = setup();
    fire(ptr('pointerdown'));
    fire(ptr('pointerleave'));
    fire(ptr('pointerup'));
    expect(step).toHaveBeenCalledOnce();
  });

  it('souris qui quitte le bouton : annulé', () => {
    const { step, fire } = setup();
    fire(ptr('pointerdown', 0, 0, 'mouse'));
    fire(ptr('pointerleave', 0, 0, 'mouse'));
    fire(ptr('pointerup', 0, 0, 'mouse'));
    expect(step).not.toHaveBeenCalled();
  });

  it('appui maintenu puis relâcher : pas d’exécution de plus, ni par le clic synthétique', () => {
    const { step, fire, btn } = setup();
    fire(ptr('pointerdown'));
    vi.advanceTimersByTime(HOLD_DELAY_MS + 400);
    const n = step.mock.calls.length;
    expect(n).toBeGreaterThan(1);
    fire(ptr('pointerup'));
    fire(click(1));
    vi.advanceTimersByTime(1000);
    expect(step).toHaveBeenCalledTimes(n);
    expect(btn.classes.has('is-holding')).toBe(false);
  });

  it('relâcher perdu, clic seul : un toucher, et la répétition ne part pas', () => {
    const { step, fire } = setup();
    fire(ptr('pointerdown'));
    fire(click(1)); // la WebView n'a jamais livré pointerup
    vi.advanceTimersByTime(3000);
    expect(step).toHaveBeenCalledOnce();
  });

  it('clic sans geste pointeur (VoiceOver, toucher dont iOS a perdu les pointeurs) : une exécution', () => {
    const { step, fire } = setup();
    fire(click(1));
    expect(step).toHaveBeenCalledOnce();
  });

  it('clic tardif (hors fenêtre d’absorption) : compté comme un nouveau toucher', () => {
    const { step, fire } = setup();
    fire(ptr('pointerdown'));
    fire(ptr('pointerup'));
    vi.advanceTimersByTime(HOLD_CLICK_SWALLOW_MS + 50);
    fire(click(1));
    expect(step).toHaveBeenCalledTimes(2);
  });

  it('clavier juste après un toucher : la touche compte', () => {
    const { step, fire } = setup();
    fire(ptr('pointerdown'));
    fire(ptr('pointerup'));
    fire(click(0));
    expect(step).toHaveBeenCalledTimes(2);
  });

  it('touchers rapides successifs : chacun compte une fois', () => {
    const { step, fire } = setup();
    for (let i = 0; i < 5; i++) {
      fire(ptr('pointerdown'));
      fire(ptr('pointerup'));
      fire(click(1));
      vi.advanceTimersByTime(60);
    }
    expect(step).toHaveBeenCalledTimes(5);
  });

  it('relâcher hors du bouton (reçu par la fenêtre seule) : rien, garde-fous retirés', () => {
    const { step, fire } = setup();
    fire(ptr('pointerdown'));
    win.direct(ptr('pointerup'));
    vi.advanceTimersByTime(2000);
    expect(step).not.toHaveBeenCalled();
    expect(win.count).toBe(0);
  });

  it('bouton désactivé : ni toucher ni clic', () => {
    const { step, fire, btn } = setup();
    btn.disabled = true;
    fire(ptr('pointerdown'));
    fire(ptr('pointerup'));
    fire(click(1));
    fire(click(0));
    expect(step).not.toHaveBeenCalled();
  });
});
