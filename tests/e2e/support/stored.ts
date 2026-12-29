/** Lire ou écrire directement le stockage de l'appareil (invité, sans compte). */
import { expect, type Page } from '@playwright/test';

const kv = <T>(page: Page, op: 'get' | 'put' | 'getAllKeys', key: string, value?: unknown) =>
  page.evaluate(
    async ([op, key, value]) => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const req = indexedDB.open('kinetic-guest');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
      const tx = db.transaction('kv', op === 'put' ? 'readwrite' : 'readonly');
      const store = tx.objectStore('kv');
      const req =
        op === 'put'
          ? store.put(value, key)
          : op === 'get'
            ? store.get(key)
            : store.getAllKeys(IDBKeyRange.bound(key, `${key}\uffff`));
      await new Promise<void>((ok, no) => {
        tx.oncomplete = () => ok();
        tx.onerror = () => no(tx.error);
      });
      db.close();
      return req.result as T;
    },
    [op, key, value] as const,
  );

/** Valeur de `key` ; avec `value`, l'écrit d'abord. */
export async function stored<T>(page: Page, key: string, value?: T): Promise<T | undefined> {
  if (value !== undefined) await kv(page, 'put', key, value);
  return kv<T | undefined>(page, 'get', key);
}

/**
 * Séance en cours écrite d'elle-même, `sets` séries comprises. À attendre avant de recharger la
 * page ou d'en changer par son adresse : un essai va plus vite qu'une personne.
 */
export async function sessionWritten(page: Page, sets: number): Promise<void> {
  await expect
    .poll(async () => {
      type Kept = { session: { entries: { sets: unknown[] }[] } };
      const kept = await stored<Kept>(page, 'kinetic:training:active-session');
      return kept?.session.entries.reduce((n, e) => n + e.sets.length, 0);
    })
    .toBe(sets);
}

/** Corrige chaque valeur dont la clé commence par `prefix` (une séance par clé). */
export async function editStored<T>(
  page: Page,
  prefix: string,
  edit: (value: T) => void,
): Promise<void> {
  const keys = await kv<string[]>(page, 'getAllKeys', prefix);
  if (!keys.length) throw new Error(`Rien de stocké sous « ${prefix} »`);
  for (const key of keys) {
    const value = (await stored<T>(page, key))!;
    edit(value);
    await stored(page, key, value);
  }
}
