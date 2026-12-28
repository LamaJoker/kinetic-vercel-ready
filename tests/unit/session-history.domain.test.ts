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
  sessionTypeMap,
  exerciseSessionFacets,
  resolveSessionFilter,
  seriesByType,
  parseExerciseSessionPrefs,
  withExerciseSessionPref,
  sessionRefLabel,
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
    // Reprise d'une reprise (avant la 10.15.3).
    const twice = s('y', '', 'Squat (reprise) (reprise)');
    expect(sessionType(twice, index)).toEqual({ key: 'n:squat', label: 'Squat' });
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

describe('historique d’un exercice par séance d’origine', () => {
  it('sessionTypeMap : séance renommée → son modèle, libre → « Libre », modèle supprimé → son nom', () => {
    const m = sessionTypeMap(sessions, templates);
    expect(m.get('f')).toEqual({ key: 't:push', label: 'Push A' });
    expect(m.get('c')).toEqual({ key: 't:push', label: 'Push A' });
    expect(m.get('d')).toEqual({ key: HISTORY_FREE, label: 'Libre' });
    expect(m.get('g')).toEqual({ key: 'n:haut ancien', label: 'Haut ancien' });
    expect(m.size).toBe(sessions.length);
    // Modèle renommé : le nom ACTUEL est suivi.
    expect(sessionTypeMap(sessions, [{ id: 'push', name: 'Poussée' }]).get('a')?.label).toBe(
      'Poussée',
    );
  });

  const work = (kg: number) => ({ weightKg: kg, reps: 5 });
  const warm = { weightKg: 20, reps: 10, kind: 'warmup' };
  const withSq = (id: string, startedAt: string, name: string, sets: object[], tid?: string) => ({
    ...s(id, startedAt, name, tid),
    entries: [{ exerciseId: 'sq', sets }],
  });
  const ex = [
    withSq('1', '2026-10-01T10:00:00', 'Jambes B', [work(100)], 'legs'),
    withSq('2', '2026-10-03T10:00:00', 'Séance libre (ven. 3 oct.)', [work(60)]),
    withSq('3', '2026-10-05T10:00:00', 'Jambes B', [work(102)], 'legs'),
    withSq('4', '2026-10-06T10:00:00', 'Push A', [work(50)], 'push'),
    withSq('5', '2026-10-07T10:00:00', 'Pull A', [warm], 'pull'), // échauffement seul
    withSq('6', '2026-10-08T10:00:00', 'Push A', [warm, work(52)], 'push'),
    withSq('7', '2026-10-09T10:00:00', 'Jambes B', [work(105)], 'legs'),
    { ...s('8', '2026-10-10T10:00:00', 'Pull A', 'pull'), entries: [] },
  ];

  it('exerciseSessionFacets : comptes, ordre, « Libre » en dernier, échauffements seuls ignorés', () => {
    const f = exerciseSessionFacets(ex, templates, 'sq');
    expect(f.map((x) => [x.key, x.label, x.count])).toEqual([
      ['t:legs', 'Jambes B', 3],
      ['t:push', 'Push A', 2],
      [HISTORY_FREE, 'Libre', 1],
    ]);
    expect(f[0]!.lastAt).toBe('2026-10-09T10:00:00');
    expect(
      exerciseSessionFacets(ex, templates, 'sq', { excludeSessionId: '7' }).map((x) => x.count),
    ).toEqual([2, 2, 1]);
    expect(exerciseSessionFacets(ex, templates, 'bp')).toEqual([]);
  });

  it('resolveSessionFilter : clé présente gardée, sinon toutes', () => {
    const f = exerciseSessionFacets(ex, templates, 'sq');
    expect(resolveSessionFilter('t:legs', f)).toBe('t:legs');
    expect(resolveSessionFilter('t:pull', f)).toBe(HISTORY_ALL);
    expect(resolveSessionFilter('n:ancien', [])).toBe(HISTORY_ALL);
  });

  it('seriesByType : 3 types les plus fréquents + « Autres », emplacements stables, points triés', () => {
    const types = new Map([
      ['a1', { key: 'A', label: 'A' }],
      ['a2', { key: 'A', label: 'A' }],
      ['a3', { key: 'A', label: 'A' }],
      ['b1', { key: 'B', label: 'B' }],
      ['b2', { key: 'B', label: 'B' }],
      ['c1', { key: 'C', label: 'C' }],
      ['d1', { key: 'D', label: 'D' }],
      ['l1', { key: HISTORY_FREE, label: 'Libre' }],
      ['l2', { key: HISTORY_FREE, label: 'Libre' }],
      ['l3', { key: HISTORY_FREE, label: 'Libre' }],
      ['l4', { key: HISTORY_FREE, label: 'Libre' }],
    ]);
    const pts = [...types.keys()].map((sessionId, i) => ({ sessionId, x: 100 - i, y: i }));
    const out = seriesByType(pts, types);
    expect(out.map((g) => [g.key, g.slot, g.points.length])).toEqual([
      ['A', 0, 3],
      ['B', 1, 2],
      ['C', 2, 1], // C et D à égalité : la plus récente d'abord
      ['autres', 3, 5], // D + Libre (toujours en dernier)
    ]);
    expect(out[3]!.label).toBe('Autres');
    for (const g of out) {
      expect(g.points.map((p) => p.x)).toEqual([...g.points.map((p) => p.x)].sort((a, b) => a - b));
    }
    // Même historique dans un autre ordre : mêmes emplacements.
    expect(seriesByType([...pts].reverse(), types).map((g) => g.key)).toEqual(
      out.map((g) => g.key),
    );
    // Deux types : pas d'« Autres » ; séance inconnue : « Libre ».
    expect(
      seriesByType(
        [
          { sessionId: 'a1', x: 1 },
          { sessionId: '?', x: 2 },
        ],
        types,
      ).map((g) => [g.key, g.slot]),
    ).toEqual([
      ['A', 0],
      [HISTORY_FREE, 1],
    ]);
    expect(seriesByType([], types)).toEqual([]);
  });

  it('parseExerciseSessionPrefs : JSON invalide, mauvais types, longueur, 100 entrées au plus', () => {
    for (const raw of [null, undefined, '', '{', '42', '"x"', '[1]', 'null']) {
      expect(parseExerciseSessionPrefs(raw)).toEqual({});
    }
    expect(
      parseExerciseSessionPrefs(
        JSON.stringify({
          sq: 't:legs',
          bp: 3,
          row: '',
          dl: 'x'.repeat(201),
          ['y'.repeat(201)]: 'a',
        }),
      ),
    ).toEqual({ sq: 't:legs' });
    expect(parseExerciseSessionPrefs('{"__proto__":"t:x","ok":"t:y"}')).toEqual({ ok: 't:y' });
    const many = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`e${i}`, 't:a']));
    expect(Object.keys(parseExerciseSessionPrefs(JSON.stringify(many)))).toHaveLength(100);
  });

  it('withExerciseSessionPref : « toutes » efface, au plus 100 (les plus anciens sortent)', () => {
    const p = withExerciseSessionPref({}, 'sq', 't:legs');
    expect(p).toEqual({ sq: 't:legs' });
    expect(withExerciseSessionPref(p, 'sq', HISTORY_ALL)).toEqual({});
    expect(withExerciseSessionPref(p, 'bp', 't:push')).toEqual({ sq: 't:legs', bp: 't:push' });
    expect(p).toEqual({ sq: 't:legs' }); // non modifié
    const full = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`e${i}`, 't:a']));
    const next = withExerciseSessionPref(full, 'new', 't:b');
    expect(Object.keys(next)).toHaveLength(100);
    expect(next.e0).toBeUndefined();
    expect(next.new).toBe('t:b');
    // Exercice déjà présent : remplacé, rien ne sort.
    expect(Object.keys(withExerciseSessionPref(full, 'e5', 't:c'))).toHaveLength(100);
  });

  it('sessionRefLabel : « Push A · 12 nov. », autre année, Libre, allégée', () => {
    const now = new Date(2026, 11, 7);
    expect(
      sessionRefLabel({ label: 'Push A' }, new Date(2026, 10, 12, 18).toISOString(), now),
    ).toBe('Push A · 12 nov.');
    expect(sessionRefLabel({ label: 'Libre' }, new Date(2025, 10, 12, 18).toISOString(), now)).toBe(
      'Libre · 12 nov. 2025',
    );
    expect(
      sessionRefLabel({ label: 'Legs B' }, new Date(2026, 2, 3, 9).toISOString(), now, true),
    ).toBe('Legs B · 3 mars · allégée');
    expect(sessionRefLabel({ label: 'Push A' }, 'pas une date', now)).toBe('Push A');
  });
});
