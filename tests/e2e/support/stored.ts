/** Lire ou écrire directement le stockage de l'appareil (invité, sans compte). */
import type { Page } from '@playwright/test';

/** Valeur de `key` ; avec `value`, l'écrit d'abord. À faire hors d'un enregistrement en cours. */
export function stored<T>(page: Page, key: string, value?: T): Promise<T | undefined> {
  return page.evaluate(
    async ([key, value]) => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const req = indexedDB.open('kinetic-guest');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
      const tx = db.transaction('kv', value === undefined ? 'readonly' : 'readwrite');
      const kv = tx.objectStore('kv');
      if (value !== undefined) kv.put(value, key);
      const req = kv.get(key);
      await new Promise<void>((ok, no) => {
        tx.oncomplete = () => ok();
        tx.onerror = () => no(tx.error);
      });
      db.close();
      return req.result as T | undefined;
    },
    [key, value] as [string, T | undefined],
  );
}
