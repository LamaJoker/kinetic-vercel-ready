/**
 * Battement commun des lecteurs plein écran (Minuteurs, Mobilité) : un tic toutes les
 * 200 ms, écran maintenu allumé, recalage immédiat au retour au premier plan.
 */
import { resumeAudio } from './timer-audio';
import { createSessionWakeLock, wakeLockEnabled, wakeLockSupported } from './wake-lock';

export interface TickingHost {
  _tick: ReturnType<typeof setInterval> | null;
  _lock: ReturnType<typeof createSessionWakeLock> | null;
  _onVisible: (() => void) | null;
  tick(): void;
}

export function startTicking(host: TickingHost): void {
  stopTicking(host);
  host._tick = setInterval(() => host.tick(), 200);
  if (wakeLockSupported() && wakeLockEnabled()) {
    host._lock = createSessionWakeLock({
      request: () => navigator.wakeLock.request('screen'),
      isVisible: () => document.visibilityState === 'visible',
    });
    void host._lock.setSessionActive(true);
  }
  // Retour au premier plan : recalage immédiat (et verrou d'écran redemandé).
  host._onVisible = () => {
    void host._lock?.refresh();
    if (document.visibilityState !== 'visible') return;
    // iOS suspend (« interrupted ») le contexte audio en arrière-plan.
    resumeAudio();
    host.tick();
  };
  document.addEventListener('visibilitychange', host._onVisible);
}

export function stopTicking(host: TickingHost): void {
  if (host._tick) clearInterval(host._tick);
  host._tick = null;
  if (host._lock) void host._lock.setSessionActive(false);
  host._lock = null;
  if (host._onVisible) document.removeEventListener('visibilitychange', host._onVisible);
  host._onVisible = null;
}
