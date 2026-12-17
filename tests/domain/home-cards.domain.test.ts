/**
 * Cartes facultatives de l'accueil (« Personnaliser l'accueil ») : lecture tolérante de la
 * préférence, bascule, attribut CSS et libellé.
 */
import { describe, expect, it } from 'vitest';
import {
  HOME_CARDS,
  hiddenHomeCardsAttr,
  hiddenHomeCardsLabel,
  parseHiddenHomeCards,
  toggleHiddenHomeCard,
} from '../../packages/core/src/index';

describe('HOME_CARDS', () => {
  it('ids uniques, titres et indications renseignés', () => {
    const ids = HOME_CARDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of HOME_CARDS) {
      expect(c.title.length).toBeGreaterThan(2);
      expect(c.hint.length).toBeGreaterThan(5);
    }
  });

  it('le cœur de l’accueil n’est pas masquable', () => {
    const titles = HOME_CARDS.map((c) => c.title.toLowerCase()).join(' ');
    for (const core of ['séance du jour', 'forme du jour', 'cette semaine', 'raccourcis']) {
      expect(titles).not.toContain(core);
    }
  });
});

describe('parseHiddenHomeCards', () => {
  it('rien de stocké ou valeur illisible : tout est affiché', () => {
    expect(parseHiddenHomeCards(null)).toEqual([]);
    expect(parseHiddenHomeCards('')).toEqual([]);
    expect(parseHiddenHomeCards('{oops')).toEqual([]);
    expect(parseHiddenHomeCards('{"water":true}')).toEqual([]);
  });

  it('ids inconnus ou en double ignorés, ordre de l’accueil', () => {
    expect(parseHiddenHomeCards('["strength","zzz","water",3,"water"]')).toEqual([
      'water',
      'strength',
    ]);
  });

  it('« goals » (Objectifs semaine, réunie à « Cette semaine » en v9.51.0) : ancien choix ignoré', () => {
    expect(parseHiddenHomeCards('["goals","water"]')).toEqual(['water']);
  });
});

describe('toggleHiddenHomeCard', () => {
  it('masque puis réaffiche', () => {
    const hidden = toggleHiddenHomeCard([], 'muscles');
    expect(hidden).toEqual(['muscles']);
    expect(toggleHiddenHomeCard(hidden, 'water')).toEqual(['water', 'muscles']);
    expect(toggleHiddenHomeCard(hidden, 'muscles')).toEqual([]);
  });

  it('id inconnu : liste inchangée', () => {
    expect(toggleHiddenHomeCard(['water'], 'seance-du-jour')).toEqual(['water']);
  });
});

describe('attribut et libellé', () => {
  it('attribut CSS : ids séparés par des espaces', () => {
    expect(hiddenHomeCardsAttr([])).toBe('');
    expect(hiddenHomeCardsAttr(['strength', 'water'])).toBe('water strength');
  });

  it('libellé', () => {
    expect(hiddenHomeCardsLabel([])).toBe('Toutes les cartes affichées');
    expect(hiddenHomeCardsLabel(['water'])).toBe('1 carte masquée');
    expect(hiddenHomeCardsLabel(['water', 'strength'])).toBe('2 cartes masquées');
  });
});
