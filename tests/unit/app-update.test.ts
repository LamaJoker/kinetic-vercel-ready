/** Avertissement « nouvelle version » de l'app installée par fichier (lib/app-update.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import {
  checkAppUpdate,
  isNewer,
  parseRelease,
  snoozeAppUpdate,
  updateNotice,
} from '../../apps/web/src/lib/app-update';

const FILES = 'https://github.com/LamaJoker/Kinetic/releases/download/';
const NOW = Date.parse('2026-12-22T12:00:00');
const DAY = 86_400_000;

function release(version: string, base = FILES) {
  return {
    tag_name: `v${version}`,
    assets: ['apk', 'ipa'].map((ext) => ({
      browser_download_url: `${base}v${version}/kinetic-v${version}.${ext}`,
    })),
  };
}

describe('comparaison de versions', () => {
  it('par nombres, pas par lettres', () => {
    expect(isNewer('9.100.0', '9.99.1')).toBe(true);
    expect(isNewer('10.0.0', '9.99.1')).toBe(true);
    expect(isNewer('v9.99.2', '9.99.1')).toBe(true);
    expect(isNewer('9.99.1', '9.99.1')).toBe(false);
    expect(isNewer('9.99.0', '9.99.1')).toBe(false);
    expect(isNewer('9.99.1', '10.0.0')).toBe(false);
  });

  it('numéro illisible : jamais d’alerte', () => {
    expect(isNewer('bientôt', '9.99.1')).toBe(false);
    expect(isNewer('10.0.0-beta', '9.99.1')).toBe(false);
    expect(isNewer('10.0.0', '')).toBe(false);
  });
});

describe('réponse de GitHub', () => {
  it('chaque téléphone reçoit son fichier', () => {
    const r = parseRelease(release('10.0.0'))!;
    expect(updateNotice(r, '9.99.1', 'android')!.href).toMatch(/\.apk$/);
    const ios = updateNotice(r, '9.99.1', 'ios')!;
    expect(ios.href).toMatch(/\.ipa$/);
    expect(ios.detail).toContain('AltStore');
    expect(ios.title).toBe('Kinetic 10.0.0 est disponible');
  });

  it('fichier hébergé ailleurs ou absent : rien n’est proposé', () => {
    for (const base of [
      'https://exemple.test/',
      'https://github.com/autre/Kinetic/releases/download/',
      'http://github.com/LamaJoker/Kinetic/releases/download/',
    ]) {
      expect(updateNotice(parseRelease(release('10.0.0', base))!, '9.99.1', 'android')).toBeNull();
    }
    const none = parseRelease({ tag_name: 'v10.0.0', assets: [] })!;
    expect(updateNotice(none, '9.99.1', 'ios')).toBeNull();
  });

  it('forme inattendue : ignorée', () => {
    for (const raw of [null, {}, [], 'x', { tag_name: 3 }, { message: 'rate limit' }])
      expect(parseRelease(raw)).toBeNull();
    expect(parseRelease({ tag_name: 'v1.2.3', assets: [null, {}] })).toMatchObject({ apk: '' });
  });
});

describe('vérification', () => {
  const kept = new Map<string, string>();
  const fetchMock = vi.fn();
  const native = (platform: string) =>
    vi.stubGlobal('window', {
      Capacitor: { isNativePlatform: () => platform !== 'web', getPlatform: () => platform },
    });
  const answer = (version: string) =>
    fetchMock.mockResolvedValue({ ok: true, json: async () => release(version) });

  beforeEach(() => {
    kept.clear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
    native('android');
    answer('10.0.0');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('site web : aucune requête', async () => {
    native('web');
    expect(await checkAppUpdate('9.99.1', NOW)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('une requête par jour au plus, l’avertissement reste affiché entre-temps', async () => {
    expect(await checkAppUpdate('9.99.1', NOW)).not.toBeNull();
    expect(await checkAppUpdate('9.99.1', NOW + DAY - 1)).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await checkAppUpdate('9.99.1', NOW + DAY);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('version installée : l’avertissement disparaît aussitôt, sans requête', async () => {
    await checkAppUpdate('9.99.1', NOW);
    expect(await checkAppUpdate('10.0.0', NOW + 1000)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('« Plus tard » : 3 jours, ou jusqu’à la version suivante', async () => {
    await checkAppUpdate('9.99.1', NOW);
    snoozeAppUpdate(NOW);
    expect(await checkAppUpdate('9.99.1', NOW + 2 * DAY)).toBeNull();
    expect(await checkAppUpdate('9.99.1', NOW + 3 * DAY)).not.toBeNull();
    snoozeAppUpdate(NOW + 3 * DAY);
    answer('10.0.1');
    expect((await checkAppUpdate('9.99.1', NOW + 4 * DAY))!.title).toContain('10.0.1');
  });

  it('hors ligne ou refus : silence, puis nouvel essai à la visite suivante', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await checkAppUpdate('9.99.1', NOW)).toBeNull();
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    expect(await checkAppUpdate('9.99.1', NOW + 1000)).toBeNull();
    expect(await checkAppUpdate('9.99.1', NOW + 2000)).not.toBeNull();
  });

  it('mémoire abîmée ou horloge reculée : redemande', async () => {
    kept.set(STORAGE_KEYS.APP_UPDATE, '{"at":1,"latest":{}}');
    expect(await checkAppUpdate('9.99.1', NOW)).not.toBeNull();
    await checkAppUpdate('9.99.1', NOW - 5 * DAY);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
