/**
 * « Continuer avec Google » sur Android : l'écran intermédiaire de @capacitor/browser doit
 * trouver, dès sa création, qui lui dit quoi ouvrir. Dans l'ordre du plugin (8.0.3, et encore
 * 9.0.3), l'écran est lancé d'abord : sur un téléphone occupé à cet instant, il reste vide,
 * transparent, par-dessus l'app, et `Browser.open` ne répond jamais (vu dans l'émulateur
 * Android 11). Corrigé par patches/@capacitor__browser@8.0.3.patch.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ANDROID = resolve(__dirname, '../../apps/web/android');
const read = (path: string) => readFileSync(path, 'utf8');

/** Dossier du plugin compilé par Gradle, tel que l'écrit `cap sync`. */
const plugin = /':capacitor-browser'\)\.projectDir = new File\('([^']+)'\)/.exec(
  read(resolve(ANDROID, 'capacitor.settings.gradle')),
)![1]!;
const java = (name: string) =>
  read(resolve(ANDROID, plugin, `src/main/java/com/capacitorjs/plugins/browser/${name}.java`));

describe('plugin Browser compilé dans l’app Android', () => {
  it('l’écouteur est posé avant d’ouvrir l’écran intermédiaire', () => {
    const open = /public void open\(PluginCall call\) \{([\s\S]*?)\n {4}\}/.exec(
      java('BrowserPlugin'),
    )![1]!;
    const listener = open.indexOf('setBrowserControllerListener((activity) ->');
    const start = open.indexOf('.startActivity(intent)');
    expect(listener).toBeGreaterThan(0);
    expect(start).toBeGreaterThan(listener);
    expect(open.split('.startActivity(')).toHaveLength(2);
  });

  it('cet écran s’en sert dès sa création : sinon, l’ordre n’a plus d’importance', () => {
    const create = /void onCreate\([^)]*\) \{([\s\S]*?)\n {4}\}/.exec(
      java('BrowserControllerActivity'),
    )![1]!;
    expect(create).toContain('browserControllerListener.onControllerReady(this)');
  });
});
