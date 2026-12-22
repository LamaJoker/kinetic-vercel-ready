/**
 * Détection de l'app installée sans importer `@capacitor/core` (audit qualité QA-14) :
 * pour les modules chargés au démarrage qui ne doivent pas tirer Capacitor.
 * `window.Capacitor` existe aussi sur le web (créé par `@capacitor/core`) : seul
 * `isNativePlatform()` fait foi.
 */
export function isNativeShell(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
      .Capacitor;
    return cap?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

export type InstalledOn = 'android' | 'ios';

/** Téléphone de l'app installée (à n'appeler qu'après `isNativeShell()`). */
export function installedPlatform(): InstalledOn {
  const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor;
  return cap?.getPlatform?.() === 'ios' ? 'ios' : 'android';
}
