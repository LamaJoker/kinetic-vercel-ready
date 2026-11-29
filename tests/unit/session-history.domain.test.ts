import { describe, it, expect } from 'vitest';
import {
  HISTORY_ALL,
  HISTORY_FREE,
  filterByTemplate,
  groupByMonth,
  groupByTemplate,
  newestFirst,
  parseHistoryPrefs,
  sessionType,
  takeFromGroups,
  templateFacets,
  templateIndex,
} from '@kinetic/core';

const templates = [
  { id: 'push', name: 'Push A' },
  { id: 'pull', name: 'Pull A' },
  { id: 'legs', name: 'Jambes B' },
];

const s = (id: string, startedAt: string, name: string, templateId?: string) => ({
  id,
  name,
  startedAt,
  ...(templateId ? { templateId } : {}),
});

const sessions = [
  s('a', '2026-09-30T10:00:00', 'Push A', 'push'),
  s('b', '2026-10-02T10:00:00', 'Pull A', 'pull'),
  s('c', '2026-10-05T10:00:00', 'Push A (reprise)'), // ancienne reprise sans modèle
  s('d', '2026-11-01T10:00:00', 'Séance libre (sam. 1 nov.)'),
  s('e', '2026-11-03T10:00:00', 'Push · Force'), // générée
  s('f', '2026-11-10T10:00:00', 'Mon push', 'push'), // renommée
  s('g', '2026-11-12T10:00:00', 'Haut ancien', 'deleted'), // modèle supprimé
  s('h', '2026-11-14T10:00:00', 'Pull A', 'pull'),
];

describe('historique : type de séance', () => {
  const index = templateIndex(templates);

  it('modèle existant, même renommée', () => {
    expect(sessionType(sessions[5]!, index)).toEqual({ key: 't:push', label: 'Push A' });
  });

  it('sans modèle : nom d’un modèle (reprise), libre, générée, modèle supprimé', () => {
    expect(sessionType(sessions[2]!, index)).toEqual({ key: 't:push', label: 'Push A' });
    expect(sessionType(sessions[3]!, index)).toEqual({ key: HISTORY_FREE, label: 'Libre' });
    expect(sessionType(s('x', '', '  '), index).key).toBe(HISTORY_FREE);
    expect(sessionType(sessions[4]!, index)).toEqual({
      key: 'n:push · force',
      label: 'Push · Force',
    });
    expect(sessionType(sessions[6]!, index)).toEqual({
      key: 'n:haut ancien',
      label: 'Haut ancien',
    });
  });

  it('modèles homonymes : le premier gagne pour les séances sans modèle', () => {
    const i = templateIndex([
      { id: 'one', name: 'Full' },
      { id: 'two', name: 'full (copie)' },
      { id: 'empty', name: '' },
    ]);
    expect(sessionType(s('x', '', 'FULL'), i).key).toBe('t:one');
    expect(sessionType(s('y', '', 'Full', 'two'), i)).toEqual({
      key: 't:two',
      label: 'full (copie)',
    });
  });
});

describe('historique : filtres et sections', () => {
  it('tri du plus récent au plus ancien, sans modifier l’entrée', () => {
    const input = [sessions[1]!, sessions[0]!, sessions[7]!, s('z', '2026-10-02T10:00:00', 'Z')];
    expect(newestFirst(input).map((x) => x.id)).toEqual(['h', 'b', 'z', 'a']);
    expect(input[0]!.id).toBe('b');
  });

  it('filtres : par fréquence, puis le plus récent, « Libre » en dernier', () => {
    const facets = templateFacets(
      [...sessions, s('i', '2026-11-20T10:00:00', 'Séance libre')],
      templates,
    );
    expect(facets.map((f) => [f.key, f.label, f.count, f.lastAt.slice(0, 10)])).toEqual([
      ['t:push', 'Push A', 3, '2026-11-10'],
      ['t:pull', 'Pull A', 2, '2026-11-14'],
      ['n:haut ancien', 'Haut ancien', 1, '2026-11-12'],
      ['n:push · force', 'Push · Force', 1, '2026-11-03'],
      [HISTORY_FREE, 'Libre', 2, '2026-11-20'],
    ]);
    expect(templateFacets([], templates)).toEqual([]);
  });

  it('filtre par type (ordre conservé) ; « all » : tout', () => {
    expect(filterByTemplate(sessions, templates, 't:push').map((x) => x.id)).toEqual([
      'a',
      'c',
      'f',
    ]);
    expect(filterByTemplate(sessions, templates, HISTORY_FREE).map((x) => x.id)).toEqual(['d']);
    expect(filterByTemplate(sessions, templates, 'inconnu')).toEqual([]);
    const all = filterByTemplate(sessions, templates, HISTORY_ALL);
    expect(all).toEqual(sessions);
    expect(all).not.toBe(sessions);
  });

  it('sections par modèle : séances du plus récent au plus ancien', () => {
    const groups = groupByTemplate(sessions, templates);
    expect(groups[0]).toMatchObject({ key: 't:push', count: 3, lastAt: '2026-11-10T10:00:00' });
    expect(groups[0]!.sessions.map((x) => x.id)).toEqual(['f', 'c', 'a']);
    expect(groups.at(-1)!.key).toBe(HISTORY_FREE);
  });

  it('sections par mois : « Novembre 2026 », du plus récent au plus ancien', () => {
    const groups = groupByMonth(sessions);
    expect(groups.map((g) => [g.key, g.label, g.count])).toEqual([
      ['2026-11', 'Novembre 2026', 5],
      ['2026-10', 'Octobre 2026', 2],
      ['2026-09', 'Septembre 2026', 1],
    ]);
    expect(groups[0]!.sessions.map((x) => x.id)).toEqual(['h', 'g', 'f', 'e', 'd']);
    expect(groups[0]!.lastAt).toBe('2026-11-14T10:00:00');
    expect(groupByMonth([s('x', 'pas une date', 'X')])).toEqual([
      expect.objectContaining({ key: 'unknown', label: 'Date inconnue', count: 1 }),
    ]);
  });

  it('rendu progressif : sections tronquées, nombres conservés', () => {
    const groups = groupByMonth(sessions);
    const first = takeFromGroups(groups, 6);
    expect(first.map((g) => [g.key, g.count, g.sessions.length])).toEqual([
      ['2026-11', 5, 5],
      ['2026-10', 2, 1],
    ]);
    expect(first[0]).toBe(groups[0]); // section entière : même objet
    expect(takeFromGroups(groups, 100)).toEqual(groups);
    expect(takeFromGroups(groups, 0)).toEqual([]);
    expect(takeFromGroups(groups, -3)).toEqual([]);
  });
});

describe('historique : choix mémorisés', () => {
  it('lit filtre et regroupement, valeurs invalides → par défaut', () => {
    expect(parseHistoryPrefs('{"filter":"t:push","group":"template"}')).toEqual({
      filter: 't:push',
      group: 'template',
    });
    for (const raw of [
      null,
      undefined,
      '',
      '{',
      '42',
      '{"filter":3,"group":"x"}',
      '{"filter":""}',
    ]) {
      expect(parseHistoryPrefs(raw)).toEqual({ filter: HISTORY_ALL, group: 'date' });
    }
    expect(parseHistoryPrefs(JSON.stringify({ filter: 'x'.repeat(500) })).filter).toHaveLength(200);
  });
});
