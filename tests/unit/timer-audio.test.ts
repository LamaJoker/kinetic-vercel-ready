/**
 * Bips des minuteurs (lib/timer-audio.ts), partagés par Minuteurs et le lecteur de
 * Mobilité : contexte créé au toucher, bip muet quand le son est coupé (vibration
 * gardée), contexte fermé en quittant la page.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const haptics = vi.hoisted(() => ({
  hapticLight: vi.fn(),
  hapticMedium: vi.fn(),
  hapticHeavy: vi.fn(),
  hapticSuccess: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/haptics', () => haptics);

const audio = await import('../../apps/web/src/lib/timer-audio');

class FakeParam {
  value = 0;
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}
class FakeContext {
  static created = 0;
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  currentTime = 1;
  destination = {};
  oscillators: Array<{ frequency: FakeParam; start: ReturnType<typeof vi.fn> }> = [];
  constructor() {
    FakeContext.created++;
    instances.push(this);
  }
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  createOscillator() {
    const osc = {
      type: '',
      frequency: new FakeParam(),
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    this.oscillators.push(osc);
    return osc;
  }
  createGain() {
    return { gain: new FakeParam(), connect: vi.fn() };
  }
}

const instances: FakeContext[] = [];

/** Dernier contexte audio créé par le module. */
function lastCtx(): FakeContext | null {
  return instances.at(-1) ?? null;
}

beforeEach(() => {
  FakeContext.created = 0;
  instances.length = 0;
  vi.stubGlobal('window', {
    AudioContext: FakeContext,
  });
  for (const f of Object.values(haptics)) f.mockClear();
});

afterEach(() => {
  audio.closeAudio();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('bips des minuteurs', () => {
  it('sans toucher préalable : aucun contexte, aucun bip, la vibration reste', () => {
    audio.playCue({ kind: 'count', n: 3 }, true);
    expect(FakeContext.created).toBe(0);
    expect(haptics.hapticLight).toHaveBeenCalledTimes(1);
  });

  it('au toucher : un seul contexte, repris s’il était suspendu', () => {
    audio.unlockAudio();
    audio.unlockAudio();
    expect(FakeContext.created).toBe(1);
    expect(lastCtx()!.resume).toHaveBeenCalled();
  });

  it('chaque signal joue sa note et sa vibration', () => {
    audio.unlockAudio();
    audio.playCue({ kind: 'count', n: 2 }, true);
    audio.playCue({ kind: 'work' }, true);
    audio.playCue({ kind: 'rest' }, true);
    expect(lastCtx()!.oscillators.map((o) => o.frequency.value)).toEqual([660, 990, 520]);
    expect(haptics.hapticHeavy).toHaveBeenCalledTimes(1);
    expect(haptics.hapticMedium).toHaveBeenCalledTimes(1);
  });

  it('fin : deux notes, la seconde différée', () => {
    vi.useFakeTimers();
    audio.unlockAudio();
    audio.playCue({ kind: 'done' }, true);
    expect(lastCtx()!.oscillators).toHaveLength(1);
    vi.advanceTimersByTime(250);
    expect(lastCtx()!.oscillators.map((o) => o.frequency.value)).toEqual([880, 1175]);
    expect(haptics.hapticSuccess).toHaveBeenCalledTimes(1);
  });

  it('son coupé : aucun bip, vibration seule', () => {
    audio.unlockAudio();
    for (const cue of [
      { kind: 'count', n: 1 },
      { kind: 'work' },
      { kind: 'rest' },
      { kind: 'done' },
    ] as const)
      audio.playCue(cue, false);
    expect(lastCtx()!.oscillators).toHaveLength(0);
    expect(haptics.hapticSuccess).toHaveBeenCalledTimes(1);
  });

  it('fermeture : contexte fermé, plus aucun bip ensuite (même différé)', () => {
    vi.useFakeTimers();
    audio.unlockAudio();
    const ctx = lastCtx()!;
    audio.playCue({ kind: 'done' }, true);
    audio.closeAudio();
    vi.advanceTimersByTime(250);
    expect(ctx.close).toHaveBeenCalled();
    expect(ctx.oscillators).toHaveLength(1);
    audio.beep(440, 100);
    expect(ctx.oscillators).toHaveLength(1);
    audio.closeAudio(); // déjà fermé : sans effet
  });

  it('retour au premier plan : contexte interrompu repris, rien sans contexte', () => {
    audio.resumeAudio();
    audio.unlockAudio();
    lastCtx()!.state = 'suspended';
    lastCtx()!.resume.mockClear();
    audio.resumeAudio();
    expect(lastCtx()!.resume).toHaveBeenCalledTimes(1);
  });

  it('navigateur sans Web Audio : rien ne casse', () => {
    vi.stubGlobal('window', {});
    audio.unlockAudio();
    audio.playCue({ kind: 'work' }, true);
    expect(haptics.hapticHeavy).toHaveBeenCalledTimes(1);
  });
});
