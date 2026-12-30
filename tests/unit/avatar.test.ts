/**
 * Tests de lib/avatar : texte de l'avatar (initiale locale, initiales du
 * compte, ou silhouette quand rien n'est connu).
 */
import { describe, expect, it } from 'vitest';
import {
  accountInitials,
  asAvatarPhoto,
  avatarText,
  firstInitial,
} from '../../apps/web/src/lib/avatar.js';

describe('asAvatarPhoto', () => {
  const src = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  const at = '2026-12-30T08:00:00.000Z';

  it('garde une photo telle qu’elle a été enregistrée, montrée aux amis seulement si demandé', () => {
    expect(asAvatarPhoto({ src, at, shared: true })).toEqual({ src, at, shared: true });
    expect(asAvatarPhoto({ src, at })).toEqual({ src, at, shared: false });
    expect(asAvatarPhoto({ src, at, shared: 'oui' })?.shared).toBe(false);
  });

  it('garde un retrait : les autres appareils doivent le savoir', () => {
    expect(asAvatarPhoto({ src: '', at, shared: false })).toEqual({ src: '', at, shared: false });
  });

  it('refuse tout ce qui n’est pas un JPEG intégré (sauvegarde modifiée, donnée abîmée)', () => {
    for (const bad of [
      'https://exemple.fr/moi.jpg',
      'javascript:alert(1)',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'data:text/html;base64,PHA+',
      `${src}" onerror="alert(1)`,
      `${src}\n`,
      'data:image/jpeg;base64,',
      42,
      null,
      undefined,
    ])
      expect(asAvatarPhoto({ src: bad, at }), String(bad)).toBeNull();
    for (const bad of [null, undefined, 'photo', 12, [], {}, { src }])
      expect(asAvatarPhoto(bad)).toBeNull();
  });
});

describe('firstInitial', () => {
  it('returns the uppercase first letter, accents included', () => {
    expect(firstInitial('élodie')).toBe('É');
    expect(firstInitial('  marc ')).toBe('M');
  });

  it('keeps a whole emoji (surrogate pair)', () => {
    expect(firstInitial('💪 Max')).toBe('💪');
  });

  it('returns an empty string for empty or missing names', () => {
    expect(firstInitial('')).toBe('');
    expect(firstInitial('   ')).toBe('');
    expect(firstInitial(null)).toBe('');
    expect(firstInitial(undefined)).toBe('');
  });
});

describe('accountInitials', () => {
  it('uses the full name, two letters max', () => {
    expect(accountInitials({ id: 'u', email: null, full_name: 'Alice Bob Charlie' })).toBe('AB');
  });

  it('falls back to the e-mail', () => {
    expect(accountInitials({ id: 'u', email: 'bob@test.com', full_name: null })).toBe('BT');
  });

  it('returns an empty string without user data', () => {
    expect(accountInitials(null)).toBe('');
    expect(accountInitials({ id: 'u', email: null, full_name: '  ' })).toBe('');
  });
});

describe('avatarText', () => {
  const alice = { id: 'u1', email: 'alice@x.fr', full_name: 'Alice Martin' };
  const guest = { id: 'guest', email: null, full_name: 'Invité' };

  it('prefers the local profile name initial', () => {
    expect(avatarText('Zoé', alice)).toBe('Z');
    expect(avatarText('Zoé', guest)).toBe('Z');
    expect(avatarText('Zoé', null)).toBe('Z');
  });

  it('uses the account initials when signed in without a local name', () => {
    expect(avatarText('', alice)).toBe('AM');
  });

  it('returns an empty string (person icon) for guests and signed-out users', () => {
    expect(avatarText('', guest)).toBe('');
    expect(avatarText(undefined, null)).toBe('');
  });
});
