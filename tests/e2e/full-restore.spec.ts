/**
 * Restauration complète, de bout en bout : la démo sert de « vrai » compte (séances,
 * nutrition, poids, mobilité, routine…), on exporte la sauvegarde JSON depuis Profil,
 * puis un appareil neuf (contexte de navigateur vierge) l'importe. Toutes les données
 * sauvegardées doivent revenir à l'identique, et les pages principales les afficher.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  clickDemoAndWaitForReload,
  DEMO_NOW,
  demoAsRealData,
  isIgnorablePageError,
  reloadedBy,
} from './support/demo';
import { twoColors } from './support/pictures';
import { stored } from './support/stored';

const BASE = 'http://localhost:3000';

/** Clés jamais copiées (propres à l'appareil) : miroir de `SKIP_KEYS` (lib/backup.ts). */
const DEVICE_KEYS = new Set([
  'kinetic:sync:last-at',
  'kinetic:sync:cursor',
  'kinetic:sync:outbox',
  'kinetic:training:sessions',
  'kinetic:training:exercises',
  'kinetic:training:catalog-version',
  'kinetic:deviceId',
  'kinetic:demo:manifest',
  'kinetic:training:active-session',
  'kinetic:schema-version',
  'kinetic:schema-migration',
  'kinetic:pending:task-mutation',
  'kinetic:migrated-to',
  'kinetic:sync:fallback-journal',
  'kinetic:backup:restore-undo',
]);
const isDeviceKey = (k: string) => DEVICE_KEYS.has(k) || k.startsWith('kinetic:training:session:');

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.querySelector('#app')?.getAttribute('aria-busy') !== 'true',
  );
}

/** Toutes les entrées de la base locale (IndexedDB « kinetic-guest », magasin « kv »). */
async function dumpKv(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((done, fail) => {
        const req = indexedDB.open('kinetic-guest');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const out: Record<string, unknown> = {};
          const tx = req.result.transaction('kv', 'readonly');
          const cursor = tx.objectStore('kv').openCursor();
          cursor.onsuccess = () => {
            const c = cursor.result;
            if (!c) return;
            out[String(c.key)] = c.value;
            c.continue();
          };
          tx.oncomplete = () => {
            req.result.close();
            done(out);
          };
          tx.onerror = () => fail(tx.error);
        };
      }),
  );
}

function sessionCount(kv: Record<string, unknown>): number {
  const list = kv['kinetic:training:sessions'];
  if (Array.isArray(list)) return list.length;
  return Object.keys(kv).filter((k) => k.startsWith('kinetic:training:session:')).length;
}

test.describe('Sauvegarde complète : export puis restauration sur un appareil neuf', () => {
  test.setTimeout(90_000);

  test('toutes les données sauvegardées reviennent à l’identique', async ({ page, browser }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => {
      if (!isIgnorablePageError(e.message)) errors.push(e.message);
    });

    // ── Appareil A : la démo, puis export JSON depuis Profil › Données.
    // Horloge posée dès le premier chargement (comme sur B) : sinon une écriture datée du
    // vrai jour (ex. remise à zéro quotidienne de Vitalité) pouvait précéder la démo.
    const now = DEMO_NOW;
    await page.clock.install({ time: now });
    await page.goto(`${BASE}/onboarding`);
    await waitForApp(page);
    await clickDemoAndWaitForReload(page, { ownClock: true });
    // Une sauvegarde laisse la démo de côté : ses données passent ici pour de vraies.
    await demoAsRealData(page);
    await waitForApp(page);
    const photo = `data:image/jpeg;base64,${(await twoColors(page)).toString('base64')}`;
    await stored(page, 'kinetic:avatar', { src: photo, at: DEMO_NOW.toISOString(), shared: false });
    // Succès calculés au premier temps mort après l'ouverture : relevés avant, il en manquerait.
    await expect
      .poll(async () => (await stored<string[]>(page, 'kinetic:achievements:unlocked')) ?? [], {
        timeout: 15_000,
      })
      .toContain('sessions:1');
    const before = await dumpKv(page);
    const sessionsBefore = sessionCount(before);
    expect(sessionsBefore).toBeGreaterThan(0);

    await page.goto(`${BASE}/profile?vue=donnees`);
    await waitForApp(page);
    const exportRow = page.locator('.k-row', { hasText: 'Exporter' }).filter({
      has: page.getByRole('button', { name: 'JSON' }),
    });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      exportRow.getByRole('button', { name: 'JSON' }).click(),
    ]);
    const file = await download.path();
    expect(file).toBeTruthy();

    // ── Appareil B : navigateur vierge, onboarding passé, import du fichier.
    const fresh = await browser.newContext();
    const other = await fresh.newPage();
    // Même date que l'appareil A (démo à date figée) : « dernier passage » identique.
    await other.clock.install({ time: DEMO_NOW });
    other.on('pageerror', (e) => {
      if (!isIgnorablePageError(e.message)) errors.push(e.message);
    });
    await other.addInitScript(() => {
      (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    });
    await other.goto(`${BASE}/profile?vue=donnees`);
    await waitForApp(other);
    expect(sessionCount(await dumpKv(other))).toBe(0);

    await other.locator('input[type="file"][accept*=".json"]').setInputFiles(file!);
    const sheet = other.locator('[x-show="showRestoreSheet"]');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('dans la sauvegarde');
    await reloadedBy(other, () =>
      sheet.getByRole('button', { name: 'Restaurer la sauvegarde' }).click(),
    );
    await waitForApp(other);

    const after = await dumpKv(other);
    // Séances : même nombre (fusion par identifiant).
    expect(sessionCount(after)).toBe(sessionsBefore);
    // Toutes les autres données sauvegardées : identiques, clé par clé.
    const restored = Object.keys(before).filter((k) => k.startsWith('kinetic:') && !isDeviceKey(k));
    expect(restored.length).toBeGreaterThan(10);
    const missing = restored.filter((k) => !(k in after));
    expect(missing).toEqual([]);
    for (const key of restored) expect(after[key], key).toEqual(before[key]);
    expect(restored).toContain('kinetic:avatar'); // la photo de profil suit, elle aussi
    await other.goto(`${BASE}/profile`);
    await expect(
      other.getByRole('button', { name: 'Photo de profil' }).locator('img'),
    ).toHaveAttribute('src', photo);

    // Les pages principales affichent les données restaurées.
    await other.goto(`${BASE}/seances`);
    await waitForApp(other);
    await expect(other.locator('[id^="history-"]').first()).toBeVisible();
    await other.goto(`${BASE}/nutrition`);
    await waitForApp(other);
    await expect(other.getByText(/kcal/).first()).toBeVisible();

    await fresh.close();
    expect(errors).toEqual([]);
  });
});
