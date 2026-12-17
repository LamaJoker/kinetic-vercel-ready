import { describe, it, expect } from 'vitest';
import {
  feedbackIssueUrl,
  feedbackMessage,
  parseUsageStats,
  recordScreen,
  screenKey,
  topScreens,
  usageSummary,
} from '@kinetic/core';

const T = '2026-12-02T10:00:00Z';

describe('comptage anonyme des écrans', () => {
  it('écran normalisé : sans requête, ancre ni identifiant', () => {
    expect(screenKey('/seances?tab=volume#x')).toBe('/seances');
    expect(screenKey('/Program/')).toBe('/program');
    expect(screenKey('/u/3f9a1c2b-77aa')).toBe('/u/:id');
    expect(screenKey('')).toBe('/');
  });

  it('compte les ouvertures, garde la date de début', () => {
    let s = recordScreen(null, '/seances', T);
    s = recordScreen(s, '/seances?x=1', '2026-12-03T10:00:00Z');
    s = recordScreen(s, '/nutrition', '2026-12-03T10:00:00Z');
    expect(s.since).toBe(T);
    expect(s.screens).toEqual({ '/seances': 2, '/nutrition': 1 });
    expect(topScreens(s)[0]).toEqual({ screen: '/seances', count: 2 });
    expect(usageSummary(s)).toMatch(/^3 ouvertures d’écran depuis le 2 déc/);
  });

  it('taille bornée : au-delà de 60 écrans, le moins ouvert sort', () => {
    let s = recordScreen(null, '/a', T);
    s = recordScreen(s, '/a', T);
    for (let i = 0; i < 70; i++) s = recordScreen(s, `/p${i}`, T);
    expect(Object.keys(s.screens).length).toBeLessThanOrEqual(60);
    expect(s.screens['/a']).toBe(2);
  });

  it('lecture tolérante : données invalides ignorées', () => {
    expect(parseUsageStats(null)).toBeNull();
    expect(parseUsageStats({ version: 2, since: T, screens: {} })).toBeNull();
    expect(
      parseUsageStats({ version: 1, since: T, screens: { '/a': 3, x: 2, '/b': -1, '/c': 'z' } }),
    ).toEqual({ version: 1, since: T, screens: { '/a': 3 } });
  });
});

describe('message de retour', () => {
  const usage = recordScreen(recordScreen(null, '/seances', T), '/profile', T);

  it('texte seul par défaut, infos et comptage seulement si fournis', () => {
    expect(feedbackMessage({ kind: 'idea', text: '  Un mode sombre  ' })).toBe(
      'Kinetic — Une idée\n\nUn mode sombre',
    );
    const full = feedbackMessage({
      kind: 'bug',
      text: 'Ça plante',
      tech: { version: '9.49.0', platform: 'Android (app)', screen: '/seances?tab=1' },
      usage,
    });
    expect(full).toContain('Kinetic — Un souci');
    expect(full).toContain('Version 9.49.0 · Android (app) · écran /seances');
    expect(full).toContain('• /seances : 1');
    expect(full).not.toMatch(/kg|kcal|@/);
  });

  it('lien GitHub : titre court, corps encodé et borné', () => {
    const url = feedbackIssueUrl('https://github.com/o/r/', {
      kind: 'idea',
      text: 'Première ligne\n' + 'é'.repeat(5000),
    });
    expect(url.startsWith('https://github.com/o/r/issues/new?title=')).toBe(true);
    const params = new URL(url).searchParams;
    expect(params.get('title')).toBe('Une idée : Première ligne');
    expect(params.get('body')!.length).toBeLessThanOrEqual(2500);
    expect(url.length).toBeLessThan(8000 * 2);
  });
});
