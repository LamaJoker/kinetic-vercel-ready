import { Capacitor } from '@capacitor/core';
import { STORAGE_KEYS } from '@kinetic/core';
import { finishCountUps } from './count-up';
import { unreadable } from './text-fit';

/**
 * Parcours automatique pour les tests dans le simulateur iPhone et l'émulateur Android.
 *
 * Le script de test (tests/ios/drive.py, tests/android/drive.py) dépose
 * `kinetic-autotest.json` dans le stockage privé de l'application (voir
 * `autotestDirectory`, inaccessible depuis l'extérieur sur un vrai téléphone).
 * Sans ce fichier, rien ne se passe. Avec lui :
 *   1. `demo: true` charge la démonstration (installation neuve uniquement,
 *      jamais par-dessus un profil existant), puis recharge l'application ;
 *   2. chaque route est affichée tour à tour ; `kinetic-autotest-step.json`
 *      indique l'étape en cours, et l'app attend `kinetic-autotest-ack.json`
 *      (capture prise) avant de passer à la suivante ;
 *   3. le plan est réécrit avant chaque étape (`next` : étape à refaire) : un
 *      rechargement de la page (stockage bloqué, sync.md § 4.11) reprend le parcours à
 *      cette étape et le compte (`reloads`) ; le plan n'est supprimé qu'à la fin ;
 *   4. étape « photo » : une photo de profil choisie et cadrée, puis gardée, revue et retirée
 *      (`photo` : gardée, ou ce qui a manqué) : c'est la vue web du téléphone qui la prépare ;
 *   5. dernière étape, « fiche » : un exercice ouvert depuis la recherche. Son mannequin 3D
 *      dépend de la vue web du téléphone (`mannequin` : dessiné, ou ce qui a manqué).
 * À chaque étape, `base` (taille du texte courant, en px : suit-elle le téléphone ?) et
 * `illisible` (textes coupés, cachés ou collés : lib/text-fit.ts).
 */
export interface AutotestPlan {
  demo?: boolean;
  routes?: string[];
  stepMs?: number;
  /** Parcours en cours : index de l'étape à (re)faire après un rechargement. */
  next?: number;
  /** Rechargements de la page subis pendant le parcours. */
  reloads?: number;
  /**
   * Chargement de la démo commencé mais pas terminé : l'app a été tuée en cours
   * (ANR de l'émulateur au démarrage à froid). Le profil vu au relancement vient alors
   * de ce chargement interrompu : on recharge la démo au lieu de la sauter.
   */
  demoStarted?: boolean;
}

/**
 * Que faire de `demo: true` : charger la démo (installation neuve, ou chargement
 * précédent interrompu), ou la sauter (vrai profil existant : jamais écrasé).
 */
export function demoAction(plan: AutotestPlan, hasProfile: boolean): 'load' | 'skip' | 'none' {
  if (!plan.demo) return 'none';
  return !hasProfile || plan.demoStarted === true ? 'load' : 'skip';
}

/** Au-delà, le parcours est abandonné (aucune boucle de rechargements). */
export const MAX_AUTOTEST_RELOADS = 3;

const PLAN_FILE = 'kinetic-autotest.json';
const STEP_FILE = 'kinetic-autotest-step.json';
const ACK_FILE = 'kinetic-autotest-ack.json';
const ACK_TIMEOUT_MS = 30000;

/**
 * Dossier des fichiers du parcours. iOS : Documents, privé à l'app. Android : Documents
 * y est le dossier PUBLIC du téléphone (permissions, stockage restreint d'Android 10+) ;
 * on prend donc Data (`context.getFilesDir()`), interne à l'app, que le script de test
 * lit et écrit par `adb shell run-as` sur l'APK d'essai.
 */
export function autotestDirectory<D>(platform: string, directories: { Data: D; Documents: D }): D {
  return platform === 'android' ? directories.Data : directories.Documents;
}

export function parsePlan(raw: string): AutotestPlan | null {
  try {
    const plan = JSON.parse(raw) as unknown;
    if (!plan || typeof plan !== 'object') return null;
    const { demo, routes, stepMs, next, reloads, demoStarted } = plan as Record<string, unknown>;
    const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
    return {
      demo: demo === true,
      // Une page de l'app, ou la fiche d'un mouvement de mobilité (?exo=…).
      routes: Array.isArray(routes)
        ? routes.filter(
            (r): r is string => typeof r === 'string' && /^\/[a-z-]*(\?exo=[a-z0-9-]+)?$/.test(r),
          )
        : [],
      stepMs: typeof stepMs === 'number' && stepMs >= 500 && stepMs <= 30000 ? stepMs : 3500,
      ...(count(next) ? { next } : {}),
      ...(count(reloads) ? { reloads } : {}),
      ...(demoStarted === true ? { demoStarted: true } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Attribut posé sur <html> pendant un parcours automatique : styles.css y coupe
 * animations et transitions, `prefersReducedMotion()` (nav-motion.ts) répond oui, donc
 * pas de View Transition. Le rendu logiciel de l'émulateur Android de GitHub ne tenait
 * pas les dizaines d'animations simultanées de /achievements.
 */
export const AUTOTEST_ATTR = 'data-autotest';

export function markAutotest(root: Pick<Element, 'setAttribute'>): void {
  root.setAttribute(AUTOTEST_ATTR, '');
}

/** Résultat d'une promesse, ou `label` après `ms` millisecondes. */
function within<T>(p: Promise<T>, ms: number, label: string): Promise<T | string> {
  return Promise.race([p, new Promise<string>((r) => setTimeout(() => r(label), ms))]);
}

/**
 * Réponse d'une lecture du stockage. Au bout de 3 s, `diagnose` regarde ce qui la retarde et on
 * l'attend encore : sur une machine de test chargée, une écriture peut tenir le stockage 5 s sans
 * que l'app s'arrête. Abandon à 9 s, avant que l'app ne recharge la page (sync.md § 4.11).
 */
export async function patientRead(
  read: Promise<string>,
  diagnose: () => Promise<string>,
): Promise<string> {
  const quick = await within(read, 3000, '');
  if (quick) return quick;
  const [late, why] = await Promise.all([within(read, 6000, 'délai dépassé (9 s)'), diagnose()]);
  return `${late} | lente : ${why}`;
}

/**
 * Diagnostic quand la lecture du stockage ne répond pas : type de stockage, bases
 * présentes, ouverture et lecture DIRECTES d'IndexedDB (hors code de l'app) — pour
 * distinguer un blocage d'IndexedDB d'une attente interne.
 */
async function rawIdbProbe(storage: unknown): Promise<string> {
  const parts: string[] = [];
  const s = storage as { constructor?: { name?: string }; owner?: unknown; target?: unknown };
  parts.push(
    `type=${s.constructor?.name ?? '?'} owner=${String(s.owner)} target=${String(s.target)}`,
  );
  try {
    const list = await within(
      typeof indexedDB.databases === 'function' ? indexedDB.databases() : Promise.resolve([]),
      2000,
      'databases() bloqué',
    );
    parts.push(
      typeof list === 'string'
        ? list
        : `bases=${list.map((d) => `${d.name}@${d.version}`).join(',')}`,
    );
  } catch (err) {
    parts.push(`databases() échec ${String(err).slice(0, 80)}`);
  }
  const name =
    typeof s.owner === 'string'
      ? `kinetic-${s.owner === 'guest' ? 'guest' : `u-${s.owner}`}`
      : null;
  if (!name) return parts.join(' | ');
  const started = Date.now();
  const opened = await within(
    new Promise<string>((resolve) => {
      const req = indexedDB.open(name);
      req.onblocked = () => parts.push('open: blocked');
      req.onerror = () => resolve(`open erreur ${String(req.error)}`);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction(['kv'], 'readonly');
          const c = tx.objectStore('kv').count();
          c.onsuccess = () => {
            resolve(`open+count ok ${String(c.result)} clés en ${Date.now() - started} ms`);
            db.close();
          };
          c.onerror = () => resolve(`count erreur ${String(c.error)}`);
        } catch (err) {
          resolve(`tx erreur ${String(err).slice(0, 80)}`);
          db.close();
        }
      };
    }),
    2500,
    'open direct bloqué (2,5 s)',
  );
  parts.push(String(opened));
  return parts.join(' | ');
}

/**
 * Ce que montre la reprise du stockage bloqué : message de secours affiché (hors de
 * `#app-outlet`) et rechargement automatique fait (marqueur en sessionStorage, âge en ms).
 */
export function recoveryState(
  doc: Pick<Document, 'getElementById'>,
  session: Pick<Storage, 'getItem'> | null,
  now: number,
): { secours: boolean; rechargementAuto: number | null } {
  let at = NaN;
  try {
    at = Number(session?.getItem(STORAGE_KEYS.STORAGE_UNRESPONSIVE_RELOAD_AT) ?? NaN);
  } catch {
    /* sessionStorage indisponible */
  }
  return {
    secours: doc.getElementById('k-storage-stuck') !== null,
    rechargementAuto: Number.isFinite(at) ? now - at : null,
  };
}

/** Étape de départ : 0, ou celle à refaire après un rechargement ; `null` = abandon. */
export function resumeStep(plan: AutotestPlan): { start: number; reloads: number } | null {
  if (plan.next === undefined) return { start: 0, reloads: plan.reloads ?? 0 };
  const reloads = (plan.reloads ?? 0) + 1;
  if (reloads > MAX_AUTOTEST_RELOADS) return null;
  return { start: Math.min(plan.next, plan.routes?.length ?? 0), reloads };
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Page complète : données lues, puis plus rien qui change pendant une demi-seconde (10 s au plus). */
export async function pageSettled(): Promise<void> {
  let last = '';
  for (let i = 0; i < 20; i++) {
    await pause(500);
    const outlet = document.getElementById('app-outlet');
    const waiting = [...(outlet?.querySelectorAll('.k-wait, .k-skeleton') ?? [])];
    const ready =
      outlet?.getAttribute('aria-busy') === 'false' &&
      !waiting.some((el) => el.getClientRects().length > 0);
    const now = ready ? `${outlet.innerText} ${document.documentElement.scrollHeight}` : '';
    if (now && now === last) return;
    last = now;
  }
}

/** Taille du texte courant, et textes qu'on ne lit pas en entier (dans la page, ou une feuille). */
function readability(scope?: string): { base: number; illisible: string[] } {
  const base = parseFloat(getComputedStyle(document.documentElement).fontSize);
  try {
    return { base, illisible: unreadable(scope) };
  } catch (err) {
    return { base, illisible: [`mesure impossible : ${String(err).slice(0, 160)}`] };
  }
}

/** Attend (10 s) un élément affiché, qui contient `text`. */
async function shown<T extends HTMLElement>(selector: string, text = ''): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const found = [...document.querySelectorAll<T>(selector)].find(
      (el) => el.offsetParent && el.textContent!.includes(text),
    );
    if (found) return found;
    await pause(100);
  }
  throw new Error(`absent de l'écran : ${selector} ${text}`);
}

/** Ouvre la fiche du squat depuis la recherche, comme au doigt, et regarde le mannequin. */
export async function openGuide(openRoute: (route: string) => void): Promise<string> {
  openRoute('/seances');
  (await shown('button', 'Séance libre')).click();
  const search = await shown<HTMLInputElement>('[name=exerciseQuery]');
  search.value = 'squat barre';
  search.dispatchEvent(new Event('input'));
  (await shown('[aria-label="Voir le geste : Squat barre"]')).click();
  const canvas = await shown<HTMLCanvasElement>('.k-ill canvas');
  canvas.scrollIntoView({ block: 'center' });
  for (let i = 0; i < 50 && canvas.offsetParent; i++) {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, width || 1, height || 1);
    const painted = data.filter((v, k) => k % 4 === 3 && v > 200).length / (width * height);
    if (painted > 0.03) return `dessiné, ${Math.round(painted * 100)} % du cadre`;
    await pause(200);
  }
  return canvas.offsetParent ? 'cadre vide' : 'schéma à la place (3D refusée)';
}

const PHOTO_SHEET = '[data-avatar-sheet] .k-sheet';
const AVATAR = '#app-outlet button[aria-label="Photo de profil"]';

/** Choisit pour photo de profil une image dessinée ici, comme une photo de la galerie : elle se cadre. */
export async function choosePhoto(openRoute: (route: string) => void): Promise<void> {
  openRoute('/profile');
  (await shown(AVATAR)).click();
  await shown(`${PHOTO_SHEET} h3`);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1600, 1200];
  const ctx = canvas.getContext('2d')!;
  for (const [color, radius] of [
    ['#5b6ee1', 1000],
    ['#ffd9a0', 420],
    ['#ff6f61', 200],
  ] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(800, 600, radius, 0, 2 * Math.PI);
    ctx.fill();
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg'));
  const chosen = new DataTransfer();
  chosen.items.add(new File([blob!], 'essai.jpg', { type: 'image/jpeg' }));
  const input = document.querySelector<HTMLInputElement>('[name=avatarFile]')!;
  input.files = chosen.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await shown('[data-testid=avatar-frame] img');
}

/** Garde la photo cadrée, la relit dans l'avatar, puis la retire. */
export async function keepPhoto(): Promise<string> {
  (await shown(`${PHOTO_SHEET} button`, 'Enregistrer')).click();
  const image = await shown<HTMLImageElement>(`${AVATAR} img`);
  await image.decode();
  const { naturalWidth, src } = image;
  (await shown(AVATAR)).click();
  (await shown(`${PHOTO_SHEET} button`, 'Retirer la photo')).click();
  for (let i = 0; i < 50 && document.querySelector(`${AVATAR} img`); i++) await pause(100);
  if (document.querySelector(`${AVATAR} img`)) return 'toujours là une fois retirée';
  const kept = naturalWidth === 256 && src.startsWith('data:image/jpeg');
  return `${kept ? 'gardée' : 'inattendue'} : ${naturalWidth} points, ${src.slice(5, 15)}, ${src.length} caractères`;
}

export async function runAutotest(openRoute: (route: string) => void): Promise<void> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const directory = autotestDirectory(Capacitor.getPlatform(), Directory);
  const where = { directory, encoding: Encoding.UTF8 } as const;
  let raw: string;
  try {
    raw = String((await Filesystem.readFile({ path: PLAN_FILE, ...where })).data);
  } catch {
    return; // pas de plan : utilisation normale
  }
  const plan = parsePlan(raw);
  if (!plan) {
    await Filesystem.deleteFile({ path: PLAN_FILE, directory });
    return;
  }
  markAutotest(document.documentElement);
  // Diagnostic joint à chaque étape : ce que l'écran affiche vraiment et les erreurs JS,
  // invisibles sinon dans les journaux du simulateur.
  const errors: string[] = [];
  const t0 = Date.now();
  let reloads = plan.reloads ?? 0;
  window.addEventListener('error', (e) => errors.push(`error: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) =>
    errors.push(`rejection: ${describe((e as PromiseRejectionEvent).reason).slice(0, 200)}`),
  );
  /** Texte lisible pour une erreur ou un objet (sinon « [object Object] »). */
  const describe = (value: unknown): string => {
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (value && typeof value === 'object') {
      try {
        return JSON.stringify(value);
      } catch {
        return Object.prototype.toString.call(value);
      }
    }
    return String(value);
  };
  // Erreurs et avertissements écrits par l'app elle-même (stockage, stores…).
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      if (errors.length < 12) {
        errors.push(`${level}: ${args.map(describe).join(' ').slice(0, 220)}`);
      }
      original(...args);
    };
  }
  /** Nombre de clés stockées et séances, ou la raison de l'échec (stockage bloqué ?). */
  const storageProbe = async (): Promise<string> => {
    try {
      const { getDeps } = await import('../deps');
      const deps = await getDeps();
      const started = Date.now();
      const read = deps.storage.keys().then((keys) => {
        const sessions = keys.filter((k) => k.includes('training:session')).length;
        return `${keys.length} clés, ${sessions} séances, ${Date.now() - started} ms`;
      });
      return await patientRead(read, () => rawIdbProbe(deps.storage));
    } catch (err) {
      return `échec : ${String(err).slice(0, 160)}`;
    }
  };
  const snapshot = () => {
    // Chiffres animés (x-count) posés à leur valeur finale : sinon le relevé peut tomber
    // sur une image de l'animation (« Poids actuel 63,2 kg » en route vers 77,6).
    finishCountUps();
    const outlet = document.getElementById('app-outlet');
    return {
      ms: Date.now() - t0,
      path: window.location.pathname,
      busy: outlet?.getAttribute('aria-busy') ?? null,
      nav: document.documentElement.dataset.kNav ?? null,
      text: (outlet?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 160),
      ...recoveryState(
        document,
        typeof sessionStorage === 'undefined' ? null : sessionStorage,
        Date.now(),
      ),
      reloads,
      errors: errors.splice(0),
    };
  };
  // iPhone : le plugin natif du scanner de codes-barres (KineticBarcodePlugin.swift) est-il
  // enregistré ? Dans le simulateur (sans caméra) : « enregistré (caméra absente) ».
  let scanner: string | null = null;
  let photo: string | undefined;
  let mannequin: string | undefined;
  const writeStep = async (step: number, route: string) => {
    const diag = {
      ...snapshot(),
      ...readability(route === 'photo' ? PHOTO_SHEET : undefined),
      storage: await storageProbe(),
      ...(scanner === null ? {} : { scanner }),
      photo,
      mannequin,
    };
    await Filesystem.writeFile({
      path: STEP_FILE,
      data: JSON.stringify({ step, route, diag }),
      ...where,
    });
  };

  if (plan.demo) {
    const { getDeps } = await import('../deps');
    const deps = await getDeps();
    const hasProfile = Boolean(await deps.storage.get(STORAGE_KEYS.USER_PROFILE));
    const rest: AutotestPlan = { ...plan };
    delete rest.demoStarted;
    if (demoAction(plan, hasProfile) === 'load') {
      // Noté AVANT d'écrire : si l'app est tuée pendant le chargement, le relancement
      // recommence au lieu de prendre le profil à moitié écrit pour un vrai profil.
      await Filesystem.writeFile({
        path: PLAN_FILE,
        data: JSON.stringify({ ...plan, demoStarted: true }),
        ...where,
      });
      const { loadDemoData } = await import('./demo');
      const started = Date.now();
      let outcome: string;
      try {
        outcome = `${await loadDemoData(deps.storage)} séances écrites`;
      } catch (err) {
        outcome = `échec : ${String(err).slice(0, 200)}`;
      }
      await Filesystem.writeFile({
        path: PLAN_FILE,
        data: JSON.stringify({ ...rest, demo: false }),
        ...where,
      });
      await Filesystem.writeFile({
        path: 'kinetic-autotest-demo.json',
        data: JSON.stringify({ outcome, ms: Date.now() - started, storage: await storageProbe() }),
        ...where,
      });
      window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_ONBOARDING_COMPLETE));
      // Comme « Voir la démo » : écritures terminées, bases fermées, `location.replace`.
      const { fullReload } = await import('./full-reload');
      await fullReload('/');
      return;
    }
    await Filesystem.writeFile({
      path: PLAN_FILE,
      data: JSON.stringify({ ...rest, demo: false }),
      ...where,
    });
  }

  /** Attend que le script ait pris la capture de l'étape (fichier d'accusé), au plus 30 s. */
  const waitForAck = async (step: number, minMs: number): Promise<void> => {
    const start = Date.now();
    await new Promise((resolve) => setTimeout(resolve, minMs));
    while (Date.now() - start < ACK_TIMEOUT_MS) {
      try {
        const ack = JSON.parse(
          String((await Filesystem.readFile({ path: ACK_FILE, ...where })).data),
        ) as { step?: number };
        if ((ack.step ?? 0) >= step) return;
      } catch {
        /* pas encore d'accusé */
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  };

  try {
    const { iosScannerDiagnostic } = await import('./barcode-camera');
    const probe = await within(
      iosScannerDiagnostic(),
      3000,
      'non enregistré : délai dépassé (3 s)',
    );
    scanner = probe;
  } catch (err) {
    scanner = `non enregistré : ${String(err).slice(0, 160)}`;
  }

  const resume = resumeStep(plan);
  const routes = plan.routes ?? [];
  const steps = [...routes, 'photo', 'fiche'];
  if (!resume) {
    // Rechargements répétés : parcours abandonné (plan supprimé), dernier état noté.
    await Filesystem.deleteFile({ path: PLAN_FILE, directory });
    await writeStep(steps.length + 1, 'abandon (rechargements répétés)');
    return;
  }
  reloads = resume.reloads;
  const failed = (err: unknown) => `échec : ${describe(err)}`;
  for (let i = resume.start; i < steps.length; i++) {
    const route = steps[i]!;
    // État réécrit AVANT l'étape : un rechargement pendant celle-ci la refait.
    await Filesystem.writeFile({
      path: PLAN_FILE,
      data: JSON.stringify({ ...plan, demo: false, next: i, reloads }),
      ...where,
    });
    if (routes[i]) openRoute(route);
    else if (route === 'fiche') mannequin = await openGuide(openRoute).catch(failed);
    else photo = (await choosePhoto(openRoute).catch(failed)) ?? undefined;
    await pageSettled();
    await writeStep(i + 1, route);
    await waitForAck(i + 1, plan.stepMs ?? 3500);
    if (route === 'photo') photo ??= await keepPhoto().catch(failed);
  }
  await Filesystem.deleteFile({ path: PLAN_FILE, directory });
  await writeStep(steps.length + 1, 'fin');
}
