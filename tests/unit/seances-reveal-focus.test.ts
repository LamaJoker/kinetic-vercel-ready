import { describe, it, expect } from 'vitest';
import { _userMovedOn } from '../../apps/web/src/pages/seances/shared';

const el = (tag: string) => ({ tagName: tag }) as unknown as Element;

describe('_userMovedOn (séance démarrée : ne pas voler le focus)', () => {
  const start = el('BUTTON');
  it('focus inchangé, ou retombé sur la page (bouton retiré) : on ramène l’écran', () => {
    expect(_userMovedOn(start, start, false)).toBe(false);
    expect(_userMovedOn(start, el('BODY'), false)).toBe(false);
    expect(_userMovedOn(start, null, false)).toBe(false);
    // Focus posé par le routeur sur la page affichée (accueil → « Commencer la séance »).
    const outlet = { tagName: 'MAIN', id: 'app-outlet' } as unknown as Element;
    expect(_userMovedOn(el('BODY'), outlet, false)).toBe(false);
  });
  it('l’utilisateur a touché autre chose entre-temps : on ne touche à rien', () => {
    expect(_userMovedOn(start, el('BUTTON'), false)).toBe(true);
    expect(_userMovedOn(start, el('INPUT'), false)).toBe(true);
  });
  it('feuille ouverte : on ne touche à rien', () => {
    expect(_userMovedOn(start, start, true)).toBe(true);
  });
});
