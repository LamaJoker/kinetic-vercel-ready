/**
 * Parcours e2e avec la démo : date figée (mercredi midi, `DEMO_NOW`) installée par
 * l'aide partagée, pour qu'aucun parcours n'échoue seulement un jour de la semaine.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_NOW, setDemoDate } from '../e2e/support/demo';

const DIR = join(__dirname, '../e2e');
const helper = readFileSync(join(DIR, 'support/demo.ts'), 'utf8');

describe('e2e : date figée avec la démo', () => {
  it('l’aide installe l’horloge à DEMO_NOW avant de cliquer « Voir la démo »', () => {
    expect(helper).toMatch(/export const DEMO_NOW = new Date\('2026-12-16T12:00:00'\)/);
    const body = helper.slice(helper.indexOf('export async function clickDemoAndWaitForReload'));
    expect(
      body.indexOf('if (!opts.ownClock) await page.clock.install({ time: DEMO_NOW })'),
    ).toBeGreaterThan(0);
    expect(body.indexOf('page.clock.install')).toBeLessThan(body.indexOf('Voir la démo'));
    expect(new Date('2026-12-16T12:00:00').getDay()).toBe(3); // mercredi
  });

  it('les parcours avec la démo passent par l’aide, et réinstallent l’horloge à DEMO_NOW', () => {
    const specs = readdirSync(DIR).filter((f) => f.endsWith('.spec.ts'));
    for (const f of specs) {
      const src = readFileSync(join(DIR, f), 'utf8');
      if (!src.includes('Voir la démo') && !src.includes('clickDemoAndWaitForReload')) continue;
      expect(src, f).toContain('clickDemoAndWaitForReload');
      expect(src, f).not.toMatch(/clock\.install\(\)/);
      // Horloge propre au parcours : seulement si elle est installée AVANT, dans le même test
      // (ou la date de la démo seule, avec de vraies images : `setDemoDate`).
      if (src.includes('ownClock'))
        expect(src, f).toMatch(/clock\.install\(\{ time: now \}\)|await setDemoDate\(page\)/);
    }
  });

  it('date seule (`setDemoDate`) : décalée jusqu’à DEMO_NOW, sans toucher aux minuteurs', () => {
    const body = helper.slice(helper.indexOf('export async function setDemoDate'));
    const own = body.slice(0, body.indexOf('\n}\n'));
    expect(own).toContain('DEMO_NOW.getTime() - Date.now()');
    expect(own).not.toMatch(/setTimeout|requestAnimationFrame|clock\./);
  });

  it('date seule demandée deux fois pour une page : décalée une seule fois', async () => {
    const scripts: (() => void)[] = [];
    const addInitScript = async (run: (shift: number) => void, shift: number) =>
      void scripts.push(() => run(shift));
    await setDemoDate({ addInitScript } as never);
    await setDemoDate({ addInitScript } as never);
    vi.stubGlobal('Date', Date);
    vi.stubGlobal('window', globalThis);
    for (const run of scripts) run();
    const now = Date.now();
    const today = new Date();
    vi.unstubAllGlobals();
    expect(Math.abs(now - DEMO_NOW.getTime())).toBeLessThan(5000);
    expect(today.toDateString()).toBe(DEMO_NOW.toDateString());
  });

  it('un second appareil (nouveau contexte) d’un parcours démo prend aussi DEMO_NOW', () => {
    const specs = readdirSync(DIR).filter((f) => f.endsWith('.spec.ts'));
    for (const f of specs) {
      const src = readFileSync(join(DIR, f), 'utf8');
      if (!src.includes('clickDemoAndWaitForReload') || !src.includes('newContext(')) continue;
      expect(src, f).toMatch(/\.clock\.install\(\{ time: DEMO_NOW \}\)/);
    }
  });
});
