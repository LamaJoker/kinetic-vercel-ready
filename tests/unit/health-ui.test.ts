/**
 * Apple Santé via Raccourcis, lot B (interface) :
 * - Récupération : cartes « Cœur et récupération » et « Activités » (components/health-vitals),
 *   hôte qui ne les charge qu'avec des données (components/wellness) ;
 * - Profil : section iPhone (components/health-shortcuts), « Le raccourci n'a rien renvoyé » ;
 * - Séances : mesures de la montre à la place de l'estimation ;
 * - Pesées : étiquette « Santé » et aide de modification ;
 * - gabarits : composants à la demande sous `<template x-if>`, aucun x-html.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STORAGE_KEYS, localMinute } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs';

const h = vi.hoisted(() => ({
  storage: null as unknown as InMemoryStorage,
  launch: vi.fn(async (_now?: Date): Promise<string | null> => 'shortcuts://x'),
  launchState: { at: null as string | null, answered: false, failed: false },
  prefs: { auto: false, sendWeights: false },
  lastImport: null as string | null,
  loadLazy: vi.fn(async (_name: string) => undefined),
}));

vi.mock('alpinejs', () => ({ default: { store: () => undefined, data: () => undefined } }));
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({ storage: h.storage })),
}));
vi.mock('../../apps/web/src/lib/lazy-component.js', () => ({ loadLazyComponent: h.loadLazy }));
vi.mock('../../apps/web/src/lib/health-shortcut.js', () => ({
  launchHealthImport: h.launch,
  importLaunchState: () => h.launchState,
  readShortcutPrefs: () => ({ ...h.prefs }),
  writeShortcutPrefs: (p: typeof h.prefs) => void Object.assign(h.prefs, p),
  lastHealthImportAt: () => h.lastImport,
  HEALTH_ATTEMPT_EVENT: 'kinetic:health-attempt',
}));

import {
  activityDayText,
  barsSvg,
  healthVitals,
} from '../../apps/web/src/components/health-vitals.js';
import {
  HEALTH_RETURN_URL_TEXT,
  NO_RETURN_AFTER_MS,
  healthShortcuts,
  noReturnSuspected,
} from '../../apps/web/src/components/health-shortcuts.js';
import { healthVitalsHost } from '../../apps/web/src/components/wellness.js';

const WEB = resolve(__dirname, '../../apps/web/src');
const listeners = new Map<string, Set<() => void>>();
const target = {
  addEventListener: (t: string, f: () => void) => {
    if (!listeners.has(t)) listeners.set(t, new Set());
    listeners.get(t)!.add(f);
  },
  removeEventListener: (t: string, f: () => void) => void listeners.get(t)?.delete(f),
};
const fire = (t: string) => listeners.get(t)?.forEach((f) => f());

beforeEach(() => {
  h.storage = new InMemoryStorage();
  h.launch.mockClear();
  h.loadLazy.mockClear();
  h.launchState = { at: null, answered: false, failed: false };
  h.prefs = { auto: false, sendWeights: false };
  h.lastImport = null;
  listeners.clear();
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', { ...target, visibilityState: 'visible' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** HEALTH_DAYS des 14 derniers jours (aujourd'hui = index 0). */
function days(make: (i: number) => Record<string, number>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < 14; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    out[localMinute(d).slice(0, 10)] = { ...make(i), at: 'x' };
  }
  return out;
}

describe('Récupération : cartes Santé', () => {
  it('tendances, conseil et mini-barres', async () => {
    await h.storage.set(
      STORAGE_KEYS.HEALTH_DAYS,
      days((i) => ({ rhr: i < 7 ? 61 : 57, hrv: 48, steps: 8000 + i })),
    );
    const c = healthVitals();
    await c.init();
    expect(c.hasHeart).toBe(true);
    expect(c.rhrLabel).toBe('61 bpm · +4 bpm vs semaine d’avant');
    expect(c.hrvLabel).toBe('48 ms · stable vs semaine d’avant');
    expect(c.adviceText).toBe('FC au repos en hausse : pense à mieux récupérer.');
    expect(c.adviceClass).toBe('text-kinetic-coral');
    expect(c.rhrSvg().match(/<rect /g)).toHaveLength(14);
    expect(c.week).toHaveLength(7);
    expect(c.week[0]!.label).toBe('Aujourd’hui');
    expect(c.hasActivity).toBe(true);
    c.destroy();
    expect(listeners.get(STORAGE_KEYS.EVENT_HEALTH_IMPORTED)?.size ?? 0).toBe(0);
  });

  it('état vide ou valeurs illisibles : rien d’affiché', async () => {
    await h.storage.set(STORAGE_KEYS.HEALTH_DAYS, { 'pas-une-date': { rhr: 60 }, x: null });
    const c = healthVitals();
    await c.init();
    expect(c.hasHeart).toBe(false);
    expect(c.hasActivity).toBe(false);
    expect(c.rhrSvg()).toBe('');
    expect(c.rhrLabel).toBe('—');
    expect(c.adviceText).toBe('Encore quelques jours de mesures pour voir une tendance.');
  });

  it('relit les données après un import', async () => {
    const c = healthVitals();
    await c.init();
    expect(c.hasActivity).toBe(false);
    await h.storage.set(
      STORAGE_KEYS.HEALTH_DAYS,
      days(() => ({ steps: 9100 })),
    );
    fire(STORAGE_KEYS.EVENT_HEALTH_IMPORTED);
    await vi.waitFor(() => expect(c.week).toHaveLength(7));
  });

  it('activités détaillées (si le raccourci les envoie), sans texte libre', async () => {
    const now = new Date();
    const at = localMinute(new Date(now.getTime() - 3_600_000));
    const end = localMinute(new Date(now.getTime() - 3_600_000 + 42 * 60_000));
    await h.storage.set(STORAGE_KEYS.HEALTH_ACTIVITIES, [
      { id: 'sante:1', start: at, end, type: '<script>', kcal: 180 },
    ]);
    const c = healthVitals();
    await c.init();
    expect(c.workouts).toHaveLength(1);
    expect(c.workouts[0]!.text).toMatch(
      /^(Aujourd’hui|Hier) · Activité · 42\u00a0min · 180\u00a0kcal$/,
    );
    expect(c.hasActivity).toBe(true);
  });

  it('mini-barres : SVG fait de nombres seulement', () => {
    const svg = barsSvg([null, 50, 40, null], 'VFC');
    expect(svg).toMatch(/^<svg viewBox="0 0 140 30"[^>]*aria-label="VFC">/);
    expect(svg.match(/<rect /g)).toHaveLength(2);
    expect(barsSvg([null, null], 'x')).toBe('');
    expect(barsSvg([60, 60], 'x')).not.toContain('NaN');
  });

  it('ligne d’un jour : seulement ce qui est mesuré', () => {
    const r = { day: 'd', label: 'Hier', steps: 8532, kcal: null, exMin: 12 };
    // Espace insécable entre chaque nombre et son unité : « min » jamais seul à la ligne.
    const n = (8532).toLocaleString('fr-FR');
    expect(activityDayText(r)).toBe(`${n}\u00a0pas · 12\u00a0min`);
    expect(activityDayText({ ...r, kcal: 380 })).toBe(
      `${n}\u00a0pas · 380\u00a0kcal · 12\u00a0min`,
    );
  });

  it('hôte : rien chargé sans données ; chargé dès qu’un import en apporte', async () => {
    const host = healthVitalsHost();
    await host.init();
    expect(host.ready).toBe(false);
    expect(h.loadLazy).not.toHaveBeenCalled();
    await h.storage.set(
      STORAGE_KEYS.HEALTH_DAYS,
      days(() => ({ steps: 100 })),
    );
    fire(STORAGE_KEYS.EVENT_HEALTH_IMPORTED);
    await vi.waitFor(() => expect(host.ready).toBe(true));
    expect(h.loadLazy).toHaveBeenCalledWith('healthVitals');
    host.destroy();
  });

  it('hôte : données synchronisées (web) suffisent', async () => {
    await h.storage.set(STORAGE_KEYS.HEALTH_ACTIVITIES, [{ id: 'a' }]);
    const host = healthVitalsHost();
    await host.init();
    expect(host.ready).toBe(true);
  });
});

describe('Profil : Apple Santé (via Raccourcis)', () => {
  it('état du dernier import, import maintenant, option quotidienne', async () => {
    const c = healthShortcuts();
    c.init();
    expect(c.importLabel).toBe('Jamais importé');
    const today = new Date();
    today.setHours(8, 2, 0, 0);
    h.lastImport = today.toISOString();
    fire(STORAGE_KEYS.EVENT_HEALTH_IMPORTED);
    expect(c.importLabel).toBe('Dernier import : aujourd’hui à 8 h 02');

    await c.importNow();
    expect(h.launch).toHaveBeenCalledTimes(1);
    expect(c.busy).toBe(false);

    c.toggleAuto({ target: { checked: true } } as unknown as Event);
    expect(c.auto).toBe(true);
    expect(h.prefs).toEqual({ auto: true, sendWeights: false });
    c.toggleAuto({ target: { checked: false } } as unknown as Event);
    expect(h.prefs.auto).toBe(false);

    c.openGuide();
    expect(c.guideOpen).toBe(true);
    c.closeGuide();
    expect(c.guideOpen).toBe(false);
    c.destroy();
    expect(listeners.get('visibilitychange')?.size ?? 0).toBe(0);
  });

  it('« Le raccourci n’a rien renvoyé » : 20 s après un lancement manuel sans retour', async () => {
    vi.useFakeTimers();
    const start = new Date(2026, 11, 7, 20, 0);
    vi.setSystemTime(start);
    h.launchState = { at: start.toISOString(), answered: false, failed: false };
    const c = healthShortcuts();
    c.init();
    await c.importNow();
    // Retour dans l'app trop tôt : rien.
    vi.setSystemTime(start.getTime() + 5_000);
    fire('visibilitychange');
    vi.advanceTimersByTime(1600);
    expect(c.noReturn).toBe(false);
    // Plus de 20 s, aucun lien reçu : message.
    vi.setSystemTime(start.getTime() + NO_RETURN_AFTER_MS + 1000);
    fire('visibilitychange');
    vi.advanceTimersByTime(1600);
    expect(c.noReturn).toBe(true);
    // Un import arrive : le message disparaît.
    fire(STORAGE_KEYS.EVENT_HEALTH_IMPORTED);
    expect(c.noReturn).toBe(false);
    c.destroy();
  });

  it('« rien renvoyé » aussi sans quitter l’app : vérifié 20 s après le lancement', async () => {
    vi.useFakeTimers();
    const start = new Date(2026, 11, 7, 20, 0);
    vi.setSystemTime(start);
    h.launchState = { at: start.toISOString(), answered: false, failed: false };
    const c = healthShortcuts();
    c.init();
    await c.importNow();
    // Retour dans l'app avant 20 s : rien encore…
    vi.setSystemTime(start.getTime() + 5_000);
    fire('visibilitychange');
    vi.advanceTimersByTime(1600);
    expect(c.noReturn).toBe(false);
    // … et rien n'arrive ensuite : le message vient tout seul, app restée ouverte.
    vi.advanceTimersByTime(NO_RETURN_AFTER_MS);
    expect(c.noReturn).toBe(true);
    c.destroy();
    // Minuteurs arrêtés avec le composant.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dernier essai échoué : ligne gardée sous le bouton jusqu’à un import réussi', () => {
    h.launchState = { at: new Date().toISOString(), answered: true, failed: true };
    const c = healthShortcuts();
    c.init();
    expect(c.lastFailed).toBe(true);
    h.launchState = { ...h.launchState, failed: false };
    fire('kinetic:health-attempt');
    expect(c.lastFailed).toBe(false);
    h.launchState = { ...h.launchState, failed: true };
    fire('kinetic:health-attempt');
    expect(c.lastFailed).toBe(true);
    c.destroy();
    expect(listeners.get('kinetic:health-attempt')?.size ?? 0).toBe(0);
  });

  it('nouveau lancement : la ligne « échoué » s’efface', async () => {
    h.launchState = { at: new Date().toISOString(), answered: true, failed: true };
    const c = healthShortcuts();
    c.init();
    expect(c.lastFailed).toBe(true);
    await c.importNow();
    expect(c.lastFailed).toBe(false);
  });

  it('guide : adresse de retour copiée (bouton « Copier »)', async () => {
    const writeText = vi.fn(async (_t: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const c = healthShortcuts();
    expect(c.copyLabel).toBe('Copier');
    await c.copyReturnUrl();
    expect(writeText).toHaveBeenCalledWith(HEALTH_RETURN_URL_TEXT);
    expect(HEALTH_RETURN_URL_TEXT).toBe(
      'com.lamajoker.kinetic://open/sante?n=[n]&d=[texte encodé]',
    );
    expect(c.copyLabel).toBe('Copiée');
    writeText.mockRejectedValueOnce(new Error('refus'));
    await c.copyReturnUrl();
    expect(c.copyLabel).toBe('Copie impossible');
    vi.stubGlobal('navigator', {});
    await c.copyReturnUrl();
    expect(c.copyLabel).toBe('Copie impossible');
  });

  it('noReturnSuspected : retour reçu, pas de lancement manuel, autre lancement', () => {
    const at = Date.UTC(2026, 11, 7, 19);
    const iso = new Date(at).toISOString();
    const later = at + NO_RETURN_AFTER_MS;
    expect(noReturnSuspected(at, { at: iso, answered: false }, later)).toBe(true);
    expect(noReturnSuspected(at, { at: iso, answered: true }, later)).toBe(false);
    expect(noReturnSuspected(null, { at: iso, answered: false }, later)).toBe(false);
    expect(noReturnSuspected(at, { at: iso, answered: false }, later - 1)).toBe(false);
    const auto = new Date(at + 3_600_000).toISOString();
    expect(noReturnSuspected(at, { at: auto, answered: false }, at + 3_700_000)).toBe(false);
  });

  it('lancement impossible (hors iPhone) : pas de faux message', async () => {
    h.launch.mockResolvedValueOnce(null);
    const c = healthShortcuts();
    c.init();
    await c.importNow();
    c.checkReturn();
    expect(c.noReturn).toBe(false);
  });
});

describe('gabarits', () => {
  const profileHtml = readFileSync(resolve(WEB, 'pages/profile.html'), 'utf8');
  const vitaliteHtml = readFileSync(resolve(WEB, 'pages/vitalite.html'), 'utf8');
  const bodyHtml = readFileSync(resolve(WEB, 'pages/bodyweight.html'), 'utf8');
  const seancesHtml = readFileSync(resolve(WEB, 'pages/seances.html'), 'utf8');

  it('Profil : section seulement une fois chargée (iPhone), guide avec le nom exact', () => {
    expect(profileHtml).toMatch(
      /<template x-if="shortcutsReady">\s*<section x-data="healthShortcuts"/,
    );
    expect(profileHtml).toContain('Apple Santé (via Raccourcis)');
    expect(profileHtml).toContain('«&nbsp;Toujours autoriser&nbsp;»');
    // Fermer en haut de la feuille, copie de l'adresse, essai échoué gardé.
    expect(profileHtml).toMatch(/aria-labelledby="health-guide-title"\s*>\s*<div[^>]*>\s*<h3/);
    expect(profileHtml).toContain('@click="copyReturnUrl()"');
    expect(profileHtml).toContain('x-show="lastFailed"');
    // Pas de guillemet fermant seul à la ligne : espaces insécables dans « … ».
    expect(profileHtml).toContain('Installer «&nbsp;Kinetic Santé&nbsp;»');
  });

  it('guide détaillé : docs/iphone.md décrit vraiment le raccourci', () => {
    const doc = readFileSync(resolve(WEB, '../../../docs/iphone.md'), 'utf8');
    expect(profileHtml).toContain('docs/iphone.md#apple-santé-via-raccourcis');
    expect(doc).toContain('## Apple Santé via Raccourcis');
    expect(doc).toContain('Kinetic Santé');
    expect(doc).toContain('com.lamajoker.kinetic://open/sante?n=');
    for (const k of ['pas=', 'kcal=', 'ex=', 'som=', 'fcr=', 'vfc=', 'poids=', 'mg=', 'seance='])
      expect(doc, k).toContain(k);
    // Format de date donné pour les mesures datées à la minute.
    expect(doc).toContain("yyyy-MM-dd'T'HH:mm");
  });

  it('guide : chaque clé du texte de retour (sauf réservée) est citée', async () => {
    const { HEALTH_PAYLOAD_KEYS } = await import('@kinetic/core');
    for (const k of HEALTH_PAYLOAD_KEYS) expect(profileHtml, k).toContain(`${k}=`);
    // Coupures seulement aux bons endroits en 320 px (<wbr />), jamais au milieu d'un mot.
    expect(profileHtml).toContain(
      'com.lamajoker.kinetic://<wbr />open/sante?<wbr />n=[n]&amp;<wbr />d=[texte',
    );
    expect(profileHtml).not.toMatch(/break-all[^>]*>com\.lamajoker/);
  });

  it('Récupération : cartes sous l’hôte, mention fixe sur les séances de muscu', () => {
    expect(vitaliteHtml).toMatch(/<template x-if="ready">\s*<div x-data="healthVitals">/);
    expect(vitaliteHtml).toContain('Ces activités ne comptent pas dans tes séances de muscu.');
    // Légende des chiffres de chaque jour.
    expect(vitaliteHtml).toContain('pas · kcal actives · min d’exercice');
  });

  it('Pesées et Séances : étiquette « Santé », texte par x-text seulement', () => {
    expect(bodyHtml).toContain(`x-show="entry.source === 'sante'" class="k-badge">Santé</span>`);
    expect(bodyHtml).toContain('elle devient une saisie à toi');
    // Mode Modifier (390 px) : la date ne se coupe plus (« 7 / déc. »), l'étiquette passe dessous.
    expect(bodyHtml).toContain(
      '<span class="whitespace-nowrap" x-text="formatDate(entry.date)"></span>',
    );
    expect(seancesHtml).toContain('x-text="watchLabel(s)"');
    expect(seancesHtml).toContain('x-text="sessionKcal(s)"');
    for (const html of [profileHtml, vitaliteHtml, bodyHtml, seancesHtml])
      expect(html).not.toContain('x-html');
  });
});
