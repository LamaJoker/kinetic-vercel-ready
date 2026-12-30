/**
 * Appelle dans l'émulateur chaque fonction du téléphone dont Kinetic se sert.
 *
 * L'app publiée est allégée : R8 retire le code qu'il juge inutile (proguard-rules.pro). Un
 * oubli ne se verrait qu'à l'usage, chez les testeurs. L'APK d'essai contient exactement ce
 * code ; les appels passent par le pont de Capacitor, comme ceux de l'app, grâce aux outils
 * de la WebView (protocole de Chrome, aucune dépendance). Sont signalés : une réponse
 * inattendue, un arrêt de l'app, et toute trace de code ou de ressource absents dans le
 * journal complet (parcours des écrans et copie Android compris).
 *
 * Usage : node tests/android/plugins.mjs <APK d'essai> <dossier de sortie>
 * Ajoute ses constats à problems.json ; code de sortie 1 s'il y en a.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = 'com.lamajoker.kinetic';
const MAIN = `${PKG}/.MainActivity`;
const PORT = 9333;
const SITE = 'https://kinetic-xi-ten.vercel.app';
const PUBLISHED = 'https://github.com/LamaJoker/Kinetic/releases';
const HEALTH_READ = ['steps', 'sleep', 'heartRate', 'calories', 'weight', 'bodyFat', 'workouts'];
const HEALTH_PERMISSIONS = [
  ...[
    'STEPS',
    'SLEEP',
    'HEART_RATE',
    'ACTIVE_CALORIES_BURNED',
    'WEIGHT',
    'BODY_FAT',
    'EXERCISE',
  ].map((p) => `READ_${p}`),
  'WRITE_WEIGHT',
  'WRITE_BODY_FAT',
];

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── Lecture des journaux ───────────────────────────────────────────────── */

const MISSING =
  /NoClassDefFoundError|ClassNotFoundException|NoSuch(?:Method|Field)(?:Error|Exception)|VerifyError|AbstractMethodError|IncompatibleClassChangeError|UnsatisfiedLinkError|InstantiationException|ServiceConfigurationError|Resources\$NotFoundException|FATAL EXCEPTION/;

/** Traces de code ou de ressource absents, dans les seuls processus de l'app (logcat -v time). */
export function missingCode(log) {
  const pids = new Set();
  for (const m of log.matchAll(/Start proc (\d+):com\.lamajoker\.kinetic\//g)) pids.add(m[1]);
  const found = new Set();
  for (const line of log.split(/\r?\n/)) {
    const m = /^\S+ \S+ [VDIWEF]\/[^(]*\(\s*(\d+)\): (.*)$/.exec(line);
    if (!m || !pids.has(m[1]) || !MISSING.test(m[2])) continue;
    // Classe du SYSTÈME absente d'un Android plus ancien : les bibliothèques la cherchent exprès.
    if (/(?:resolution of: L|find class "|Exception: )android[./]/.test(m[2])) continue;
    found.add(m[2].slice(0, 300));
  }
  return [...found];
}

/**
 * Blocages de l'app vus par Android (« ANR », logcat -v time), et leur cause quand ce n'est pas elle :
 * sans carte graphique, l'émulateur met plusieurs secondes à dessiner une première image (« Davey! »,
 * de l'ordre de dessiner à l'image rendue), ou sa machine est saturée (12 tâches pour 3 cœurs).
 */
export function freezes(log) {
  const lines = log.split(/\r?\n/);
  const clock = (line) => {
    const [, h, m, s] = /^\S+ (\d+):(\d+):([\d.]+)/.exec(line) ?? [];
    return h * 3600 + m * 60 + Number(s);
  };
  const images = lines.flatMap((line) => {
    const m = /\(\s*(\d+)\): Davey!.* IssueDrawCommandsStart=(\d+), SwapBuffers=(\d+)/.exec(line);
    return m ? [{ pid: m[1], at: clock(line), seconds: (m[3] - m[2]) / 1e9 }] : [];
  });
  return lines.flatMap((line, i) => {
    if (!line.includes(`ANR in ${PKG} `)) return [];
    const report = lines.slice(i, i + 12).join('\n');
    const id = /PID: (\d+)/.exec(report)?.[1];
    const load = Number(/Load: ([\d.]+)/.exec(report)?.[1] ?? 0);
    const drawing = Math.max(
      0,
      ...images
        .filter((d) => d.pid === id && Math.abs(d.at - clock(line)) < 15)
        .map((d) => d.seconds),
    );
    const slow = drawing >= 4 && `image dessinée en ${drawing.toFixed(1)} s, sans carte graphique`;
    const cause = slow || (load >= 12 && `machine saturée (charge ${load})`) || null;
    return [{ at: line.slice(6, 14), load, cause }];
  });
}

/** Icône d'une notification affichée (dumpsys notification) : numéro de ressource, ou null. */
export function notificationIcon(dump, id) {
  const block = dump
    .split('NotificationRecord(')
    .find((b) => b.includes(`pkg=${PKG} `) && b.includes(` id=${id} `));
  return /icon=Icon\(typ=RESOURCE pkg=\S+ id=(0x[0-9a-f]+)/.exec(block ?? '')?.[1] ?? null;
}

/** Écran au premier plan (dumpsys activity activities), sous la forme paquet/activité. */
export function topActivity(dump) {
  const m = /(?:topResumedActivity=|ResumedActivity: )ActivityRecord\{\S+ u\d+ ([^\s}]+)/.exec(
    dump,
  );
  return m?.[1] ?? '';
}

/** Ce qu'un écran d'Android montre (uiautomator dump) : nom, repère, milieu, hauteur, et si cela se touche. */
export function screenItems(xml) {
  return [...xml.matchAll(/<node [^>]*>/g)].flatMap(([node]) => {
    const read = (field) => new RegExp(` ${field}="([^"]*)"`).exec(node)?.[1] ?? '';
    const name = read('text') || read('content-desc');
    const box = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(read('bounds'))?.slice(1).map(Number);
    if (!name || !box) return [];
    const [x, y, height] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, box[3] - box[1]];
    return [{ name, id: read('resource-id'), x, y, height, button: read('clickable') === 'true' }];
  });
}

/* ── Émulateur ──────────────────────────────────────────────────────────── */

function adb(...args) {
  const p = spawnSync('adb', args, { encoding: 'utf8', timeout: 300_000, maxBuffer: 1 << 28 });
  return `${p.stdout ?? ''}${p.stderr ?? ''}`.trim();
}
const sh = (command) => adb('shell', command);
/** Ce que montre l'écran du téléphone. */
function look() {
  sh('uiautomator dump /data/local/tmp/ecran.xml');
  return screenItems(sh('cat /data/local/tmp/ecran.xml'));
}
async function touchItem({ x, y }) {
  sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
  await pause(1500);
}
/**
 * « … ne répond pas » (Kinetic, barre du haut, lanceur) cache l'écran : « Attendre », comme le ferait
 * quelqu'un. Pour Kinetic, le journal dit à la fin si elle était vraiment bloquée (freezes).
 */
async function closeFrozen() {
  if (!sh('dumpsys window windows').includes('Application Not Responding: ')) return;
  const wait = look().find((e) => e.id === 'android:id/aerr_wait');
  if (wait) await touchItem(wait);
}
/** Écran du téléphone, joint au rapport. */
async function picture(name) {
  await closeFrozen();
  const p = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 });
  if (p.stdout?.length) writeFileSync(join(out, `${name}.png`), p.stdout);
}
const pid = () => sh(`pidof ${PKG}`).split(/\s+/)[0] ?? '';
const top = () => topActivity(sh('dumpsys activity activities'));

/** Page de l'app, vue par les outils de la WebView. */
class Page {
  #socket;
  #next = 0;
  #waiting = new Map();

  static async open() {
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    const target = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!target) throw new Error('aucune page dans la WebView');
    const page = new Page();
    page.#socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, ko) => {
      page.#socket.onopen = ok;
      page.#socket.onerror = () => ko(new Error('WebView injoignable'));
    });
    page.#socket.onmessage = ({ data }) => {
      const answer = JSON.parse(data);
      page.#waiting.get(answer.id)?.(answer);
    };
    page.#socket.onclose = () => {
      for (const done of page.#waiting.values())
        done({ error: { message: "l'app s'est arrêtée" } });
    };
    return page;
  }

  async run(expression, limit = 30_000) {
    const id = ++this.#next;
    const answer = await new Promise((done) => {
      this.#waiting.set(id, done);
      setTimeout(
        () => done({ error: { message: `pas de réponse en ${limit / 1000} s` } }),
        limit,
      ).unref();
      this.#socket.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
        }),
      );
    });
    this.#waiting.delete(id);
    const error = answer.error?.message ?? answer.result?.exceptionDetails?.exception?.description;
    if (error) throw new Error(error);
    return answer.result.result.value;
  }

  close() {
    this.#socket.close();
  }
}

let page;
let running;
let out;

/** Lien touché dans un message. */
const tap = (url) =>
  `-a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '${url}'`;

/**
 * Ce qu'Android ouvre quand cette adresse est touchée. Avec « DEFAULT », comme un vrai appui : sans
 * lui, Android 12 et suivants ne tiennent pas compte des accords et répondent « choisir une app ».
 */
const opener = (url) =>
  sh(`cmd package resolve-activity --brief -c android.intent.category.DEFAULT ${tap(url)}`)
    .split('\n')
    .at(-1)
    .trim();

/** Ouvre l'app (ou ce que dit `how`) et attend que le pont de Capacitor réponde. */
async function launch(how = `-n ${MAIN}`) {
  sh(`am start -W ${how}`);
  let last = '';
  for (let i = 0; i < 45; i++) {
    await pause(2000);
    const id = pid();
    if (!id) continue;
    adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${id}`);
    try {
      page = await Page.open();
      if (
        await page.run(
          "document.readyState === 'complete' && !!(window.Capacitor || {}).nativePromise",
        )
      )
        return (running = id);
      last = 'pont de Capacitor absent';
      page.close();
    } catch (err) {
      last = err.message;
    }
  }
  throw new Error(`l'app ne répond pas aux outils de la WebView (${last})`);
}

/** Appel au téléphone, en expression JavaScript : { ok } ou { refus }. */
const native = (plugin, method, options) =>
  `Capacitor.nativePromise(${[plugin, method, options].map((v) => JSON.stringify(v)).join(', ')})` +
  '.then((v) => ({ ok: v === undefined ? null : v }), (e) => ({ refus: String((e && e.message) || e) }))';

async function call(plugin, method, options = {}) {
  const answer = await page.run(native(plugin, method, options));
  if ('refus' in answer) throw new Error(`${plugin}.${method} refusé : ${answer.refus}`);
  return answer.ok ?? {};
}

/** Appel qui DOIT être refusé, avec ce message. */
async function refused(plugin, method, options, message) {
  const answer = await page.run(native(plugin, method, options));
  if (!message.test(answer.refus ?? ''))
    throw new Error(`${plugin}.${method} : refus attendu, reçu ${JSON.stringify(answer)}`);
}

/** Heure du téléphone : son horloge diffère un peu de celle de la machine qui le pilote. */
const phoneTime = () => page.run('Date.now()');

/** Laisse un autre écran s'afficher, puis touche RETOUR jusqu'à revenir à l'app. */
export async function closeScreen() {
  await pause(4000);
  const seen = top();
  for (let i = 0; i < 5 && top() !== MAIN; i++) {
    // Devant l'écran, « … ne répond pas » prend l'appui. « Attendre » ne l'écarte que 5 secondes.
    await closeFrozen();
    sh('input keyevent KEYCODE_BACK');
    await pause(1500);
  }
  if (top() !== MAIN) throw new Error(`écran resté ouvert : ${top()}`);
  return seen;
}

/** Appel qui ouvre un autre écran : renvoie cet écran et la réponse donnée au retour. */
async function screen(expression) {
  await page.run(`window.__essai = null; ${expression}.then((r) => { window.__essai = r; }); true`);
  const seen = await closeScreen();
  for (let i = 0; i < 20; i++) {
    const answer = await page.run('window.__essai');
    if (answer) return { seen, answer };
    await pause(500);
  }
  throw new Error(`aucune réponse après l'écran ${seen}`);
}

const expect = (ok, message) => {
  if (!ok) throw new Error(message);
};

/** Attend que l'expression donne quelque chose dans la page, malgré un rechargement. */
async function until(what, expression) {
  for (let i = 0; i < 40; i++) {
    const value = await page.run(expression).catch(() => null);
    if (value) return value;
    await pause(500);
  }
  const seen = await page.run("location.pathname + ' ' + document.body.innerText.slice(0, 200)");
  throw new Error(`${what} : rien en 20 s ; à l'écran : ${seen}`);
}

/** Touche le dernier bouton de ce nom, ou de ce texte visible : un autre libellé peut y être caché. */
const press = (name) =>
  until(
    `bouton « ${name} »`,
    `((b) => b && (b.click(), true))([...document.querySelectorAll('#app-outlet button')].filter((b) =>` +
      `[b.ariaLabel, b.textContent.trim(), b.innerText.trim()].includes(${JSON.stringify(name)})).at(-1))`,
  );

/**
 * Touche un élément d'un écran d'Android, s'il paraît dans les secondes qui suivent : le bouton
 * d'abord, un titre peut porter le même nom.
 */
async function touch(name, tries = 6) {
  let seen = [];
  for (let i = 0; i < tries; i++) {
    await closeFrozen();
    seen = look();
    const named = seen.filter((e) => name.test(e.name));
    const item = named.find((e) => e.button) ?? named[0];
    if (item) {
      await touchItem(item);
      return '';
    }
    await pause(1500);
  }
  return `${name} absent de l'écran : ${seen.map((e) => e.name).join(', ')}`.slice(0, 300);
}

/* ── Vérifications ──────────────────────────────────────────────────────── */

async function files() {
  const file = { path: 'essai/kinetic-essai.txt', directory: 'DATA' };
  const data = 'Séance : 72,5 kg';
  await call('Filesystem', 'writeFile', { ...file, data, encoding: 'utf8', recursive: true });
  const read = await call('Filesystem', 'readFile', { ...file, encoding: 'utf8' });
  expect(read.data === data, `relu : ${read.data}`);
  const { files: list } = await call('Filesystem', 'readdir', { path: 'essai', directory: 'DATA' });
  expect(
    list.some((f) => f.name === 'kinetic-essai.txt'),
    `liste : ${JSON.stringify(list)}`,
  );
  const { uri } = await call('Filesystem', 'getUri', file);
  expect(uri.startsWith('file://'), `adresse : ${uri}`);
  await call('Filesystem', 'deleteFile', file);
  await refused('Filesystem', 'readFile', file, /./);
}

async function reminders() {
  const id = 990001;
  const allowed = await call('LocalNotifications', 'requestPermissions');
  expect(allowed.display === 'granted', `autorisation : ${allowed.display}`);
  await call('LocalNotifications', 'checkPermissions');
  await call('LocalNotifications', 'schedule', {
    notifications: [
      {
        id,
        title: 'Ta routine du jour',
        body: 'Quelques minutes suffisent.',
        smallIcon: 'ic_stat_kinetic',
        iconColor: '#FF7A66',
        schedule: { at: new Date((await phoneTime()) + 5000).toISOString(), allowWhileIdle: true },
        extra: { route: '/vitalite' },
      },
    ],
  });
  let icon = null;
  for (let i = 0; i < 20 && !icon; i++) {
    await pause(2000);
    icon = notificationIcon(sh('dumpsys notification --noredact'), id);
  }
  expect(icon, "le rappel programmé 5 s plus tôt ne s'est pas affiché");
  // 0x7f… : ressource de l'app. Sinon Capacitor a pris l'icône « information » d'Android.
  expect(icon.startsWith('0x7f'), `icône du rappel introuvable dans l'app (${icon})`);
  await call('LocalNotifications', 'cancel', { notifications: [{ id }] });
  return `icône ${icon}`;
}

async function device() {
  await call('App', 'getLaunchUrl');
  await call('Haptics', 'impact', { style: 'LIGHT' });
  await call('Haptics', 'notification', { type: 'SUCCESS' });
  await call('StatusBar', 'setStyle', { style: 'DARK' });
  await call('StatusBar', 'setBackgroundColor', { color: '#0B0E1A' });
  await call('SplashScreen', 'hide');
}

/**
 * Widget posé sur l'écran d'accueil du téléphone, comme au doigt : texte normal, puis au plus grand.
 * Android ne dit pas si un texte y est coupé : à juger sur les deux captures.
 */
async function widget(api) {
  const date = await page.run(
    '((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, 0)}-${String(d.getDate()).padStart(2, 0)}`)(new Date())',
  );
  const snapshot = { streak: 12, lastActiveDate: date, done: 2, total: 5, date };
  await call('KineticWidget', 'update', snapshot);
  const { supported } = await call('KineticWidget', 'canPin');
  if (!supported) return 'épinglage non proposé par ce lanceur';
  await page.run(
    `window.__essai = null; ${native('KineticWidget', 'requestPin', {})}` +
      '.then((r) => { window.__essai = r; }); true',
  );
  await pause(4000);
  const seen = top();
  expect(seen !== MAIN, "la demande d'ajout du widget ne s'est pas affichée");
  await picture('widget-demande');
  const unread = look().find((e) => /^@\d+$/.test(e.name));
  expect(!unread, `aperçu du widget : « ${unread?.name} » au lieu d'un texte`);
  // La demande se referme quand l'accueil l'a prise : un toucher peut se perdre sur l'émulateur.
  for (let i = 0; i < 3 && top() === seen; i++) {
    const refusal = await touch(/^(add automatically|add to home screen)$/i);
    if (top() === seen) expect(!refusal, refusal);
  }
  expect(top() !== seen, "la demande d'ajout du widget est restée affichée");
  const answer = await page.run('window.__essai');
  expect(answer?.ok?.requested === true, `demande : ${JSON.stringify(answer)}`);

  sh('input keyevent KEYCODE_HOME');
  await pause(2500);
  /** Textes du widget à l'écran ; s'il n'est pas sur cette page de l'accueil, page suivante. */
  const texts = async () => {
    for (let i = 0; i < 3; i++) {
      const items = look();
      if (items.some((e) => e.name === 'jours de série')) return items;
      sh('input swipe 650 800 70 800 200');
      await pause(1500);
    }
    return [];
  };
  const normal = await texts();
  await picture('widget');
  if (!normal.length) {
    const posed = sh('dumpsys appwidget')
      .split('\n')
      .filter((l) => l.includes(PKG));
    console.log(`  widgets connus d'Android :\n${posed.slice(0, 12).join('\n')}`);
  }
  sh(`settings put system font_scale ${api < 34 ? 1.3 : 2}`); // le plus grand réglage proposé
  await pause(5000);
  // Redessiné à l'ouverture de l'app, comme chaque jour : Android ne le fait pas toujours de lui-même.
  sh(`am start -W -n ${MAIN}`);
  await pause(2000);
  await call('KineticWidget', 'update', snapshot);
  sh('input keyevent KEYCODE_HOME');
  await pause(2500);
  const large = await texts();
  await picture('widget-grand-texte');
  sh('settings put system font_scale 1.0');
  sh(`am start -W -n ${MAIN}`);
  await pause(2000);
  expect(top() === MAIN, `retour à l'app : ${top()}`);
  for (const items of [normal, large]) {
    const names = items.map((e) => e.name);
    for (const text of ['12', 'jours de série', 'Encore 3 tâches'])
      expect(names.includes(text), `widget sans « ${text} » : ${names.join(', ')}`.slice(0, 300));
    // La place de chacun : le chiffre de la série reste le plus gros, même au plus grand texte.
    const [streak, label] = ['12', 'jours de série'].map(
      (t) => items.find((e) => e.name === t).height,
    );
    expect(
      streak > label,
      `widget : ${streak} px pour « 12 », ${label} px pour « jours de série »`,
    );
  }
  return `posé sur l'accueil (${seen})`;
}

async function scanner(api) {
  const module = await page.run(
    native('BarcodeScanner', 'isGoogleBarcodeScannerModuleAvailable', {}),
  );
  const formats = ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E'];
  if (module.ok?.available) {
    const { seen, answer } = await screen(native('BarcodeScanner', 'scan', { formats }));
    expect(/cancel/i.test(answer.refus ?? ''), `scanner refermé : ${JSON.stringify(answer)}`);
    return `scanner ouvert (${seen})`;
  }
  // Émulateur sans le scanner Google : le refus prévu, et la demande d'installation part.
  await refused('BarcodeScanner', 'scan', { formats }, /module|API|service/i);
  const asked = await page.run(native('BarcodeScanner', 'installGoogleBarcodeScannerModule', {}));
  return `API ${api} : ${JSON.stringify(module)}, installation ${JSON.stringify(asked)}`;
}

async function health(api) {
  const state = await call('Health', 'isAvailable');
  const asked = { read: HEALTH_READ, write: ['weight', 'bodyFat'] };
  if (!state.available) {
    // Health Connect fait partie d'Android depuis la version 14 (API 34).
    expect(api < 34, `Health Connect absent d'Android ${api} : ${state.reason}`);
    await refused('Health', 'checkAuthorization', asked, /Health Connect/);
    return state.reason;
  }
  const { seen } = await screen(native('Health', 'requestAuthorization', asked));
  expect(seen !== MAIN, "la demande d'autorisation ne s'est pas affichée");
  for (const p of HEALTH_PERMISSIONS) sh(`pm grant ${PKG} android.permission.health.${p}`);
  const status = await call('Health', 'checkAuthorization', asked);
  expect(
    status.readDenied.length + status.writeDenied.length === 0,
    `autorisations : ${JSON.stringify(status)}`,
  );
  // Health Connect refuse une mesure dans le futur, ne serait-ce que d'un dixième de seconde.
  const now = new Date(await phoneTime());
  const endDate = now.toISOString();
  const startDate = new Date(now.getTime() - 86_400_000).toISOString();
  const weight = { dataType: 'weight', value: 72.5, unit: 'kilogram' };
  await call('Health', 'saveSample', { ...weight, startDate: endDate, endDate });
  const range = { startDate, endDate: new Date(now.getTime() + 60_000).toISOString() };
  const { samples } = await call('Health', 'readSamples', {
    dataType: 'weight',
    ...range,
    limit: 10,
  });
  expect(
    samples.some((s) => Math.abs(s.value - 72.5) < 0.01),
    `pesée relue : ${JSON.stringify(samples)}`,
  );
  const day = { dataType: 'steps', ...range, bucket: 'day', aggregation: 'sum' };
  await call('Health', 'queryAggregated', day);
  await call('Health', 'queryWorkouts', { ...range, limit: 5 });
  const settings = await screen(native('Health', 'openHealthConnectSettings', {}));
  expect('ok' in settings.answer, `réglages : ${JSON.stringify(settings.answer)}`);
  return `demande ${seen}, pesée écrite puis relue`;
}

async function share() {
  const { uri } = await call('Filesystem', 'writeFile', {
    path: 'kinetic-essai.csv',
    directory: 'CACHE',
    data: 'date;poids\n2026-12-01;72,5',
    encoding: 'utf8',
  });
  const options = { title: 'Kinetic', url: uri, dialogTitle: 'Exporter' };
  const { seen, answer } = await screen(native('Share', 'share', options));
  expect(seen !== MAIN, `feuille de partage absente : ${JSON.stringify(answer)}`);
  return seen;
}

/** Android 11 de l'émulateur : l'app n'y démarre pas, elle dit quoi mettre à jour (compat.js). */
const tooOld = async () =>
  (await page.run("typeof [].at === 'function'")) ? '' : 'WebView trop ancienne, non essayé';

/**
 * Taille du texte changée dans les réglages rapides d'Android, l'app ouverte : la page suit aussitôt,
 * sans être rechargée (une séance en cours s'y perdrait), puis revient à sa taille.
 */
async function textSize() {
  const skipped = await tooOld();
  if (skipped) return skipped;
  await page.run("window.__essai = 'même page'; true");
  const seen = [];
  try {
    for (const scale of [1.3, 2, 1]) {
      sh(`settings put system font_scale ${scale}`);
      await pause(2500);
      const { base, width } = await page.run(
        '({ base: parseFloat(getComputedStyle(document.documentElement).fontSize), width: innerWidth })',
      );
      // Un seizième de l'écran au plus (packages/core, text-size.domain.ts).
      const wanted = Math.min(16 * scale, Math.max(20, width / 16));
      expect(Math.abs(base - wanted) < 0.3, `×${scale} : base ${base} px, voulu ${wanted} px`);
      seen.push(`×${scale} : ${base} px`);
    }
  } finally {
    sh('settings put system font_scale 1.0');
  }
  expect((await page.run('window.__essai')) === 'même page', 'page rechargée');
  return seen.join(', ');
}

/** Feuille qui montre la séance ou le profil reçus. */
const SHEET = "document.querySelector('[data-received-share]')";

/** Lien d'un message : il ouvre l'app sur la séance. Ajoutée, puis renvoyée à quelqu'un d'autre. */
async function sharedSession() {
  const skipped = await tooOld();
  if (skipped) return skipped;
  sh(`am start -W ${tap(`${PKG}://open/seances?import=v2.Essai.bp.4.6.8.z`)}`);
  const text = await until('séance reçue', `${SHEET}?.innerText`);
  expect(/Séance reçue\s: 1\sexercice, 4\sséries/.test(text), `séance reçue : ${text}`);
  // Première ouverture : la séance attend que l'on soit entré dans l'app.
  await press('C’est noté');
  await press('Plus tard');
  await press('Ajouter à mes modèles');
  await until('modèle ajouté', `location.pathname === '/seances' && !${SHEET}`);
  await page.run(
    '((real) => { Capacitor.nativePromise = (...a) => { window.__envoi = a[2]; return real(...a); }; })' +
      '(Capacitor.nativePromise.bind(Capacitor))',
  );
  await press('Partager ce modèle');
  const seen = await closeScreen();
  const { url } = await page.run('window.__envoi ?? {}');
  expect(seen !== MAIN, `feuille de partage absente : ${url}`);
  // Chez l'autre, seule l'adresse du site ou de l'app s'ouvre ; « localhost », jamais.
  expect(
    url.startsWith(`${SITE}/partage#import=v2.`) || url.startsWith(`${PKG}://open/seances?import=`),
    url,
  );
  return url;
}

/**
 * Lien du site touché dans un message : l'app installée l'ouvre, à la place du navigateur. Android le
 * lui donne quand le site annonce sa signature (assetlinks.json) ; l'app d'essai en a une autre, l'accord
 * est donc donné à la main.
 */
async function siteLink(api) {
  const session = `${SITE}/partage#import=v2.Lien.bp.3.6.8.z`;
  const invitation = `${SITE}/amis?invite=ABCD2345`;
  const before = opener(session);
  expect(before !== MAIN, "lien donné à l'app sans l'accord du site");
  sh(api < 31 ? `pm set-app-link ${PKG} always` : `pm set-app-links --package ${PKG} 2 all`);
  for (const url of [session, invitation])
    expect(opener(url) === MAIN, `${url} ouvert par ${opener(url)}`);
  // Le reste du site reste au navigateur, retour de connexion compris.
  for (const path of ['/', '/seances', '/auth-callback?from=apk', '/partager'])
    expect(opener(SITE + path) !== MAIN, `${path} pris par l'app`);
  const skipped = await tooOld();
  if (skipped) return `avant l'accord : ${before} ; ${skipped}`;

  sh(`am force-stop ${PKG}`);
  await launch(tap(session));
  const text = await until('séance reçue, app fermée', `${SHEET}?.innerText`);
  expect(/Séance reçue\s: 1\sexercice, 3\sséries/.test(text), `séance reçue : ${text}`);
  // « Plus tard » ne valait que pour l'ouverture d'avant. Avec un profil, la suite des essais ouvre
  // l'app directement sur la page demandée ; la visite guidée laisse la séance devant.
  await press('C’est noté');
  await press('Créer mon profil');
  await until('séance reçue, profil créé', `location.pathname === '/' && !!${SHEET}`);
  await pause(6000); // le temps de l'image 3D, et que « Profil créé » s'efface
  await picture('lien-du-site');
  await press('Non merci');
  sh('input keyevent KEYCODE_HOME');
  await pause(1000);
  const profile = 'kp2.Paul.14.23.187.Squat.120.5.140.z';
  sh(`am start -W ${tap(`${SITE}/partage#profile=${profile}`)}`);
  const about = await until('profil reçu, app ouverte', `${SHEET}?.innerText`);
  expect(/Profil de Paul/.test(about), `profil reçu : ${about}`);
  expect(top() === MAIN, `à l'écran : ${top()}`);
  await press('Fermer');
  sh(`am start -W ${tap(invitation)}`);
  await until('page Amis', "location.pathname === '/amis'");
  return `avant l'accord : ${before}`;
}

/**
 * App arrêtée par le téléphone (mémoire), puis rouverte : Android lui redonne l'intention de son
 * premier lancement. Le lien déjà suivi ne doit pas l'être une deuxième fois (MainActivity).
 */
async function reopened() {
  const link = `${PKG}://open/minuteurs`;
  const given = async () => (await call('App', 'getLaunchUrl')).url;
  const stoppedByPhone = async () => {
    sh('input keyevent KEYCODE_HOME');
    for (let i = 0; i < 15 && pid(); i++) {
      await pause(2000);
      sh(`am kill ${PKG}`);
    }
    expect(!pid(), "l'app ne s'est pas arrêtée");
  };
  sh(`am force-stop ${PKG}`);
  await launch(tap(link));
  expect((await given()) === link, `lien du lancement : ${await given()}`);
  await stoppedByPhone();
  await launch(
    `-a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10200000 -n ${PKG}/.IconCorail`,
  );
  expect(!(await given()), `par l'icône, lien rejoué : ${await given()}`);
  // Un autre lien touché ensuite : lui seul, sans ramener le premier. Il est « du lancement » quand
  // Android a aussi oublié l'écran (app jugée bloquée : la 3D sans carte graphique, sur l'émulateur).
  await stoppedByPhone();
  await launch(tap(`${PKG}://open/outils`));
  expect((await given()) !== link, 'autre lien touché, premier rejoué');
  if (!(await tooOld())) await until('autre lien suivi', "location.pathname === '/outils'");
  // Comme un choix dans les applis récentes.
  sh(`am force-stop ${PKG}`);
  await launch(`-f 0x10100000 ${tap(link)}`);
  expect(!(await given()), `par les applis récentes, lien rejoué : ${await given()}`);
}

/**
 * « Coller un lien reçu », dans les modèles ouverts par la séance ajoutée. L'app attend la réponse du
 * presse-papiers avant de montrer quoi que ce soit : une vue web muette rendrait le bouton mort.
 */
async function pastedLink() {
  const skipped = await tooOld();
  if (skipped) return skipped;
  await press('Coller un lien reçu');
  const field = "document.querySelector('[data-paste-share] input')";
  await until('champ où coller', `!!${field}`);
  const message = `Regarde : ${SITE}/#import=v2.Colle.bp.5.5.8.z`;
  await page.run(
    `((f) => { f.value = ${JSON.stringify(message)}; f.dispatchEvent(new Event('input')); })(${field})`,
  );
  const text = await until(
    'séance collée',
    "document.querySelector('[data-received-share]')?.innerText",
  );
  expect(/Séance reçue\s: 1\sexercice, 5\sséries/.test(text), `séance collée : ${text}`);
  await press('Non merci');
}

/**
 * « Importer mon historique », sur Progression encore vide : l'export de Strong rangé dans les
 * téléchargements du téléphone, pris dans le sélecteur d'Android. Un type de fichier mal annoncé l'y
 * laisserait grisé.
 */
async function importedHistory() {
  const skipped = await tooOld();
  if (skipped) return skipped;
  const file = join(tmpdir(), 'strong.csv');
  writeFileSync(
    file,
    `Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,Workout Duration,RPE
"2026-11-02 18:30:00","Push","Bench Press (Barbell)",1,70,8,,,"","",1h,8
"2026-11-04 18:30:00","Pull","Bent Over Row (Barbell)",1,60,8,,,"","",1h,8`,
  );
  adb('push', file, '/sdcard/Download/strong.csv');
  // Un fichier posé par câble n'entre dans la liste du téléphone qu'une fois relu par lui.
  sh(
    'content call --uri content://media --method scan_file --arg /storage/emulated/0/Download/strong.csv',
  );
  const field = "document.querySelector('[name=importHistory]')";
  sh(`am start -W ${tap(`${PKG}://open/progression`)}`);
  await until('Progression encore vide', `!!${field}`);
  await pause(2500); // le temps de l'image 3D
  await picture('progression-vide');
  await page.run(`${field}.click()`);
  await pause(4000);
  const seen = top();
  expect(seen !== MAIN, "aucun sélecteur de fichier ne s'ouvre");
  await picture('choix-du-fichier');
  // Fichiers récents d'abord ; sinon le dossier des téléchargements, dans le menu.
  if (await touch(/^strong\.csv$/)) {
    await touch(/^Show roots$/);
    await touch(/^Downloads?$/);
    const missing = await touch(/^strong\.csv$/);
    expect(!missing, missing);
  }
  await until(
    'historique importé',
    `!${field} && /2\\sséances importées/.test(document.body.innerText)`,
  );
  await pause(2500);
  await picture('historique-importe');
  expect(top() === MAIN, `à l'écran : ${top()}`);
  return seen;
}

/**
 * App publiée, comme un testeur l'installe : Android lit la déclaration du site et lui donne les
 * liens. Un constat, pas un échec : cela dépend des services de Google dans l'émulateur et du réseau.
 */
async function published() {
  const version = (await fetch(`${PUBLISHED}/latest`)).url.split('/').at(-1);
  const name = `kinetic-${version}.apk`;
  const file = await fetch(`${PUBLISHED}/download/${version}/${name}`);
  if (!file.ok) return `${name} : réponse ${file.status}`;
  const apk = join(tmpdir(), name);
  writeFileSync(apk, Buffer.from(await file.arrayBuffer()));
  adb('uninstall', PKG);
  const installed = adb('install', apk);
  if (!/Success/.test(installed)) return `${name} : ${installed.slice(0, 200)}`;
  const link = `${SITE}/partage#import=v2.Lien.bp.3.6.8.z`;
  for (let i = 0; i < 30 && opener(link) !== MAIN; i++) await pause(3000);
  const state = sh(`pm get-app-links ${PKG}`).replace(/\s+/g, ' ').slice(0, 300);
  return `${name} : lien reçu ouvert par ${opener(link)} (${state})`;
}

async function browser() {
  const { seen, answer } = await screen(native('Browser', 'open', { url: SITE }));
  expect('ok' in answer && seen !== MAIN, `navigateur : ${seen} ${JSON.stringify(answer)}`);
  await call('Browser', 'close');
  return seen;
}

/** Photos de progression : les deux champs de la page Photos (galerie, puis appareil photo). */
async function photos() {
  const seen = [];
  for (const camera of [false, true]) {
    await page.run(`(() => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      ${camera ? "input.setAttribute('capture', 'environment');" : 'input.multiple = true;'}
      input.click();
    })()`);
    seen.push(await closeScreen());
    expect(seen.at(-1) !== MAIN, `${camera ? 'appareil photo' : 'galerie'} : rien ne s'ouvre`);
  }
  return seen.join(', ');
}

/** Appels web faits par le téléphone (produits scannés, Garmin). */
async function http() {
  const url = `${SITE}/manifest.json`;
  const answer = await page.run(native('CapacitorHttp', 'request', { url, method: 'GET' }));
  if ('refus' in answer) {
    // Émulateur sans réseau : pas un défaut de l'app.
    expect(/resolve host|connect|timeout|timed out/i.test(answer.refus), answer.refus);
    return `réseau indisponible : ${answer.refus}`;
  }
  expect(answer.ok.status === 200, `réponse ${answer.ok.status}`);
}

/** Icône choisie dans Profil > Apparence : l'entrée du lanceur change, puis revient. */
async function icon() {
  const launcher = () =>
    sh(
      `cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${PKG}`,
    )
      .split('\n')
      .at(-1);
  for (const [id, alias] of [
    ['nuit', 'IconNuit'],
    ['corail', 'IconCorail'],
  ]) {
    await call('KineticIcon', 'setIcon', { icon: id });
    const now = await call('KineticIcon', 'getIcon');
    expect(now.icon === id, `icône ${now.icon} au lieu de ${id}`);
    await pause(2000);
    expect(launcher() === `${PKG}/.${alias}`, `lanceur : ${launcher()} au lieu de ${alias}`);
  }
}

async function main(apk, folder) {
  out = folder;
  const problems = [];
  const api = Number(sh('getprop ro.build.version.sdk'));
  adb('uninstall', PKG);
  // Sans « -g » : Health Connect doit encore avoir une autorisation à demander.
  const installed = adb('install', apk);
  if (!/Success/.test(installed)) throw new Error(`installation : ${installed.slice(0, 200)}`);
  for (const p of ['POST_NOTIFICATIONS', 'CAMERA']) sh(`pm grant ${PKG} android.permission.${p}`);
  await launch();

  const checks = {
    fichiers: files,
    rappels: reminders,
    'vibrations, barre d’état, écran de lancement': device,
    widget: () => widget(api),
    'texte agrandi, app ouverte': textSize,
    'code-barres': () => scanner(api),
    'Health Connect': () => health(api),
    partage: share,
    'séance partagée': sharedSession,
    'lien collé': pastedLink,
    'lien du site': () => siteLink(api),
    'app rouverte': reopened,
    'historique importé': importedHistory,
    navigateur: browser,
    photos,
    'appels web du téléphone': http,
    'icône de l’app': icon,
  };
  for (const [name, check] of Object.entries(checks)) {
    try {
      await closeFrozen();
      const note = await check();
      console.log(`✓ ${name}${note ? ` (${note})` : ''}`);
      if (pid() !== running) throw new Error("l'app s'est arrêtée");
    } catch (err) {
      console.log(`✗ ${name} : ${err.message}`);
      problems.push(`fonction du téléphone « ${name} » : ${err.message.slice(0, 400)}`);
      sh(`am force-stop ${PKG}`);
      await launch();
    }
  }
  page.close();

  const journal = `${out}/logcat-complet.txt`;
  const log = existsSync(journal)
    ? readFileSync(journal, 'utf8')
    : adb('logcat', '-d', '-v', 'time');
  const missing = missingCode(log);
  for (const line of missing) problems.push(`code ou ressource absents de l'app : ${line}`);
  console.log(`journal relu : ${missing.length} trace(s) de code absent`);
  for (const { at, load, cause } of freezes(log)) {
    console.log(`« Kinetic ne répond pas » à ${at} : ${cause ?? "l'app elle-même"}`);
    if (!cause)
      problems.push(`application bloquée (ANR) à ${at}, charge ${load} : voir le journal`);
  }
  console.log(`app publiée : ${await published().catch((err) => err.message)}`);
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [apk, folder] = process.argv.slice(2);
  const problems = await main(apk, folder).catch((err) => [
    `fonctions du téléphone non vérifiées : ${String(err.message).slice(0, 300)}`,
  ]);
  const path = `${folder}/problems.json`;
  const known = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : ['problems.json absent après le parcours'];
  writeFileSync(path, JSON.stringify([...known, ...problems], null, 2));
  console.log('FONCTIONS DU TÉLÉPHONE:', JSON.stringify(problems));
  process.exit(problems.length ? 1 : 0);
}
