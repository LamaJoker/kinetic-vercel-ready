/**
 * Rappels et fin de repos sur Android : ce que Kinetic attend de @capacitor/local-notifications,
 * lu dans le code compilé par Gradle. La 8.3, réécrite, ne le fait plus :
 *  - annuler la fin du repos laisse « Repos terminé » affiché une fois la série reprise ;
 *  - programmer un rappel ouvre les réglages du téléphone (Android 12, alarmes exactes refusées),
 *    donc en pleine séance ;
 *  - une heure déjà passée est affichée tout de suite au lieu d'être ignorée.
 * D'où la version fixée dans package.json et .github/dependabot.yml. Pour passer à la suivante :
 * retirer aussi l'alerte affichée (removeDeliveredNotifications), demander une alarme non exacte
 * quand l'exacte est refusée (isExactNotification) et écarter une heure passée, dans
 * lib/training/rest-alert.ts, lib/reminders.ts et lib/protein-reminder.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const ANDROID = resolve(ROOT, 'apps/web/android');
const read = (path: string) => readFileSync(path, 'utf8');

/** Dossier du plugin compilé par Gradle, tel que l'écrit `cap sync`. */
const plugin = /':capacitor-local-notifications'\)\.projectDir = new File\('([^']+)'\)/.exec(
  read(resolve(ANDROID, 'capacitor.settings.gradle')),
)![1]!;
const java = (name: string) =>
  read(
    resolve(
      ANDROID,
      plugin,
      `src/main/java/com/capacitorjs/plugins/localnotifications/${name}.java`,
    ),
  );
/** Corps d'une méthode, de sa signature à l'accolade fermante de même retrait. */
const body = (source: string, signature: string) => {
  const from = source.indexOf(signature);
  expect(from, signature).toBeGreaterThan(-1);
  return source.slice(from, source.indexOf('\n    }\n', from));
};

describe('plugin LocalNotifications compilé dans l’app Android', () => {
  it('annuler retire aussi l’alerte déjà affichée', () => {
    expect(body(java('LocalNotificationManager'), 'public void cancel(PluginCall call)')).toContain(
      'dismissVisibleNotification(id);',
    );
  });

  it('programmer n’ouvre jamais un autre écran', () => {
    const plan = body(java('LocalNotificationsPlugin'), 'public void schedule(PluginCall call)');
    expect(plan).toContain('manager.schedule(call, localNotifications)');
    expect(plan).not.toContain('startActivity');
    expect(java('LocalNotificationManager')).not.toContain('REQUEST_SCHEDULE_EXACT_ALARM');
  });

  it('une heure passée est ignorée', () => {
    expect(
      body(java('LocalNotificationManager'), 'private void triggerScheduledNotification('),
    ).toMatch(/if \(at\.getTime\(\) < new Date\(\)\.getTime\(\)\) \{[^}]*return;/);
  });

  it('version fixée partout, tant que ce qui précède n’a pas été repris', () => {
    for (const file of ['package.json', 'apps/web/package.json']) {
      const { dependencies, devDependencies } = JSON.parse(read(resolve(ROOT, file))) as Record<
        string,
        Record<string, string>
      >;
      const wanted = { ...dependencies, ...devDependencies }['@capacitor/local-notifications'];
      expect(wanted, file).toMatch(/^8\.2\.\d+$/);
    }
  });
});
