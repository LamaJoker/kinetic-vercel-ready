/**
 * Portes de qualité de la CI (QA-06) : tests vérifiés par TypeScript, couverture avec seuils
 * vérifiés et tests SQL des migrations sur Postgres 16. Un retrait accidentel du workflow fait échouer ce test.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import config from '../../vitest.config';

const ROOT = resolve(__dirname, '../..');
const ci = readFileSync(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8');
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

describe('CI : portes de qualité', () => {
  it('les tests passent par TypeScript : pnpm typecheck inclut tsconfig.tests.json (CI, pre-push)', () => {
    expect(pkg.scripts['typecheck:tests']).toBe('tsc -p tsconfig.tests.json');
    expect(pkg.scripts['typecheck']).toMatch(/&& pnpm -s typecheck:tests$/);
    expect(ci).toMatch(/run: pnpm typecheck\n/);
    const tests = readFileSync(resolve(ROOT, 'tsconfig.tests.json'), 'utf8');
    expect(tests).toMatch(/"include": \["tests\/\*\*\/\*\.ts"/);
    expect(tests).toMatch(/"noEmit": true/);
  });

  it('pnpm test:coverage lance vitest avec la couverture, et la CI l exécute', () => {
    expect(pkg.scripts['test:coverage']).toBe('vitest run --coverage');
    expect(ci).toMatch(/run: pnpm test:coverage/);
  });

  it('seuils de couverture : global et dossiers critiques', () => {
    const coverage = config.test?.coverage as { thresholds?: Record<string, unknown> };
    const t = coverage.thresholds ?? {};
    expect(t['lines']).toBeGreaterThanOrEqual(80);
    expect(t['branches']).toBeGreaterThanOrEqual(80);
    for (const dir of [
      'packages/core/src/**',
      'packages/adapter-web/src/sync/**',
      'apps/web/src/lib/training/**',
    ]) {
      expect(t[dir], dir).toMatchObject({
        lines: expect.any(Number),
        branches: expect.any(Number),
        functions: expect.any(Number),
        statements: expect.any(Number),
      });
    }
  });

  it('Lighthouse juge ses mesures : limites dans la configuration, job en échec sans jugement', () => {
    const lhci = JSON.parse(readFileSync(resolve(ROOT, '.lighthouserc.json'), 'utf8')) as {
      ci: { collect: { url: string[] }; assert: { assertions: Record<string, [string, object]> } };
    };
    const limits = lhci.ci.assert.assertions;
    for (const c of ['performance', 'accessibility', 'best-practices', 'seo']) {
      expect(limits[`categories:${c}`], c).toEqual(['error', { minScore: expect.any(Number) }]);
    }
    expect(Object.values(limits).every(([level]) => level === 'error')).toBe(true);
    // Sans adresse, seules les cinq premières pages du dossier sont mesurées, toutes renvoyées à l'accueil.
    expect(lhci.ci.collect.url).toEqual(['http://localhost/']);
    const job = ci.slice(ci.indexOf('  lighthouse:'));
    expect(job).toMatch(/configPath: \.lighthouserc\.json\n/);
    // Le format `budgetPath` faisait planter le jugement sans faire échouer le job.
    expect(job).not.toMatch(/budgetPath/);
    expect(job.indexOf('run: test -f .lighthouseci/assertion-results.json')).toBeGreaterThan(
      job.indexOf('treosh/lighthouse-ci-action'),
    );
  });

  it('les tests SQL (Postgres 16) tournent en CI', () => {
    expect(pkg.scripts['test:sql']).toBe('bash scripts/test-sql.sh');
    expect(ci).toMatch(/run: pnpm test:sql/);
    expect(ci).toMatch(/postgresql-16/);
  });
});
