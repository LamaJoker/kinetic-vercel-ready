import { describe, it, expect } from 'vitest';
import {
  DEEP_LINK_PREFIX,
  createDeepLinkGate,
  deepLinkRoute,
  firstLaunchUrl,
  maskHealthLink,
  parseDeepLink,
  shortcutUrl,
} from '../../apps/web/src/lib/deep-link.js';
import { SHORTCUTS, waterShortcutMessage } from '../../apps/web/src/lib/shortcut-list.js';

describe('parseDeepLink', () => {
  it('ouvre une page simple sans action', () => {
    expect(parseDeepLink('com.lamajoker.kinetic://open/vitalite')).toEqual({
      route: '/vitalite',
      action: null,
    });
  });

  it('reconnaît les actions des raccourcis', () => {
    expect(parseDeepLink(shortcutUrl('seance-du-jour'))).toEqual({
      route: '/seances',
      action: 'start-today',
    });
    expect(parseDeepLink(shortcutUrl('pesee'))).toEqual({
      route: '/bodyweight',
      action: 'log-weight',
    });
    expect(parseDeepLink(shortcutUrl('eau'))).toEqual({ route: '/', action: 'add-water' });
    expect(parseDeepLink(shortcutUrl('checkin'))).toEqual({ route: '/', action: 'checkin' });
    expect(parseDeepLink(shortcutUrl('minuteurs'))).toEqual({
      route: '/minuteurs',
      action: null,
    });
  });

  it('ignore les paramètres et le fragment', () => {
    expect(parseDeepLink('com.lamajoker.kinetic://open/eau?source=siri#x')).toEqual({
      route: '/',
      action: 'add-water',
    });
  });

  it('ne confond pas une page avec une propriété héritée', () => {
    expect(parseDeepLink('com.lamajoker.kinetic://open/constructor')).toEqual({
      route: '/constructor',
      action: null,
    });
  });

  it("renvoie l'accueil sans action pour une page invalide", () => {
    expect(parseDeepLink('com.lamajoker.kinetic://open/../eau')).toEqual({
      route: '/',
      action: null,
    });
    expect(parseDeepLink('com.lamajoker.kinetic://open/EAU')).toEqual({ route: '/', action: null });
  });

  it('ignore le retour de connexion et les liens externes', () => {
    expect(parseDeepLink('com.lamajoker.kinetic://auth-callback#access_token=x')).toBeNull();
    expect(parseDeepLink('https://example.com/open/eau')).toBeNull();
  });

  it('deepLinkRoute donne la page du raccourci', () => {
    expect(deepLinkRoute(shortcutUrl('pesee'))).toBe('/bodyweight');
    expect(deepLinkRoute('https://example.com')).toBeNull();
  });
});

describe('SHORTCUTS', () => {
  it('a des liens uniques et valides', () => {
    const slugs = SHORTCUTS.map((s) => s.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of SHORTCUTS) {
      expect(shortcutUrl(s.slug).startsWith(DEEP_LINK_PREFIX)).toBe(true);
      expect(s.url).toBe(shortcutUrl(s.slug));
      expect(parseDeepLink(s.url)).toEqual({ route: s.route, action: s.action });
      expect(s.title.length).toBeGreaterThan(0);
    }
  });

  it('couvre les raccourcis natifs (Android shortcuts.xml, Info.plist iOS)', () => {
    expect(SHORTCUTS.map((s) => s.slug)).toEqual(
      expect.arrayContaining(['seance-du-jour', 'pesee', 'eau', 'checkin', 'minuteurs']),
    );
  });
});

describe('createDeepLinkGate', () => {
  it('ne traite pas deux fois le même lien coup sur coup', () => {
    let t = 1000;
    const gate = createDeepLinkGate(3000, () => t);
    expect(gate('a')).toBe(true);
    t += 500;
    expect(gate('a')).toBe(false);
    expect(gate('b')).toBe(true);
    t += 100;
    expect(gate('a')).toBe(true);
  });

  it('accepte à nouveau le même lien après le délai', () => {
    let t = 0;
    const gate = createDeepLinkGate(3000, () => t);
    expect(gate('a')).toBe(true);
    t = 3000;
    expect(gate('a')).toBe(true);
  });
});

describe('firstLaunchUrl', () => {
  const memory = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
  };

  it('ne rejoue pas le lien de lancement après un rechargement', () => {
    const m = memory();
    expect(firstLaunchUrl(shortcutUrl('eau'), m)).toBe(true);
    expect(firstLaunchUrl(shortcutUrl('eau'), m)).toBe(false);
    expect(firstLaunchUrl(shortcutUrl('pesee'), m)).toBe(true);
  });

  it('lien de Santé : seule sa forme masquée est gardée, jamais ses données', () => {
    const stored = new Map<string, string>();
    const m = {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
    };
    const url = 'com.lamajoker.kinetic://open/sante?n=x&result=poids%3D2026-12-07_80';
    expect(firstLaunchUrl(url, m)).toBe(true);
    expect([...stored.values()].join()).not.toMatch(/poids|result|2026|80/);
    expect([...stored.values()]).toEqual([`open/sante (${url.length} car.)`]);
    expect(firstLaunchUrl(url, m)).toBe(false); // rechargement : pas rejoué
  });

  it('traite le lien sans mémoire de session', () => {
    expect(firstLaunchUrl('x', null)).toBe(true);
    const broken = {
      getItem: () => {
        throw new Error('bloqué');
      },
      setItem: () => undefined,
    };
    expect(firstLaunchUrl('x', broken)).toBe(true);
  });
});

describe('waterShortcutMessage', () => {
  it("indique l'avancement", () => {
    expect(waterShortcutMessage('250 ml', '1,25 L', '2 L', false)).toBe(
      'Verre ajouté (250 ml) : 1,25 L sur 2 L aujourd’hui.',
    );
  });

  it("célèbre l'objectif atteint", () => {
    expect(waterShortcutMessage('250 ml', '2 L', '2 L', true)).toBe(
      'Verre ajouté (250 ml) : objectif atteint, 2 L aujourd’hui.',
    );
  });
});

describe('parseDeepLink : invitation d’un ami', () => {
  it('ouvre la page Amis avec le code', () => {
    expect(parseDeepLink('com.lamajoker.kinetic://amis?invite=abcd-2345')).toEqual({
      route: '/amis?invite=ABCD2345',
      action: null,
    });
    expect(parseDeepLink('com.lamajoker.kinetic://amis/?code=ABCD2345&x=1')).toEqual({
      route: '/amis?invite=ABCD2345',
      action: null,
    });
  });

  it('lien du site ouvert par l’app installée (Android) : même page, même code', () => {
    for (const url of [
      'https://k.app/amis?invite=abcd-2345',
      'https://k.app/amis/?utm_source=x&invite=ABCD2345#a',
    ])
      expect(parseDeepLink(url), url).toEqual({ route: '/amis?invite=ABCD2345', action: null });
    expect(parseDeepLink('https://k.app/amis')).toEqual({ route: '/amis', action: null });
    // Android ne donne à l'app que les adresses du manifeste ; le reste du site n'est pas à elle.
    for (const url of [
      'https://k.app/',
      'https://k.app/ami?id=x',
      'https://k.app/seances',
      'https://k.app/auth-callback?code=abc',
      'https://k.app/x/amis?invite=ABCD2345',
    ])
      expect(parseDeepLink(url), url).toBeNull();
  });

  it('ignore un code invalide ou un paramètre piégé', () => {
    expect(parseDeepLink('com.lamajoker.kinetic://amis')).toEqual({ route: '/amis', action: null });
    expect(parseDeepLink('com.lamajoker.kinetic://amis?invite=<script>')).toEqual({
      route: '/amis',
      action: null,
    });
    expect(parseDeepLink('com.lamajoker.kinetic://amis?invite=ABCD2345%2F..')).toEqual({
      route: '/amis',
      action: null,
    });
    expect(parseDeepLink('com.lamajoker.kinetic://amisx?invite=ABCD2345')).toBeNull();
  });
});

describe('retours d’Apple Santé (app Raccourcis)', () => {
  it('open/sante?d=… → import Santé, sans changer de page, lien gardé', () => {
    const url = 'com.lamajoker.kinetic://open/sante?d=v%3D1%0Apas%3D2026-12-07_9000';
    expect(parseDeepLink(url)).toEqual({ route: '', action: 'health', url });
  });

  it('open/sante-pesee, sante-erreur, sante-annule : lien gardé (jeton vérifié ensuite)', () => {
    for (const slug of ['sante-pesee', 'sante-erreur', 'sante-annule']) {
      const url = `com.lamajoker.kinetic://open/${slug}?n=abc`;
      expect(parseDeepLink(url)).toEqual({ route: '', action: 'health', url });
    }
  });

  it('les autres liens ne gardent pas l’URL', () => {
    expect(parseDeepLink('com.lamajoker.kinetic://open/eau?source=siri')).toEqual({
      route: '/',
      action: 'add-water',
    });
    expect(parseDeepLink('com.lamajoker.kinetic://open/santex?d=1')).toEqual({
      route: '/santex',
      action: null,
    });
  });

  it('journal de debug : le contenu du lien Santé est masqué', () => {
    const url = `com.lamajoker.kinetic://open/sante?d=${'x'.repeat(500)}`;
    expect(maskHealthLink(url)).toBe(`open/sante (${url.length} car.)`);
    expect(maskHealthLink('com.lamajoker.kinetic://open/sante-pesee?ok=1')).toBe(
      'open/sante (45 car.)',
    );
    expect(maskHealthLink('com.lamajoker.kinetic://open/eau')).toBeNull();
  });
});
