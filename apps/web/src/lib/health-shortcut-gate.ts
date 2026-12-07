/**
 * Apple Santé via l'app Raccourcis : disponible seulement dans l'app iPhone (le web, la PWA
 * et Android n'ont pas Raccourcis ; Android garde Health Connect, lib/health.ts).
 * Petit module du démarrage : le reste (lib/health-shortcut.ts) est chargé à la demande.
 */
import { Capacitor } from '@capacitor/core';

/**
 * Build E2E seulement : `window.__kineticTestIosShortcuts = true` simule l'iPhone
 * (tests/e2e/health-shortcuts.spec.ts). Lu seulement derrière VITE_E2E.
 */
export function testIphone(): boolean {
  return (
    (window as Window & { __kineticTestIosShortcuts?: boolean }).__kineticTestIosShortcuts === true
  );
}

export function healthShortcutsAvailable(): boolean {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') return true;
  // Compilé uniquement dans les builds E2E (VITE_E2E=true) : absent du bundle de production.
  return import.meta.env.VITE_E2E === 'true' && testIphone();
}
