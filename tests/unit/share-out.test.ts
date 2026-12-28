/**
 * Envoyer une séance ou un profil. Avant la 10.15.1, l'app installée envoyait l'adresse de sa
 * propre page (« https://localhost/… »), qui n'ouvre rien chez la personne qui la reçoit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let native = false;
const notify = vi.fn();
const nativeShare = vi.fn(async () => undefined);
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<typeof import('@capacitor/core')>()),
  Capacitor: { isNativePlatform: () => native, getPlatform: () => (native ? 'android' : 'web') },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: nativeShare } }));
vi.mock('@kinetic/adapters-web', () => ({
  isNativeApp: () => native,
  isPublicHttpsUrl: (u: string) => /^https:\/\/(?!localhost)/.test(u),
}));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify }));

const SITE = 'https://kinetic.example';
const send = async (site: string, origin: string) => {
  vi.stubEnv('VITE_PUBLIC_SITE_URL', site);
  vi.stubGlobal('window', { location: { origin } });
  vi.resetModules();
  const { sendShare } = await import('../../apps/web/src/lib/share-out');
  return sendShare('import', 'v1.abc', 'Séance Kinetic : Push', 'Ma séance');
};
const browser = (nav: object) => vi.stubGlobal('navigator', nav);

beforeEach(() => {
  native = false;
  notify.mockClear();
  nativeShare.mockClear();
  nativeShare.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('sendShare', () => {
  it('app installée : feuille du téléphone, avec l’adresse du site', async () => {
    native = true;
    browser({});
    expect(await send(SITE, 'https://localhost')).toBe('');
    expect(nativeShare).toHaveBeenCalledWith(
      expect.objectContaining({ url: `${SITE}/partage#import=v1.abc`, text: 'Ma séance' }),
    );
    expect(notify).not.toHaveBeenCalled();
  });

  it('app installée sans site connu : lien de l’app, jamais « localhost »', async () => {
    native = true;
    browser({});
    await send('', 'https://localhost');
    expect(nativeShare).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'com.lamajoker.kinetic://open/seances?import=v1.abc' }),
    );
  });

  it('site : feuille du navigateur ; fermée sans choisir, rien n’est copié', async () => {
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn(async () => undefined);
    browser({ share, clipboard: { writeText } });
    await send('', SITE);
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: `${SITE}/partage#import=v1.abc` }),
    );
    share.mockRejectedValueOnce(Object.assign(new Error('stop'), { name: 'AbortError' }));
    expect(await send('', SITE)).toBe('');
    expect(writeText).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('ordinateur : lien copié, et on le dit', async () => {
    const writeText = vi.fn(async () => undefined);
    browser({ clipboard: { writeText } });
    expect(await send('', SITE)).toBe('');
    expect(writeText).toHaveBeenCalledWith(`${SITE}/partage#import=v1.abc`);
    expect(notify).toHaveBeenCalledWith('success', expect.stringContaining('Lien copié'));
  });

  it('ni partage ni copie : le lien est rendu, pour l’afficher', async () => {
    browser({});
    expect(await send('', SITE)).toBe(`${SITE}/partage#import=v1.abc`);
    expect(notify).toHaveBeenCalledWith('error', expect.any(String));
  });
});
