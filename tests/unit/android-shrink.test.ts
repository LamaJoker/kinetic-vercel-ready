/**
 * App Android allégée par R8 (de 12 à 4 Mo) : le code des bibliothèques jamais appelé est
 * retiré. Garde-fous : rien de ce qui parle au téléphone ne l'est, et les émulateurs
 * essaient exactement le code publié (tests/android/plugins.mjs).
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  closeScreen,
  freezes,
  missingCode,
  notificationIcon,
  screenItems,
  topActivity,
} from '../android/plugins.mjs';

const ROOT = resolve(__dirname, '../..');
const APP = 'apps/web/android/app';
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const gradle = read(`${APP}/build.gradle`);
const rules = read(`${APP}/proguard-rules.pro`);

function filesUnder(dir: string, ext: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    return e.isDirectory() ? filesUnder(full, ext) : ext.test(e.name) ? [full] : [];
  });
}

/** Paquets gardés entiers : « -keep class x.y.** { *; } ». */
const kept = [...rules.matchAll(/^-keep class ([\w.]+)\.\*\* \{ \*; \}$/gm)].map((m) => m[1]!);
const isKept = (pkg: string) => kept.some((k) => pkg === k || pkg.startsWith(`${k}.`));

describe('R8 : ce qui parle au téléphone est gardé entier', () => {
  const settings = read('apps/web/android/capacitor.settings.gradle');
  const modules = [
    ...settings.matchAll(/project\('(:[\w-]+)'\)\.projectDir = new File\('\.\.\/\.\.\/([^']+)'\)/g),
  ].map((m) => [m[1]!, resolve(ROOT, 'apps', '..', m[2]!.replace(/^\.\.\//, ''))] as const);

  it('Capacitor et chaque extension installée, sources à l’appui', () => {
    expect(modules.length).toBeGreaterThan(8);
    for (const [name, dir] of modules) {
      const src = join(dir, 'src/main');
      expect(existsSync(src), `${name} : ${src}`).toBe(true);
      const packages = new Set(
        filesUnder(src, /\.(java|kt)$/).map(
          (f) => /^package ([\w.]+)/m.exec(readFileSync(f, 'utf8'))?.[1] ?? f,
        ),
      );
      expect(packages.size, name).toBeGreaterThan(0);
      for (const pkg of packages) expect(isKept(pkg), `${name} : ${pkg}`).toBe(true);
    }
  });

  it('le code Android de Kinetic aussi', () => {
    for (const f of filesUnder(resolve(ROOT, APP, 'src/main/java'), /\.java$/))
      expect(isKept(/^package ([\w.]+)/m.exec(readFileSync(f, 'utf8'))![1]!), f).toBe(true);
  });

  it('rien de renommé ni de réécrit ; les ressources ne sont pas triées', () => {
    expect(gradle).toMatch(/release \{[\s\S]*?minifyEnabled true/);
    expect(rules).toMatch(/^-dontobfuscate$/m);
    expect(rules).toMatch(/^-dontoptimize$/m);
    // Tri des ressources : il retire l'icône des rappels, nommée seulement par le code web.
    expect(gradle).not.toMatch(/shrinkResources true/);
    expect(existsSync(resolve(ROOT, APP, 'src/main/res/drawable/ic_stat_kinetic.xml'))).toBe(true);
  });
});

describe('APK d’essai : le code publié, jamais distribué', () => {
  it('même compilation que la version publiée, ouverte au pilote par le seul manifeste', () => {
    expect(gradle).toMatch(/essai \{\s+initWith release\n/);
    expect(gradle).not.toMatch(/debuggable/);
    expect(read(`${APP}/src/essai/AndroidManifest.xml`)).toContain('android:debuggable="true"');
    expect(read(`${APP}/src/main/AndroidManifest.xml`)).not.toContain('debuggable');
    expect(existsSync(resolve(ROOT, APP, 'src/release'))).toBe(false);
  });

  it('les émulateurs l’essaient ; la publication ne le connaît pas', () => {
    const test = read('.github/workflows/android-test.yml');
    expect(test).toContain('./gradlew assembleEssai ');
    expect(test).toMatch(/run-emulator\.sh \S+\/apk\/essai\/app-essai\.apk android-test/);
    expect(read('tests/android/run-emulator.sh')).toContain('node tests/android/plugins.mjs');
    const apps = read('.github/workflows/apps.yml');
    expect(apps).toContain('./gradlew assembleRelease ');
    expect(apps).not.toMatch(/essai\/app-essai|assembleEssai/);
    // Limite de poids de l'APK publié : un ajout lourd bloque la publication.
    expect(apps).toMatch(/name: Check APK size[\s\S]*?"\$size" -gt 5000000[\s\S]*?exit 1/);
  });
});

describe('plugins.mjs : chaque fonction du téléphone utilisée par l’app est essayée', () => {
  const driver = read('tests/android/plugins.mjs');
  const tried = new Set(
    [...driver.matchAll(/\(\s*'(\w+)',\s*'(\w+)'/g)].map((m) => `${m[1]}.${m[2]}`),
  );
  /** Nom de l'objet dans le code → nom de l'extension. */
  const NAMES: Record<string, string> = { CapApp: 'App', health: 'Health' };
  const PLUGINS =
    'App|CapApp|BarcodeScanner|Browser|CapacitorHttp|Filesystem|Haptics|health|KineticIcon|KineticWidget|LocalNotifications|Share|SplashScreen|StatusBar';
  const NOT_TRIED: Record<string, string> = {
    'App.addListener': 'posé au démarrage par l’app elle-même',
    'LocalNotifications.addListener': 'posé au démarrage par l’app elle-même',
    'App.exitApp': 'ferme l’app',
  };

  it('aucun appel oublié', () => {
    const used = new Map<string, string>();
    for (const dir of ['apps/web/src', 'packages/adapter-web/src']) {
      for (const f of filesUnder(resolve(ROOT, dir), /\.ts$/)) {
        const src = readFileSync(f, 'utf8');
        if (!/@capacitor|@capgo|registerPlugin|loadPlugin/.test(src)) continue;
        for (const m of src.matchAll(new RegExp(`\\b(${PLUGINS})\\.(\\w+)\\(`, 'g')))
          used.set(`${NAMES[m[1]!] ?? m[1]}.${m[2]}`, f);
      }
    }
    expect(used.size).toBeGreaterThan(25);
    const forgotten = [...used].filter(([k]) => !tried.has(k) && !(k in NOT_TRIED));
    expect(forgotten).toEqual([]);
  });
});

describe('plugins.mjs : lecture des journaux', () => {
  const log = (pid: number, text: string) =>
    `12-24 13:26:32.470 E/AndroidRuntime(${String(pid).padStart(5)}): ${text}`;
  const start =
    '12-24 13:26:30.001 I/ActivityManager(  612): Start proc 5521:com.lamajoker.kinetic/u0a195 for next-top-activity {com.lamajoker.kinetic/com.lamajoker.kinetic.MainActivity}';

  it('signale un code absent de l’app, pas celui d’une autre app ni une classe d’Android', () => {
    const missing = 'java.lang.NoClassDefFoundError: Failed resolution of: Lkotlin/text/Regex;';
    const lines = [
      start,
      log(5521, missing),
      log(5521, missing),
      log(999, missing),
      log(5521, 'java.lang.ClassNotFoundException: android.window.BackEvent'),
      log(
        5521,
        'Failed resolution of: Landroid/view/OnReceiveContentListener; (NoClassDefFoundError)',
      ),
      log(5521, 'java.lang.ClassNotFoundException: androidx.health.connect.client.X'),
      log(5521, 'tout va bien'),
    ];
    expect(missingCode(lines.join('\r\n'))).toEqual([
      missing,
      'java.lang.ClassNotFoundException: androidx.health.connect.client.X',
    ]);
  });

  it('« Kinetic ne répond pas » : dit si c’est l’émulateur sans carte graphique, ou l’app', () => {
    // Extraits de l'essai Android 16 du 29 décembre 2026.
    const anr = (time: string, pid: number, load: string, app = 'com.lamajoker.kinetic') =>
      [
        `ANR in ${app} (${app}/.MainActivity)`,
        `PID: ${pid}`,
        'Reason: Input dispatching timed out (Waited 5000ms for FocusEvent(hasFocus=true))',
        `Load: ${load} / 5.13 / 3.22`,
      ].map((text) => `12-29 ${time} E/ActivityManager(  667): ${text}`);
    const image = (time: string, pid: number, start: number, swap: number) =>
      `12-29 ${time} I/HWUI    (${pid}): Davey! duration=5750ms; Flags=0, SyncStart=432889405703, IssueDrawCommandsStart=${start}, SwapBuffers=${swap}, FrameCompleted=438458304388, `;
    const long = [432889432353, 438433859418] as const; // 5,5 s de dessin
    const log = [
      ...anr('12:36:03.923', 3330, '29.03'),
      image('12:42:20.890', 10015, ...long),
      ...anr('12:42:21.032', 10015, '3.18'),
      // L'app bloquée : image dessinée en 10 ms, ou lente mais d'un autre lancement, ou bien avant.
      image('12:50:01.000', 777, 432889432353, 432899432353),
      ...anr('12:50:02.000', 777, '3.28'),
      image('12:52:00.000', 778, ...long),
      ...anr('12:52:01.000', 779, '3.28'),
      ...anr('12:53:00.000', 778, '3.28'),
      ...anr('12:54:00.000', 1200, '1.00', 'com.android.systemui'),
    ];
    expect(freezes(log.join('\n')).map((f) => [f.at, f.cause])).toEqual([
      ['12:36:03', 'machine saturée (charge 29.03)'],
      ['12:42:21', 'image dessinée en 5.5 s, sans carte graphique'],
      ['12:50:02', null],
      ['12:52:01', null],
      ['12:53:00', null],
    ]);
  });

  it('retrouve l’icône du rappel affiché et l’écran au premier plan', () => {
    const dump = `  Notification List:
    NotificationRecord(0x01: pkg=com.android.systemui user=UserHandle{0} id=990001 tag=null)
      icon=Icon(typ=RESOURCE pkg=com.android.systemui id=0x7f080001)
    NotificationRecord(0x0d4b7b6d: pkg=com.lamajoker.kinetic user=UserHandle{0} id=990001 tag=null importance=3 key=0|com.lamajoker.kinetic|990001|null|10195: Notification(channel=default))
      uid=10195 userId=0
      icon=Icon(typ=RESOURCE pkg=com.lamajoker.kinetic id=0x7f0700a3)`;
    expect(notificationIcon(dump, 990001)).toBe('0x7f0700a3');
    expect(notificationIcon(dump, 12)).toBeNull();
    const activity = 'ActivityRecord{8f1 u0 com.lamajoker.kinetic/.MainActivity t12}';
    expect(topActivity(`  topResumedActivity=${activity}`)).toBe(
      'com.lamajoker.kinetic/.MainActivity',
    );
    expect(topActivity(`    mResumedActivity: ${activity}`)).toBe(
      'com.lamajoker.kinetic/.MainActivity',
    );
    expect(topActivity('rien')).toBe('');
  });

  it('retrouve où toucher un élément d’un écran d’Android', () => {
    const node = (fields: string, bounds: string, id = '') =>
      `<node index="0" ${fields} resource-id="${id}" class="android.widget.TextView" bounds="${bounds}" />`;
    const xml = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${node(
      'text="" content-desc="Show roots"',
      '[0,48][112,160]',
    )}${node(
      'text="Add automatically" content-desc="" clickable="true"',
      '[400,900][680,980]',
      'android:id/button1',
    )}${node('text="strong.csv" content-desc=""', '[24,600][360,641]')}${node(
      'text="" content-desc=""',
      '[0,0][720,1600]',
    )}</hierarchy>`;
    expect(screenItems(xml)).toEqual([
      { name: 'Show roots', id: '', x: 56, y: 104, height: 112, button: false },
      {
        name: 'Add automatically',
        id: 'android:id/button1',
        x: 540,
        y: 940,
        height: 80,
        button: true,
      },
      { name: 'strong.csv', id: '', x: 192, y: 620.5, height: 41, button: false },
    ]);
    expect(screenItems('ERROR: could not get idle state.')).toEqual([]);
  });
});

describe('essai Android : un autre écran se referme', () => {
  const folder = mkdtempSync(join(tmpdir(), 'faux-telephone-'));
  const state = join(folder, 'etat.json');
  const path = process.env['PATH'];
  // Faux « adb » : Chrome au premier plan, et la fenêtre d'Android qui prend les appuis.
  writeFileSync(
    join(folder, 'adb'),
    `#!${process.execPath}
const fs = require('node:fs');
const s = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8'));
const command = process.argv.slice(3).join(' ');
if (command === 'dumpsys window windows' && s.frozen) console.log('Window{1 u0 Application Not Responding: com.lamajoker.kinetic}');
if (command === 'dumpsys activity activities') console.log('  topResumedActivity=ActivityRecord{1 u0 ' + s.top + ' t1}');
if (command.startsWith('cat ') && s.frozen) console.log('<node text="Wait" resource-id="android:id/aerr_wait" clickable="true" bounds="[0,0][10,10]" />');
if (command === 'input tap 5 5') s.frozen = false;
if (command === 'input keyevent KEYCODE_BACK' && !s.frozen) s.top = 'com.lamajoker.kinetic/.MainActivity';
fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(s));
`,
    { mode: 0o755 },
  );
  afterEach(() => {
    vi.useRealTimers();
    process.env['PATH'] = path;
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it.each([false, true])('« ne répond pas » posé devant : %s', async (frozen) => {
    const chrome = 'com.android.chrome/org.chromium.chrome.browser.firstrun.FirstRunActivity';
    writeFileSync(state, JSON.stringify({ top: chrome, frozen }));
    process.env['PATH'] = `${folder}:${path}`;
    vi.useFakeTimers();
    const seen = closeScreen();
    const done = expect(seen).resolves.toBe(chrome);
    await vi.advanceTimersByTimeAsync(20_000);
    await done;
  });
});
