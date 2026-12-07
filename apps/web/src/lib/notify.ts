import { STORAGE_KEYS } from '@kinetic/core';

export type NotifyKind = 'success' | 'error' | 'warning' | 'info';

/**
 * Message bref à l'utilisateur (toast, voir ToastNotifier) : point unique de l'app.
 * `duration` (ms) : plus long que TOAST_MS pour un texte à lire ou à retenir.
 */
export function notify(kind: NotifyKind, message: string, duration?: number): void {
  if (typeof window === 'undefined') return; // hors navigateur (tests) : rien à afficher
  const detail = duration ? { kind, message, duration } : { kind, message };
  window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_NOTIFY, { detail }));
}
