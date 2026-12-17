/**
 * Apple Santé via Raccourcis, côté app (lib/health-shortcut.ts) : plateforme, lancement du
 * raccourci, import du lien de retour (écritures groupées, événement), import automatique
 * (une fois par jour, anti-boucle de 6 h, jamais pendant une séance), journal de debug masqué.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { StorageWrite } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs';

const platform = { native: false, name: 'web', plugin: false };
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => platform.native,
    getPlatform: () => platform.name,
    isPluginAvailable: () => platform.plugin,
  },
  registerPlugin: () => ({}),
}));

class Storage extends InMemoryStorage {
  batches: StorageWrite[][] = [];
  override async setMany(writes: readonly StorageWrite[]): Promise<void> {
    this.batches.push([...writes]);
    for (const w of writes) {
      if (w.remove) await this.remove(w.key);
      else await this.set(w.key, w.value);
    }
  }
}
let storage = new Storage();
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));

import {
  HEALTH_CANCEL_PREFIX,
  HEALTH_ERROR_PREFIX,
  HEALTH_LINK_PREFIX,
  HEALTH_NO_DATA_MESSAGE,
  HEALTH_WEIGHT_OK_PREFIX,
  STORAGE_KEYS,
  localIsoDay as localIsoDayOf,
} from '@kinetic/core';
import {
  AUTO_IMPORT_MIN_GAP_MS,
  WEIGHT_SEND_QUIET_MS,
  autoImportDue,
  autoImportIfDue,
  HEALTH_ATTEMPT_EVENT,
  HEALTH_EXPIRED_MESSAGE,
  HEALTH_NO_CODE_MESSAGE,
  HEALTH_WEIGHT_FAILED,
  healthReturn,
  healthShortcutsAvailable,
  importHealthLink,
  importLaunchState,
  importMessage,
  launchHealthImport,
  readShortcutPrefs,
  sendWeightToHealth,
  shortcutHealthToday,
  startHealthLaunch,
  writeShortcutPrefs,
} from '../../apps/web/src/lib/health-shortcut.js';
import { todayFromHealthDays } from '../../apps/web/src/lib/health-store.js';
import { debugUrl } from '../../apps/web/src/lib/mobile.js';

const NOW = new Date(2026, 11, 7, 20, 0);
const local = new Map<string, string>();
const events: Array<{ type: string; detail?: unknown }> = [];
const win = {
  location: { href: 'capacitor://localhost/', pathname: '/' },
  dispatchEvent: (e: { type: string; detail?: unknown }) => void events.push(e),
  open: vi.fn(),
};

const testWin = win as typeof win & { __kineticTestIosShortcuts?: boolean };

beforeEach(() => {
  delete testWin.__kineticTestIosShortcuts;
  storage = new Storage();
  local.clear();
  events.length = 0;
  platform.native = true;
  platform.name = 'ios';
  platform.plugin = false;
  win.location.href = 'capacitor://localhost/';
  win.location.pathname = '/';
  vi.stubGlobal('window', win);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, String(v)),
    removeItem: (k: string) => void local.delete(k),
  });
  vi.stubGlobal(
    'CustomEvent',
    class {
      constructor(
        public type: string,
        init?: { detail?: unknown },
      ) {
        this.detail = init?.detail;
      }
      detail: unknown;
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Lien de retour sans jeton (forme seulement). */
const link = (lines: string[]) =>
  `${HEALTH_LINK_PREFIX}d=${encodeURIComponent(['v=1', ...lines].join('\n'))}`;
/** Lien de retour d'un lancement fait par Kinetic (jeton en attente), comme x-success. */
const launched = (lines: string[], now = NOW) =>
  `${HEALTH_LINK_PREFIX}n=${startHealthLaunch('import', now)}&result=${encodeURIComponent(['v=1', ...lines].join('\n'))}`;
const toasts = () =>
  events
    .filter((e) => e.type === STORAGE_KEYS.EVENT_NOTIFY)
    .map((e) => e.detail as { kind: string; message: string });

describe('plateforme', () => {
  it('iPhone natif seulement : ni le web, ni Android', () => {
    expect(healthShortcutsAvailable()).toBe(true);
    platform.name = 'android';
    expect(healthShortcutsAvailable()).toBe(false);
    platform.native = false;
    platform.name = 'web';
    expect(healthShortcutsAvailable()).toBe(false);
  });

  it('mode test : seulement dans le build E2E, avec le drapeau', () => {
    platform.native = false;
    platform.name = 'web';
    testWin.__kineticTestIosShortcuts = true;
    expect(healthShortcutsAvailable()).toBe(false); // build normal : drapeau ignoré
    vi.stubEnv('VITE_E2E', 'true');
    expect(healthShortcutsAvailable()).toBe(true);
    delete testWin.__kineticTestIosShortcuts;
    expect(healthShortcutsAvailable()).toBe(false);
  });
});

describe('réglages de l’iPhone', () => {
  it('désactivés par défaut ; lecture tolérante', () => {
    expect(readShortcutPrefs()).toEqual({ auto: false, sendWeights: false });
    writeShortcutPrefs({ auto: true, sendWeights: false });
    expect(readShortcutPrefs()).toEqual({ auto: true, sendWeights: false });
    local.set(STORAGE_KEYS.HEALTH_SHORTCUT_PREFS, '{pas du json');
    expect(readShortcutPrefs()).toEqual({ auto: false, sendWeights: false });
    local.set(STORAGE_KEYS.HEALTH_SHORTCUT_PREFS, '{"auto":"yes"}');
    expect(readShortcutPrefs().auto).toBe(false);
  });
});

describe('launchHealthImport', () => {
  it('ouvre Raccourcis avec les séances récentes en entrée et note le lancement', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_SESSION('s1'), {
      id: 's1',
      name: 'Push',
      startedAt: new Date(2026, 11, 7, 18, 30).toISOString(),
      endedAt: new Date(2026, 11, 7, 19, 42).toISOString(),
      entries: [],
    });
    const url = await launchHealthImport(NOW);
    expect(url).toMatch(
      /^shortcuts:\/\/x-callback-url\/run-shortcut\?name=Kinetic%20Sant%C3%A9&input=text&text=/,
    );
    const params = new URLSearchParams(url!.split('?')[1]);
    const pending = JSON.parse(local.get(STORAGE_KEYS.HEALTH_PENDING)!) as {
      import: { n: string; at: string };
    };
    expect(pending.import).toEqual({
      n: expect.stringMatching(/^[0-9a-f]{32}$/),
      at: NOW.toISOString(),
    });
    const n = pending.import.n;
    expect(JSON.parse(params.get('text')!)).toEqual({
      v: 1,
      jours: 14,
      seances: [{ debut: '2026-12-07 18:30', fin: '2026-12-07 19:42' }],
      n,
    });
    expect(params.get('x-success')).toBe(`${HEALTH_LINK_PREFIX}n=${n}`);
    expect(params.get('x-error')).toBe(`${HEALTH_ERROR_PREFIX}n=${n}`);
    expect(params.get('x-cancel')).toBe(`${HEALTH_CANCEL_PREFIX}n=${n}`);
    expect(win.location.href).toBe(url);
    // Un nouveau lancement tire un nouveau jeton.
    await launchHealthImport(NOW);
    expect(JSON.parse(local.get(STORAGE_KEYS.HEALTH_PENDING)!).import.n).not.toBe(n);
  });

  it('mode test E2E : URL gardée, Raccourcis non ouvert', async () => {
    vi.stubEnv('VITE_E2E', 'true');
    platform.native = false;
    testWin.__kineticTestIosShortcuts = true;
    const url = await launchHealthImport(NOW);
    expect((win as { __kineticLastShortcutUrl?: string }).__kineticLastShortcutUrl).toBe(url);
    expect(win.location.href).toBe('capacitor://localhost/');
  });

  it('hors iPhone : rien', async () => {
    platform.name = 'android';
    expect(await launchHealthImport(NOW)).toBeNull();
    expect(local.has(STORAGE_KEYS.HEALTH_PENDING)).toBe(false);
  });
});

describe('importHealthLink', () => {
  const lines = [
    'pas=2026-12-06_6 240;2026-12-07_9 100',
    'som=2026-12-06T23:00_2026-12-07T06:40_Sommeil essentiel',
    'fcr=2026-12-07T07:00_58',
    'poids=2026-12-07T07:30_80,2',
  ];
  const payload = link(lines);

  it('écrit tout en un seul lot, prévient la routine, puis « Rien de nouveau »', async () => {
    const r = await importHealthLink(launched(lines), NOW);
    expect(r).toEqual({ ok: true, changes: 3 });
    expect(storage.batches).toHaveLength(1);
    expect(storage.batches[0]!.map((w) => w.key).sort()).toEqual(
      [STORAGE_KEYS.BODYWEIGHT_ENTRIES, STORAGE_KEYS.HEALTH_DAYS].sort(),
    );
    expect(await storage.get(STORAGE_KEYS.HEALTH_DAYS)).toMatchObject({
      '2026-12-07': { steps: 9100, sleepMin: 460, rhr: 58 },
    });
    expect(events.some((e) => e.type === STORAGE_KEYS.EVENT_HEALTH_IMPORTED)).toBe(true);
    expect(toasts().at(-1)).toEqual({
      kind: 'success',
      message: 'Santé importée : 2 jours, 1 pesée',
    });
    expect(local.get(STORAGE_KEYS.HEALTH_LAST_IMPORT)).toBe(NOW.toISOString());

    const again = await importHealthLink(launched(lines), new Date(NOW.getTime() + 60_000));
    expect(again).toEqual({ ok: true, changes: 0 });
    expect(storage.batches).toHaveLength(1); // aucune écriture
    expect(toasts().at(-1)).toEqual({ kind: 'info', message: 'Rien de nouveau dans Santé' });
  });

  it('pesée manuelle du même jour intacte ; jour écarté ignoré', async () => {
    const manual = { date: '2026-12-07', weight: 81, bodyFatPct: null, note: 'x', updatedAt: 'u' };
    await storage.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [manual]);
    await storage.set(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS, ['2026-12-06']);
    await importHealthLink(launched(['poids=2026-12-07T07:30_80;2026-12-06T07:30_79']), NOW);
    expect(await storage.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual([manual]);
  });

  it('lien sans le jeton du lancement (autre app, page web) : refusé, rien d’écrit', async () => {
    for (const url of [
      payload, // aucun jeton
      `${HEALTH_LINK_PREFIX}n=${'f'.repeat(32)}&d=${encodeURIComponent('v=1\npas=2026-12-07_9000')}`,
    ]) {
      expect(await importHealthLink(url, NOW)).toEqual({ ok: false, changes: 0 });
    }
    expect(toasts().every((t) => t.message === HEALTH_EXPIRED_MESSAGE)).toBe(true);
    startHealthLaunch('import', NOW); // lancement fait, mais faux jeton : toujours refusé
    const wrong = `${HEALTH_LINK_PREFIX}n=${'f'.repeat(32)}&d=${encodeURIComponent('v=1\npas=2026-12-07_9000')}`;
    expect(await importHealthLink(wrong, NOW)).toEqual({ ok: false, changes: 0 });
    expect(toasts().at(-1)?.message).toBe(HEALTH_EXPIRED_MESSAGE);
    // Sans jeton pendant un lancement : refusé aussi (message du constat suivant).
    expect(await importHealthLink(payload, NOW)).toEqual({ ok: false, changes: 0 });
    expect(storage.batches).toEqual([]);
    expect(local.has(STORAGE_KEYS.HEALTH_LAST_IMPORT)).toBe(false);
  });

  it('n absent ou resté « [n] » pendant un lancement : « code n » (pas « expiré »), rien d’écrit', async () => {
    const text = encodeURIComponent(['v=1', ...lines].join('\n'));
    // Jamais lancé : un lien sans jeton reste « expiré » (lien étranger).
    await importHealthLink(`${HEALTH_LINK_PREFIX}d=${text}`, NOW);
    expect(toasts().at(-1)?.message).toBe(HEALTH_EXPIRED_MESSAGE);
    const n = startHealthLaunch('import', NOW);
    for (const url of [
      `${HEALTH_LINK_PREFIX}d=${text}`,
      `${HEALTH_LINK_PREFIX}n=&d=${text}`,
      `${HEALTH_LINK_PREFIX}n=[n]&d=${text}`,
      `${HEALTH_LINK_PREFIX}n=%5Bn%5D&d=${text}`,
    ]) {
      expect(await importHealthLink(url, NOW)).toEqual({ ok: false, changes: 0 });
      expect(toasts().at(-1)).toEqual({ kind: 'error', message: HEALTH_NO_CODE_MESSAGE });
    }
    expect(HEALTH_NO_CODE_MESSAGE).toBe(
      "Le raccourci n'a pas renvoyé le code n. Vérifie la dernière étape du guide.",
    );
    expect(storage.batches).toEqual([]);
    expect(local.has(STORAGE_KEYS.HEALTH_LAST_IMPORT)).toBe(false);
    // Le lancement reste en attente : le bon lien passe ensuite.
    expect(await importHealthLink(`${HEALTH_LINK_PREFIX}n=${n}&d=${text}`, NOW)).toMatchObject({
      ok: true,
    });
    // Lancement trop ancien (plus de 15 min) : de nouveau « expiré ».
    startHealthLaunch('import', NOW);
    await importHealthLink(`${HEALTH_LINK_PREFIX}d=${text}`, new Date(NOW.getTime() + 16 * 60_000));
    expect(toasts().at(-1)?.message).toBe(HEALTH_EXPIRED_MESSAGE);
  });

  it('jeton à usage unique et valable 15 min : lien rejoué ou trop tardif refusé', async () => {
    const url = launched(lines);
    expect(await importHealthLink(url, NOW)).toMatchObject({ ok: true });
    expect(await importHealthLink(url, NOW)).toEqual({ ok: false, changes: 0 }); // rejoué
    const late = launched(lines);
    expect(await importHealthLink(late, new Date(NOW.getTime() + 16 * 60_000))).toEqual({
      ok: false,
      changes: 0,
    });
    expect(toasts().at(-1)).toEqual({ kind: 'error', message: HEALTH_EXPIRED_MESSAGE });
    expect(storage.batches).toHaveLength(1);
  });

  it('2e retour du même lancement (« Ouvrir les URL » puis x-success / x-error) : ignoré sans message', async () => {
    const n = startHealthLaunch('import', NOW);
    expect(importLaunchState()).toEqual({ at: NOW.toISOString(), answered: false, failed: false });
    const text = encodeURIComponent(['v=1', ...lines].join('\n'));
    // Le raccourci rouvre Kinetic lui-même (d=…)…
    expect(await importHealthLink(`${HEALTH_LINK_PREFIX}n=${n}&d=${text}`, NOW)).toMatchObject({
      ok: true,
    });
    expect(importLaunchState()).toEqual({ at: NOW.toISOString(), answered: true, failed: false });
    const before = toasts().length;
    // … puis Raccourcis appelle encore x-success (result vide) : rien, pas de « Lien expiré ».
    expect(await importHealthLink(`${HEALTH_LINK_PREFIX}n=${n}&result=`, NOW)).toEqual({
      ok: false,
      changes: 0,
    });
    await healthReturn(`${HEALTH_ERROR_PREFIX}n=${n}&errorCode=4`, NOW);
    expect(toasts()).toHaveLength(before);
    expect(storage.batches).toHaveLength(1);
    // Un jeton inconnu reste refusé avec le message.
    await importHealthLink(`${HEALTH_LINK_PREFIX}n=${'e'.repeat(32)}&result=`, NOW);
    expect(toasts().at(-1)).toEqual({ kind: 'error', message: HEALTH_EXPIRED_MESSAGE });
  });

  it('jamais lancé : pas de lancement en attente', () => {
    expect(importLaunchState()).toEqual({ at: null, answered: false, failed: false });
  });

  it('dernier essai échoué (erreur, annulation, rien reçu, lien refusé) : retenu jusqu’au lancement suivant', async () => {
    const attempts = () => events.filter((e) => e.type === HEALTH_ATTEMPT_EVENT).length;
    let n = startHealthLaunch('import', NOW);
    await healthReturn(`${HEALTH_ERROR_PREFIX}n=${n}`, NOW);
    expect(importLaunchState()).toMatchObject({ answered: true, failed: true });
    expect(attempts()).toBe(1);
    n = startHealthLaunch('import', NOW);
    expect(importLaunchState()).toMatchObject({ answered: false, failed: false });
    await healthReturn(`${HEALTH_CANCEL_PREFIX}n=${n}`, NOW);
    expect(importLaunchState().failed).toBe(true);
    n = startHealthLaunch('import', NOW);
    await importHealthLink(`${HEALTH_LINK_PREFIX}n=${n}&result=`, NOW);
    expect(importLaunchState().failed).toBe(true);
    await importHealthLink(launched([]), NOW); // version seule : Santé n'a rien donné
    expect(importLaunchState().failed).toBe(true);
    n = startHealthLaunch('import', NOW);
    await importHealthLink(`${HEALTH_LINK_PREFIX}n=${n}&d=${encodeURIComponent('v=9')}`, NOW);
    expect(importLaunchState().failed).toBe(true);
    // Le 2e retour du même lancement (ignoré) ne change rien.
    n = startHealthLaunch('import', NOW);
    const text = encodeURIComponent(['v=1', ...lines].join('\n'));
    await importHealthLink(`${HEALTH_LINK_PREFIX}n=${n}&d=${text}`, NOW);
    expect(importLaunchState()).toMatchObject({ answered: true, failed: false });
    const before = attempts();
    await healthReturn(`${HEALTH_ERROR_PREFIX}n=${n}`, NOW);
    expect(importLaunchState().failed).toBe(false);
    expect(attempts()).toBe(before);
  });

  it('message d’abord, puis la routine (ses +XP s’affichent après)', async () => {
    const order: string[] = [];
    (win as { Alpine?: unknown }).Alpine = {
      store: () => ({
        syncHealth: async () => void order.push(`routine après ${toasts().length}`),
      }),
    };
    try {
      await importHealthLink(launched(lines), NOW);
    } finally {
      delete (win as { Alpine?: unknown }).Alpine;
    }
    expect(order).toEqual(['routine après 1']);
  });

  it('Santé n’a rien donné : message pour vérifier l’accès de Raccourcis', async () => {
    const n = startHealthLaunch('import', NOW);
    expect(await importHealthLink(`${HEALTH_LINK_PREFIX}n=${n}&result=`, NOW)).toEqual({
      ok: false,
      changes: 0,
    });
    expect(toasts().at(-1)).toEqual({ kind: 'error', message: HEALTH_NO_DATA_MESSAGE });
    expect(await importHealthLink(launched([]), NOW)).toEqual({ ok: true, changes: 0 });
    expect(toasts().at(-1)).toEqual({ kind: 'info', message: HEALTH_NO_DATA_MESSAGE });
    // Rien reçu : « Dernier import » n'avance pas (seul « Dernier essai : échoué » s'affiche).
    expect(local.has(STORAGE_KEYS.HEALTH_LAST_IMPORT)).toBe(false);
  });

  it('lien refusé : message d’erreur, rien d’écrit', async () => {
    const n = startHealthLaunch('import', NOW);
    const r = await importHealthLink(
      `${HEALTH_LINK_PREFIX}n=${n}&d=${encodeURIComponent('v=9')}`,
      NOW,
    );
    expect(r).toEqual({ ok: false, changes: 0 });
    expect(storage.batches).toEqual([]);
    expect(toasts()).toEqual([
      {
        kind: 'error',
        message: 'Ton raccourci «\u00a0Kinetic Santé\u00a0» est trop ancien : reprends le guide.',
      },
    ]);
    expect(local.has(STORAGE_KEYS.HEALTH_LAST_IMPORT)).toBe(false);
  });

  it('hors iPhone (Android, web) : lien ignoré, comme avant', async () => {
    platform.name = 'android';
    expect(await importHealthLink(payload, NOW)).toEqual({ ok: false, changes: 0 });
    expect(storage.size).toBe(0);
    expect(events).toEqual([]);
  });

  it('résumé : jours, pesées, séances, activités (seulement ce qui est > 0) ; valeurs ignorées signalées', () => {
    const base = {
      changes: 3,
      days: 0,
      weights: 0,
      sessions: 0,
      activities: 0,
      received: 3,
      rejected: 0,
    };
    expect(importMessage({ ...base, days: 14, weights: 2, sessions: 1 })).toBe(
      'Santé importée : 14 jours, 2 pesées, 1 séance',
    );
    expect(importMessage({ ...base, days: 14, weights: 3, activities: 2 })).toBe(
      'Santé importée : 14 jours, 3 pesées, 2 activités',
    );
    expect(importMessage({ ...base, activities: 1 })).toBe('Santé importée : 1 activité');
    expect(importMessage({ ...base, weights: 1 })).toBe('Santé importée : 1 pesée');
    expect(importMessage({ ...base, days: 1, rejected: 2 })).toBe(
      'Santé importée : 1 jour (2 valeurs ignorées)',
    );
    expect(importMessage({ ...base, rejected: 1 })).toBe('Santé importée (1 valeur ignorée)');
    expect(importMessage({ ...base, changes: 0, days: 2 })).toBe('Rien de nouveau dans Santé');
    expect(importMessage({ ...base, changes: 0, received: 0, rejected: 3 })).toBe(
      'Rien de nouveau dans Santé (3 valeurs ignorées)',
    );
    expect(importMessage({ ...base, changes: 0, received: 0 })).toBe(HEALTH_NO_DATA_MESSAGE);
  });
});

describe('message de fin d’import (lien réel)', () => {
  it('pesées seules : « 2 pesées », sans « 2 jours » ; activités seules comptées', async () => {
    await importHealthLink(launched(['poids=2026-12-06T07:30_80,4;2026-12-07T07:30_80,2']), NOW);
    expect(toasts().at(-1)).toEqual({ kind: 'success', message: 'Santé importée : 2 pesées' });
    await importHealthLink(
      launched([
        'pas=2026-12-07_9000',
        'ent=2026-12-06T07:00_2026-12-06T07:40_Marche_150;2026-12-07T07:00_2026-12-07T07:30_Course_',
      ]),
      NOW,
    );
    expect(toasts().at(-1)).toEqual({
      kind: 'success',
      message: 'Santé importée : 1 jour, 2 activités',
    });
  });
});

describe('autres retours de Raccourcis (erreur, annulation, pesée)', () => {
  it('raccourci introuvable ou en erreur, import annulé : message, avec le jeton seulement', async () => {
    let n = startHealthLaunch('import', NOW);
    await healthReturn(`${HEALTH_ERROR_PREFIX}n=${n}&errorMessage=x`, NOW);
    expect(toasts().at(-1)).toEqual({
      kind: 'error',
      message:
        "Le raccourci «\u00a0Kinetic Santé\u00a0» n'a pas marché. Vérifie qu'il est installé sous ce nom.",
    });
    n = startHealthLaunch('import', NOW);
    await healthReturn(`${HEALTH_CANCEL_PREFIX}n=${n}`, NOW);
    expect(toasts().at(-1)).toEqual({ kind: 'info', message: 'Import Santé annulé.' });
    // Rejoué, ou sans lancement : rien.
    await healthReturn(`${HEALTH_CANCEL_PREFIX}n=${n}`, NOW);
    await healthReturn(`${HEALTH_ERROR_PREFIX}n=${'a'.repeat(32)}`, NOW);
    expect(toasts()).toHaveLength(2);
  });

  it('« Pesée envoyée à Santé » seulement après un envoi lancé par Kinetic', async () => {
    await healthReturn(`${HEALTH_WEIGHT_OK_PREFIX}ok=1`, NOW);
    expect(toasts()).toEqual([]);
    const n = startHealthLaunch('weight', NOW);
    // Le jeton d'un import ne vaut pas pour une pesée.
    await healthReturn(`${HEALTH_WEIGHT_OK_PREFIX}n=${startHealthLaunch('import', NOW)}`, NOW);
    expect(toasts()).toEqual([]);
    await healthReturn(`${HEALTH_WEIGHT_OK_PREFIX}n=${n}`, NOW);
    expect(toasts()).toEqual([{ kind: 'success', message: 'Pesée envoyée à Santé' }]);
  });

  it('hors iPhone (Android, web) : rien, même avec un jeton', async () => {
    const n = startHealthLaunch('weight', NOW);
    platform.name = 'android';
    await healthReturn(`${HEALTH_WEIGHT_OK_PREFIX}n=${n}`, NOW);
    await healthReturn(`${HEALTH_CANCEL_PREFIX}n=${n}`, NOW);
    await healthReturn(launched(['pas=2026-12-07_9000']), NOW);
    expect(events).toEqual([]);
    expect(storage.size).toBe(0);
  });

  it('jetons en attente illisibles : tolérés (lien refusé)', async () => {
    const payload = link(['pas=2026-12-07_9000']);
    local.set(STORAGE_KEYS.HEALTH_PENDING, '{pas du json');
    expect(await importHealthLink(payload, NOW)).toEqual({ ok: false, changes: 0 });
    local.set(STORAGE_KEYS.HEALTH_PENDING, JSON.stringify({ import: { n: 1, at: 2 } }));
    expect(await importHealthLink(payload, NOW)).toEqual({ ok: false, changes: 0 });
  });
});

describe('envoi des pesées à Santé (« Kinetic Pesée »)', () => {
  const entry = { weight: 72.4, bodyFatPct: 15.2 };
  const input = (url: string) =>
    JSON.parse(new URLSearchParams(url.split('?')[1]).get('text')!) as Record<string, unknown>;

  it('option activée : lance « Kinetic Pesée » avec le JSON et un jeton gardé', () => {
    writeShortcutPrefs({ auto: false, sendWeights: true });
    const url = sendWeightToHealth(entry, '2026-12-07', undefined, NOW)!;
    expect(url).toMatch(/^shortcuts:\/\/x-callback-url\/run-shortcut\?name=Kinetic%20Pes%C3%A9e&/);
    const n = JSON.parse(local.get(STORAGE_KEYS.HEALTH_PENDING)!).weight.n as string;
    expect(input(url)).toEqual({ v: 1, kg: 72.4, mg: 15.2, date: '2026-12-07 20:00', n });
    expect(new URLSearchParams(url.split('?')[1]).get('x-success')).toBe(
      `${HEALTH_WEIGHT_OK_PREFIX}n=${n}`,
    );
    expect(win.location.href).toBe(url);
    // Un import en attente garde son propre jeton.
    expect(JSON.parse(local.get(STORAGE_KEYS.HEALTH_PENDING)!).import).toBeUndefined();
  });

  it('pesée d’un jour passé : datée de midi', () => {
    writeShortcutPrefs({ auto: false, sendWeights: true });
    const url = sendWeightToHealth({ weight: 80, bodyFatPct: null }, '2026-12-01', null, NOW)!;
    expect(input(url)).toMatchObject({ kg: 80, date: '2026-12-01 12:00' });
    expect(input(url)).not.toHaveProperty('mg');
  });

  it('rien sans l’option, hors iPhone, avec le plugin HealthKit ou sans changement', () => {
    expect(sendWeightToHealth(entry, '2026-12-07', undefined, NOW)).toBeNull();
    writeShortcutPrefs({ auto: false, sendWeights: true });
    platform.name = 'android';
    expect(sendWeightToHealth(entry, '2026-12-07', undefined, NOW)).toBeNull();
    platform.name = 'ios';
    // IPA d'essai avec Apple Santé activé : le plugin écrit déjà dans Santé (pas de double envoi).
    platform.plugin = true;
    local.set(STORAGE_KEYS.HEALTH_ENABLED, '1');
    expect(sendWeightToHealth(entry, '2026-12-07', undefined, NOW)).toBeNull();
    local.delete(STORAGE_KEYS.HEALTH_ENABLED);
    platform.plugin = false;
    // Pesée venue de Santé gardée telle quelle (note modifiée) : Santé l'a déjà.
    const prev = { ...entry, source: 'sante', note: null };
    expect(sendWeightToHealth(entry, '2026-12-07', prev, NOW)).toBeNull();
    // Pesée non valable ou jour futur : ni lancement ni jeton.
    expect(
      sendWeightToHealth({ weight: 900, bodyFatPct: null }, '2026-12-07', null, NOW),
    ).toBeNull();
    expect(sendWeightToHealth(entry, '2026-12-08', null, NOW)).toBeNull();
    expect(local.has(STORAGE_KEYS.HEALTH_PENDING)).toBe(false);
    expect(win.location.href).toBe('capacitor://localhost/');
  });

  it('retour : « Pesée envoyée à Santé », puis le 2e retour (x-error, iOS 26.5) ignoré', async () => {
    writeShortcutPrefs({ auto: false, sendWeights: true });
    const url = sendWeightToHealth(entry, '2026-12-07', undefined, NOW)!;
    const n = input(url).n as string;
    await healthReturn(`${HEALTH_WEIGHT_OK_PREFIX}n=${n}&ok=1`, NOW);
    await healthReturn(`${HEALTH_ERROR_PREFIX}n=${n}&errorCode=4`, NOW);
    expect(toasts()).toEqual([{ kind: 'success', message: 'Pesée envoyée à Santé' }]);
  });

  it('raccourci absent ou en erreur : la pesée reste dans Kinetic, message', async () => {
    writeShortcutPrefs({ auto: false, sendWeights: true });
    const n = input(sendWeightToHealth(entry, '2026-12-07', undefined, NOW)!).n as string;
    await healthReturn(`${HEALTH_CANCEL_PREFIX}n=${n}`, NOW);
    expect(toasts()).toEqual([]);
    const n2 = input(sendWeightToHealth(entry, '2026-12-07', undefined, NOW)!).n as string;
    await healthReturn(`${HEALTH_ERROR_PREFIX}n=${n2}&errorMessage=introuvable`, NOW);
    expect(toasts()).toEqual([{ kind: 'error', message: HEALTH_WEIGHT_FAILED }]);
    // Nom jamais coupé à 320 px (espaces insécables) ; l'accès à Santé est cité.
    expect(HEALTH_WEIGHT_FAILED).toBe(
      'Pesée gardée dans Kinetic, pas envoyée à Santé : vérifie le raccourci «\u00a0Kinetic Pesée\u00a0» et son accès à Santé.',
    );
    // Rejoué : rien de plus.
    await healthReturn(`${HEALTH_ERROR_PREFIX}n=${n2}`, NOW);
    expect(toasts()).toHaveLength(1);
  });
  it('IPA d’essai sans accès HealthKit (AltStore gratuit, Apple Santé non activé) : envoi par le raccourci', () => {
    writeShortcutPrefs({ auto: false, sendWeights: true });
    platform.plugin = true;
    expect(sendWeightToHealth(entry, '2026-12-07', undefined, NOW)).toMatch(/^shortcuts:/);
  });

  it('correction d’une pesée envoyée : renvoyée (Santé ne garde que l’ajout ; le guide le dit)', () => {
    writeShortcutPrefs({ auto: false, sendWeights: true });
    const url = sendWeightToHealth({ weight: 71.4, bodyFatPct: 15.2 }, '2026-12-07', entry, NOW)!;
    expect(input(url)).toMatchObject({ kg: 71.4 });
  });
});

describe('import automatique', () => {
  const base = {
    available: true,
    prefs: { auto: true, sendWeights: false },
    lastImport: null,
    lastLaunch: null,
    now: NOW,
    sessionActive: false,
    onboarding: false,
  };

  it('au plus une fois par jour', () => {
    expect(autoImportDue(base)).toBe(true);
    expect(autoImportDue({ ...base, lastImport: new Date(2026, 11, 7, 8).toISOString() })).toBe(
      false,
    );
    expect(autoImportDue({ ...base, lastImport: new Date(2026, 11, 6, 23).toISOString() })).toBe(
      true,
    );
  });

  it('anti-boucle : 6 h entre deux lancements (raccourci absent ou en échec)', () => {
    const at = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    expect(autoImportDue({ ...base, lastLaunch: at(AUTO_IMPORT_MIN_GAP_MS - 60_000) })).toBe(false);
    expect(autoImportDue({ ...base, lastLaunch: at(AUTO_IMPORT_MIN_GAP_MS) })).toBe(true);
    expect(autoImportDue({ ...base, lastLaunch: at(-3600_000) })).toBe(true); // horloge reculée
  });

  it('jamais pendant une séance, l’accueil de première utilisation, sans option ni iPhone', () => {
    expect(autoImportDue({ ...base, sessionActive: true })).toBe(false);
    expect(autoImportDue({ ...base, onboarding: true })).toBe(false);
    expect(autoImportDue({ ...base, prefs: { auto: false, sendWeights: false } })).toBe(false);
    expect(autoImportDue({ ...base, available: false })).toBe(false);
  });

  it('autoImportIfDue lit le stockage puis lance une seule fois', async () => {
    writeShortcutPrefs({ auto: true, sendWeights: false });
    expect(await autoImportIfDue(NOW)).toBe(false); // pas de profil : première utilisation
    await storage.set(STORAGE_KEYS.USER_PROFILE, { version: 1 });
    await storage.set(STORAGE_KEYS.TRAINING_ACTIVE_SESSION, { startedAt: 'x' });
    expect(await autoImportIfDue(NOW)).toBe(false); // séance en cours
    await storage.remove(STORAGE_KEYS.TRAINING_ACTIVE_SESSION);
    expect(await autoImportIfDue(NOW)).toBe(true);
    expect(win.location.href).toMatch(/^shortcuts:/);
    // Retour dans l'app sans lien (raccourci absent) : pas de relance avant 6 h.
    expect(await autoImportIfDue(new Date(NOW.getTime() + 60_000))).toBe(false);
  });

  it('juste après l’envoi d’une pesée : pas de 2e aller-retour vers Raccourcis', async () => {
    const at = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    expect(autoImportDue({ ...base, lastWeightLaunch: at(60_000) })).toBe(false);
    expect(autoImportDue({ ...base, lastWeightLaunch: at(WEIGHT_SEND_QUIET_MS) })).toBe(true);
    expect(autoImportDue({ ...base, lastWeightLaunch: at(-3600_000) })).toBe(true); // horloge reculée
    writeShortcutPrefs({ auto: true, sendWeights: true });
    await storage.set(STORAGE_KEYS.USER_PROFILE, { version: 1 });
    sendWeightToHealth({ weight: 72.4, bodyFatPct: null }, '2026-12-07', null, NOW);
    const back = new Date(NOW.getTime() + 30_000);
    expect(await autoImportIfDue(back)).toBe(false);
    expect(JSON.parse(local.get(STORAGE_KEYS.HEALTH_PENDING)!).import).toBeUndefined();
    expect(await autoImportIfDue(new Date(NOW.getTime() + WEIGHT_SEND_QUIET_MS))).toBe(true);
  });

  it('import annulé (x-cancel) : jeton consommé, mais pas de relance avant 6 h', async () => {
    writeShortcutPrefs({ auto: true, sendWeights: false });
    await storage.set(STORAGE_KEYS.USER_PROFILE, { version: 1 });
    expect(await autoImportIfDue(NOW)).toBe(true);
    const { n } = JSON.parse(local.get(STORAGE_KEYS.HEALTH_PENDING)!).import as { n: string };
    const soon = new Date(NOW.getTime() + 60_000);
    await healthReturn(`${HEALTH_CANCEL_PREFIX}n=${n}`, soon);
    expect(JSON.parse(local.get(STORAGE_KEYS.HEALTH_PENDING)!).import).toEqual({
      n: '',
      at: NOW.toISOString(),
      used: n, // 2e retour du même lancement reconnu (ignoré sans message)
      failed: true, // Profil : « Dernier essai : échoué »
    });
    expect(await autoImportIfDue(soon)).toBe(false);
    expect(await autoImportIfDue(new Date(NOW.getTime() + AUTO_IMPORT_MIN_GAP_MS))).toBe(true);
  });
});

describe('pas et sommeil du jour (routine)', () => {
  it('lit le jour même seulement', async () => {
    expect(await todayFromHealthDays(NOW)).toEqual({ steps: null, sleepMinutes: null });
    await storage.set(STORAGE_KEYS.HEALTH_DAYS, {
      '2026-12-06': { steps: 12000, sleepMin: 500, at: 'x' },
      '2026-12-07': { steps: 9100, at: 'x' },
    });
    expect(await todayFromHealthDays(NOW)).toEqual({ steps: 9100, sleepMinutes: null });
  });
});

describe('shortcutHealthToday (routine, à l’ouverture)', () => {
  it('complète ce qui manque avec HEALTH_DAYS et lance l’import automatique dû', async () => {
    const today = localIsoDayOf(new Date());
    await storage.set(STORAGE_KEYS.HEALTH_DAYS, {
      [today]: { steps: 9100, sleepMin: 450, at: 'x' },
    });
    await storage.set(STORAGE_KEYS.USER_PROFILE, { version: 1 });
    writeShortcutPrefs({ auto: true, sendWeights: false });
    expect(await shortcutHealthToday({ steps: null, sleepMinutes: 300 })).toEqual({
      steps: 9100,
      sleepMinutes: 300,
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(win.location.href).toMatch(/^shortcuts:/);
  });

  it('valeurs déjà connues (HealthKit) : gardées', async () => {
    expect(await shortcutHealthToday({ steps: 5, sleepMinutes: 6 })).toEqual({
      steps: 5,
      sleepMinutes: 6,
    });
  });
});

describe('journal de debug', () => {
  it('le lien de retour de Santé n’y est jamais écrit', () => {
    const url = link(['poids=2026-12-07T07:30_80,2']);
    expect(debugUrl(url)).toBe(`open/sante (${url.length} car.)`);
    expect(debugUrl(url)).not.toContain('poids');
    expect(debugUrl('com.lamajoker.kinetic://open/eau')).toBe('com.lamajoker.kinetic://open/eau');
  });
});
