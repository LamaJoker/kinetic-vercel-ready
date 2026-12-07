/**
 * Liens vers Récup › Mobilité depuis la séance et l'accueil : on navigue seulement
 * (aucune donnée de séance modifiée). Carte « S'échauffer » de la séance en cours,
 * « Retour au calme » facultatif après « Terminer », « Échauffement ciblé » à l'accueil.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  set: vi.fn(async () => {}),
  get: vi.fn(async () => null),
  remove: vi.fn(async () => {}),
  keys: vi.fn(async () => []),
}));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { seances } from '../../apps/web/src/pages/seances.page.js';

const PAGES = resolve(__dirname, '../../apps/web/src/pages');
const html = (name: string) => readFileSync(resolve(PAGES, name), 'utf8');

describe('liens vers Mobilité', () => {
  it('« S’échauffer » : modèle de la séance en cours, sinon « en-cours » (séance libre)', () => {
    const p = seances();
    p.currentSession = {
      id: 's',
      name: 'Push A',
      templateId: 'tpl-push-a',
      startedAt: '2026-12-03T17:00:00Z',
      entries: [],
    };
    expect(p.warmupHref()).toBe('/mobilite?seance=tpl-push-a');
    p.currentSession = { id: 's', name: 'Libre', startedAt: '2026-12-03T17:00:00Z', entries: [] };
    expect(p.warmupHref()).toBe('/mobilite?seance=en-cours');
  });

  it('gabarits : carte sœur du finisher, retour au calme facultatif, lien de l’accueil', () => {
    const s = html('seances.html');
    const warm = s.indexOf(':href="warmupHref()"');
    expect(warm).toBeGreaterThan(0);
    expect(s.indexOf('href="/minuteurs?finisher=1" class="k-card')).toBeGreaterThan(warm);
    expect(s).toContain('S’échauffer : mobilité ciblée');
    expect(s).toMatch(
      /href="\/mobilite\?routine=calme-general"[^>]*>\s*Retour au calme \(5 min, facultatif\)/,
    );
    const d = html('dashboard.html');
    expect(d).toContain(`:href="'/mobilite?seance=' + training.next.templateId"`);
    // Pas de durée figée : la version courte varie selon la séance (environ 4 à 7 min).
    expect(d).toMatch(/>\s*Échauffement ciblé avant la séance\s*</);
    expect(d).not.toContain('~6 min');
  });
});
