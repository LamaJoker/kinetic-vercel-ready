/**
 * QA-14 : un seul point pour les notifications (`lib/notify.ts`), la copie sans proxy
 * Alpine (`lib/plain.ts`) et la détection de l'app installée sans Capacitor
 * (`lib/platform.ts`). Garde-fou : pas de nouvelle copie locale dans l'app.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { plain } from '../../apps/web/src/lib/plain.js';
import { isNativeShell } from '../../apps/web/src/lib/platform.js';

const SRC = resolve(__dirname, '../../apps/web/src');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.ts$/.test(name) && !name.endsWith('.d.ts') ? [p] : [];
  });
}
const files = sources(SRC).map((p) => ({ rel: relative(SRC, p), text: readFileSync(p, 'utf8') }));

describe('QA-14 — pas de duplication', () => {
  it('notifications : seul lib/notify.ts émet EVENT_NOTIFY', () => {
    const offenders = files
      .filter((f) => /dispatchEvent\([\s\S]{0,80}EVENT_NOTIFY/.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual(['lib/notify.ts']);
  });

  it('copie sans proxy : seul lib/plain.ts fait JSON.parse(JSON.stringify(…))', () => {
    const offenders = files
      .filter((f) => f.text.includes('JSON.parse(JSON.stringify('))
      .map((f) => f.rel);
    expect(offenders).toEqual(['lib/plain.ts']);
  });

  it('lecture de window.Capacitor : seul lib/platform.ts', () => {
    const offenders = files.filter((f) => /\{\s*Capacitor\?:/.test(f.text)).map((f) => f.rel);
    expect(offenders).toEqual(['lib/platform.ts']);
  });
});

describe('plain / isNativeShell', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('plain : copie profonde, sans lien avec l’original', () => {
    const src = { a: [1, { b: 2 }] };
    const copy = plain(src);
    expect(copy).toEqual(src);
    (copy.a[1] as { b: number }).b = 3;
    expect((src.a[1] as { b: number }).b).toBe(2);
  });

  it('isNativeShell : vrai seulement si isNativePlatform() le dit', () => {
    expect(isNativeShell()).toBe(false); // hors navigateur
    vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => false } });
    expect(isNativeShell()).toBe(false);
    vi.stubGlobal('window', {});
    expect(isNativeShell()).toBe(false);
    vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => true } });
    expect(isNativeShell()).toBe(true);
    vi.stubGlobal('window', {
      Capacitor: {
        isNativePlatform: () => {
          throw new Error('x');
        },
      },
    });
    expect(isNativeShell()).toBe(false);
  });
});
