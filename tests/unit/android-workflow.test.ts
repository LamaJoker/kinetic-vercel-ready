/**
 * Workflow « Test Android (émulateur) » : l'émulateur de GitHub disparaissait sur
 * /achievements. Garde-fous du diagnostic et de l'écran réduit.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const yml = readFileSync(resolve(ROOT, '.github/workflows/android-test.yml'), 'utf8');
const runner = readFileSync(resolve(ROOT, 'tests/android/run-emulator.sh'), 'utf8');

/** Blocs d'étapes (« - name: … » ou « - uses: … ») dans l'ordre du fichier. */
function steps(): string[] {
  return yml.split(/\n(?= {6}- )/).slice(1);
}

describe('android-test.yml', () => {
  it('diagnostic de l’émulateur toujours exécuté, après le parcours et avant l’envoi de l’artefact', () => {
    const list = steps();
    const drive = list.findIndex((s) => s.includes('name: Drive the app'));
    const diag = list.findIndex((s) => s.includes('name: Emulator diagnostics'));
    const upload = list.findIndex((s) => s.includes('actions/upload-artifact'));
    expect(drive).toBeGreaterThan(-1);
    expect(diag).toBe(drive + 1);
    expect(upload).toBeGreaterThan(diag);
    const step = list[diag]!;
    expect(step).toContain('if: always()');
    expect(step).toMatch(
      /sudo dmesg -T \| grep -iE 'oom\|killed process\|qemu\|emulator\|segfault'/,
    );
    expect(step).toContain('free -m');
    expect(step).toContain('ls -la /tmp/android-runner/');
    expect(step).toMatch(/cp \/tmp\/android-runner\/emu-crash-\*\.db android-test\//);
  });

  it('écran 720×1600 et caméra simulée : instantané comme parcours, cache distinct', () => {
    const options = [...yml.matchAll(/emulator-options: (.*)/g)].map((m) => m[1]!);
    expect(options).toHaveLength(2);
    for (const o of options) {
      expect(o).toContain('-skin 720x1600');
      // Sans caméra, l'Appareil photo s'arrête à l'ouverture et l'app avec lui (plugins.mjs).
      expect(o).toContain('-camera-back emulated');
    }
    expect(yml).toMatch(/key: avd-.*-720x1600-camera\n/);
  });

  it('mode GPU inchangé dans ce lot (une seule variable à la fois)', () => {
    const options = [...yml.matchAll(/emulator-options: (.*)/g)].map((m) => m[1]!);
    for (const o of options) expect(o).toContain('-gpu swiftshader_indirect');
  });

  it('run-emulator.sh fixe 720×1600 à 320 dpi avant de lancer le pilote', () => {
    const drive = runner.indexOf('tests/android/drive.py');
    expect(runner.indexOf('adb shell wm size 720x1600')).toBeGreaterThan(-1);
    expect(runner.indexOf('adb shell wm size 720x1600')).toBeLessThan(drive);
    expect(runner.indexOf('adb shell wm density 320')).toBeGreaterThan(-1);
    expect(runner.indexOf('adb shell wm density 320')).toBeLessThan(drive);
  });

  it('cache Gradle (Maven Central renvoie parfois 429) dans les deux workflows Android', () => {
    const apps = readFileSync(resolve(ROOT, '.github/workflows/apps.yml'), 'utf8');
    for (const w of [yml, apps]) {
      expect(w).toMatch(
        /uses: actions\/setup-java@v4\n\s+with:[\s\S]*?cache: gradle\n\s+cache-dependency-path:/,
      );
      expect(w).toContain('apps/web/android/gradle/wrapper/gradle-wrapper.properties');
    }
  });
});
