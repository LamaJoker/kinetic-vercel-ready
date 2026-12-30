import { describe, expect, it } from 'vitest';
import {
  PRESET_SPLITS,
  chosenName,
  filterByTemplate,
  frenchSessionName,
  parseHistoryPrefs,
  sessionType,
  sessionTypeName,
  templateFacets,
  templateIndex,
  withFrenchNames,
} from '@kinetic/core';

/** Tous les noms que l'app a donnés en anglais, au fil des versions (seed, découpages). */
const WAS: readonly (readonly [string, string])[] = [
  ['Push A', 'Poussée A'],
  ['Push B', 'Poussée B'],
  ['Pull A', 'Tirage A'],
  ['Pull B', 'Tirage B'],
  ['Legs A', 'Jambes A'],
  ['Legs B', 'Jambes B'],
  ['Upper A', 'Haut du corps A'],
  ['Full Body', 'Tout le corps'],
  ['Full Body A', 'Tout le corps A'],
  ['Full Body B', 'Tout le corps B'],
  ['Full Body C', 'Tout le corps C'],
  ['Push Pull Legs', 'Poussée\u00a0/ Tirage\u00a0/ Jambes'],
  ['Push Pull Legs — 4 jours', 'Poussée\u00a0/ Tirage\u00a0/ Jambes — 4 jours'],
  ['Bro Split', 'Un muscle par jour'],
];

describe('noms donnés par l’app', () => {
  it.each(WAS)('%s → %s', (was, now) => {
    expect(frenchSessionName(was)).toBe(now);
    expect(frenchSessionName(now)).toBe(now);
  });

  it('un nom tapé par quelqu’un reste le sien, même proche', () => {
    for (const name of [
      'Push',
      'push a',
      'PUSH A',
      'Push C',
      'Push pecs',
      'Push A lourd',
      'Mon Push A',
      'Legs',
      'Legs C',
      'Upper B',
      'Upper',
      'Full Body D',
      'Full Body maison',
      'Full body',
      'Bro Split 2',
      'Push Pull Legs maison',
      'Pull-up A',
      '',
    ])
      expect(frenchSessionName(name)).toBe(name);
  });

  it('copie, modèle reçu, séance refaite : ce que l’app ajoute au nom ne le change pas', () => {
    expect(
      [
        'Push A (copie)',
        'Legs B (copie) (copie)',
        'Full Body (partagé)',
        'Pull B (partagé 2)',
        'Upper A (reprise)',
        'Push A (lourd)',
        'Push pecs (copie)',
      ].map(frenchSessionName),
    ).toEqual([
      'Poussée A (copie)',
      'Jambes B (copie) (copie)',
      'Tout le corps (partagé)',
      'Tirage B (partagé 2)',
      'Haut du corps A (reprise)',
      'Push A (lourd)',
      'Push pecs (copie)',
    ]);
  });

  it('ancien nom tapé exprès : retenu comme un choix', () => {
    expect(chosenName('Push A')).toEqual({ name: 'Push A', nameChosen: true });
    expect(chosenName('Push A (copie)')).toEqual({ name: 'Push A (copie)', nameChosen: true });
    expect(chosenName('Poussée A')).toEqual({ name: 'Poussée A' });
    expect(chosenName('Push pecs')).toEqual({ name: 'Push pecs' });
  });

  it('les découpages n’ont plus de nom anglais, ni pour eux ni pour leurs séances', () => {
    const names = Object.values(PRESET_SPLITS).flatMap((p) => [
      p.name,
      ...p.schedule.map((d) => d.focus),
    ]);
    expect(names).toEqual(names.map(frenchSessionName));
    expect(names.join(' ')).not.toMatch(/push|pull|legs|body|split|upper|lower/i);
  });

  it('programme enregistré avant la 10.22 : en français, le reste intact', () => {
    const stored = {
      id: 'p',
      name: 'Push Pull Legs',
      createdAt: '2026-11-01',
      schedule: [
        { dayOfWeek: 1, focus: 'Push A', restDay: false },
        { dayOfWeek: 0, focus: 'Repos', restDay: true },
      ],
    };
    const before = JSON.stringify(stored);
    expect(withFrenchNames(stored)).toEqual({
      id: 'p',
      name: 'Poussée\u00a0/ Tirage\u00a0/ Jambes',
      createdAt: '2026-11-01',
      schedule: [
        { dayOfWeek: 1, focus: 'Poussée A', restDay: false },
        { dayOfWeek: 0, focus: 'Repos', restDay: true },
      ],
    });
    // Ce qui est enregistré n'est pas modifié ; un programme incomplet ne fait rien casser.
    expect(JSON.stringify(stored)).toBe(before);
    const partial: { id: string; name?: string } = { id: 'x' };
    expect(withFrenchNames(partial)).toEqual({ id: 'x' });
  });
});

describe('historique : ancien et nouveau nom, une seule séance', () => {
  const s = (id: string, day: number, name: string, templateId?: string) => ({
    id,
    name,
    startedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00`,
    ...(templateId ? { templateId } : {}),
  });

  it('le modèle porte le nouveau nom : les séances de l’ancien lui restent rattachées', () => {
    const templates = [
      { id: 'tpl-push-a', name: 'Poussée A' },
      { id: 'tpl-fullbody-a', name: 'Tout le corps' },
    ];
    const index = templateIndex(templates);
    // Par le modèle (même renommée), ou par le nom quand la séance n'en a pas (import, reprise).
    for (const old of [
      s('1', 1, 'Push A', 'tpl-push-a'),
      s('2', 2, 'Push A'),
      s('3', 3, 'push a (reprise)'),
      s('4', 4, 'Poussée A'),
    ])
      expect(sessionType(old, index), old.name).toEqual({
        key: 't:tpl-push-a',
        label: 'Poussée A',
      });
    expect(sessionType(s('5', 5, 'Full Body'), index).key).toBe('t:tpl-fullbody-a');
    // Une autre séance du même mot n'est pas emportée.
    expect(sessionType(s('6', 6, 'Push B'), index).key).toBe('n:push b');
    expect(sessionType(s('7', 7, 'Push'), index).key).toBe('n:push');
    expect(sessionType(s('8', 8, 'Full Body B'), index).key).toBe('n:full body b');
  });

  it('modèle supprimé, séance générée : un seul filtre, au nom de la plus récente', () => {
    const sessions = [
      s('1', 1, 'Pull B', 'parti'),
      s('2', 8, 'Tirage B', 'parti'),
      s('3', 2, 'Push · Force'),
      s('4', 9, 'Poussée · Force'),
      s('5', 3, 'Full body · Endurance'),
      s('6', 4, 'Tout le corps · Endurance'),
      s('7', 5, 'Legs A', 'parti'),
      s('8', 6, 'Jambes A', 'parti'),
      s('9', 7, 'Upper A', 'parti'),
      s('10', 10, 'Haut du corps A', 'parti'),
    ];
    expect(templateFacets(sessions, []).map((f) => [f.label, f.count])).toEqual([
      ['Haut du corps A', 2],
      ['Poussée · Force', 2],
      ['Tirage B', 2],
      ['Jambes A', 2],
      ['Tout le corps · Endurance', 2],
    ]);
    // Un filtre enregistré sur l'appareil avant la mise à jour montre toujours ses séances.
    const { filter } = parseHistoryPrefs('{"filter":"n:pull b","group":"month"}');
    expect(filterByTemplate(sessions, [], filter).map((x) => x.id)).toEqual(['1', '2']);
    expect(filterByTemplate(sessions, [], 'n:jambes a').map((x) => x.id)).toEqual(['7', '8']);
  });

  it('un modèle à soi nommé comme l’app garde ses séances', () => {
    const index = templateIndex([
      { id: 'tpl-pull-a', name: 'Tirage A' },
      { id: 'mien', name: 'Pull A' },
    ]);
    expect(sessionType(s('1', 1, 'Pull A'), index).key).toBe('t:mien');
    expect(sessionType(s('2', 2, 'Tirage A'), index).key).toBe('t:tpl-pull-a');
  });

  it('les noms qui ne viennent pas de l’app ne sont jamais réunis', () => {
    for (const name of ['poussée', 'poussée pecs', 'tirage vertical', 'legs', 'upper b', 'push c'])
      expect(sessionTypeName(name)).toBe(name);
    expect(sessionTypeName('tirage a (partagé 2)')).toBe('pull a (partagé 2)');
  });
});
