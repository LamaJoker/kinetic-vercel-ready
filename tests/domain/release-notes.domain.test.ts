import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RELEASE_NOTES,
  RELEASE_NOTES_KEPT,
  WHATS_NEW_MAX_VERSIONS,
  compareVersions,
  parseVersion,
  whatsNewDecision,
  whatsNewTitle,
  type ReleaseNote,
} from '../../packages/core/src/domain/release-notes.domain';

const APP_VERSION = (
  JSON.parse(readFileSync(resolve(__dirname, '../../apps/web/package.json'), 'utf8')) as {
    version: string;
  }
).version;

const NOTES: ReleaseNote[] = [
  { version: '2.3.0', date: '2026-12-10', items: ['c'] },
  { version: '2.2.0', date: '2026-12-05', items: ['b'] },
  { version: '2.1.0', date: '2026-12-01', items: ['a'] },
  { version: '2.0.0', date: '2026-11-20', items: ['z'] },
  { version: '1.9.0', date: '2026-11-10', items: ['y'] },
];

const base = { tourQueued: false, automated: false };

describe('RELEASE_NOTES', () => {
  it('la version de l’app a ses nouveautés (pas de publication sans elles)', () => {
    expect(RELEASE_NOTES[0]!.version).toBe(APP_VERSION);
  });

  it('seules les dernières versions sont embarquées (l’app ne grossit pas à chaque version)', () => {
    expect(RELEASE_NOTES_KEPT).toBeGreaterThan(WHATS_NEW_MAX_VERSIONS);
    expect(RELEASE_NOTES.length).toBeLessThanOrEqual(RELEASE_NOTES_KEPT);
  });

  it('versions valides, uniques, de la plus récente à la plus ancienne ; textes courts', () => {
    const seen = new Set<string>();
    for (const [i, n] of RELEASE_NOTES.entries()) {
      expect(parseVersion(n.version), n.version).not.toBeNull();
      expect(seen.has(n.version), n.version).toBe(false);
      seen.add(n.version);
      expect(n.date, n.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(n.items.length, n.version).toBeGreaterThan(0);
      for (const item of n.items) {
        expect(item.trim(), n.version).toBe(item);
        expect(item.length, n.version).toBeGreaterThan(10);
        expect(item.length, n.version).toBeLessThanOrEqual(220);
        expect(item, n.version).toMatch(/[.!]$/);
      }
      const next = RELEASE_NOTES[i + 1];
      if (next) {
        expect(compareVersions(n.version, next.version), n.version).toBeGreaterThan(0);
        expect(n.date >= next.date, n.version).toBe(true);
      }
    }
  });
});

describe('compareVersions / parseVersion', () => {
  it('compare numériquement chaque partie', () => {
    expect(compareVersions('9.10.0', '9.9.0')).toBeGreaterThan(0);
    expect(compareVersions('9.42.0', '9.43.0')).toBeLessThan(0);
    expect(compareVersions('10.0.0', '9.99.99')).toBeGreaterThan(0);
    expect(compareVersions('9.42.1', '9.42.1')).toBe(0);
  });

  it('refuse les versions mal formées', () => {
    expect(parseVersion('9.42')).toBeNull();
    expect(parseVersion('v9.42.0')).toBeNull();
    expect(parseVersion(null)).toBeNull();
    expect(parseVersion('9.42.0')).toEqual([9, 42, 0]);
  });
});

describe('whatsNewDecision', () => {
  it('version déjà vue : rien, rien à noter', () => {
    expect(whatsNewDecision({ ...base, seen: '2.3.0', current: '2.3.0' }, NOTES)).toEqual({
      notes: [],
      record: false,
    });
  });

  it('mise à jour : les versions plus récentes que la dernière vue', () => {
    const d = whatsNewDecision({ ...base, seen: '2.1.0', current: '2.3.0' }, NOTES);
    expect(d.notes.map((n) => n.version)).toEqual(['2.3.0', '2.2.0']);
    expect(d.record).toBe(true);
  });

  it('longue absence : au plus 3 versions, les plus récentes', () => {
    expect(WHATS_NEW_MAX_VERSIONS).toBe(3);
    const d = whatsNewDecision({ ...base, seen: '1.0.0', current: '2.3.0' }, NOTES);
    expect(d.notes.map((n) => n.version)).toEqual(['2.3.0', '2.2.0', '2.1.0']);
  });

  it('jamais vue (appareil d’avant la fonction) : la version actuelle seulement', () => {
    const d = whatsNewDecision({ ...base, seen: null, current: '2.3.0' }, NOTES);
    expect(d.notes.map((n) => n.version)).toEqual(['2.3.0']);
    expect(d.record).toBe(true);
    // Valeur illisible : traitée comme jamais vue.
    const bad = whatsNewDecision({ ...base, seen: 'abc', current: '2.3.0' }, NOTES);
    expect(bad.notes.map((n) => n.version)).toEqual(['2.3.0']);
  });

  it('première installation (visite guidée en attente) : rien, version notée', () => {
    expect(
      whatsNewDecision({ ...base, tourQueued: true, seen: null, current: '2.3.0' }, NOTES),
    ).toEqual({ notes: [], record: true });
    expect(
      whatsNewDecision({ ...base, tourQueued: true, seen: '2.1.0', current: '2.3.0' }, NOTES),
    ).toEqual({ notes: [], record: true });
  });

  it('tests automatiques : rien par défaut, mais une version vue plus ancienne est montrée', () => {
    expect(
      whatsNewDecision({ ...base, automated: true, seen: null, current: '2.3.0' }, NOTES),
    ).toEqual({ notes: [], record: true });
    const d = whatsNewDecision(
      { ...base, automated: true, seen: '2.2.0', current: '2.3.0' },
      NOTES,
    );
    expect(d.notes.map((n) => n.version)).toEqual(['2.3.0']);
  });

  it('retour à une version plus ancienne : rien, version notée', () => {
    expect(whatsNewDecision({ ...base, seen: '2.3.0', current: '2.2.0' }, NOTES)).toEqual({
      notes: [],
      record: true,
    });
  });

  it('version de l’app illisible : rien, rien à noter', () => {
    expect(whatsNewDecision({ ...base, seen: null, current: '' }, NOTES)).toEqual({
      notes: [],
      record: false,
    });
  });

  it('version sans notes (correctif) : celles des versions comprises, sinon rien', () => {
    const d = whatsNewDecision({ ...base, seen: '2.2.0', current: '2.2.1' }, NOTES);
    expect(d).toEqual({ notes: [], record: true });
  });

  it('titre', () => {
    expect(whatsNewTitle('9.43.0')).toBe('Nouveautés de la version 9.43.0');
  });
});
