/**
 * Réglages et repères propres à cet appareil (localStorage), hors de la base et de la synchro.
 * Stockage refusé ou plein (navigation privée) : rien n'est gardé, et rien ne casse.
 */
export function readDevice(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** `null` : efface. */
export function writeDevice(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* le choix vaut pour cette visite */
  }
}

/** Valeur écrite en JSON ; `null` si elle manque ou ne se lit pas. */
export function readDeviceJson(key: string): unknown {
  try {
    return JSON.parse(readDevice(key) ?? 'null');
  } catch {
    return null;
  }
}
