/**
 * scripts/wait-for-ci.sh : une version n'est publiée que si la CI du commit est verte.
 * `gh` est remplacé par un faux qui rend les états successifs de la CI.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
let dir = '';

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(states: string[]): { status: number | null; out: string; args: string } {
  dir = mkdtempSync(join(tmpdir(), 'wait-ci-'));
  writeFileSync(join(dir, 'states'), states.join('\n') + '\n');
  writeFileSync(
    join(dir, 'gh'),
    `#!/usr/bin/env bash
echo "$*" >> "${dir}/args"
n=$(wc -l < "${dir}/args")
line=$(sed -n "\${n}p" "${dir}/states")
[ "$line" = "ERREUR" ] && exit 1
echo "$line"
`,
  );
  chmodSync(join(dir, 'gh'), 0o755);
  const r = spawnSync('bash', [join(ROOT, 'scripts/wait-for-ci.sh')], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      REPO: 'o/r',
      SHA: 'abc123',
      ATTEMPTS: String(states.length),
      DELAY: '0',
    },
  });
  return { status: r.status, out: r.stdout, args: readFileSync(join(dir, 'args'), 'utf8') };
}

describe('scripts/wait-for-ci.sh', () => {
  it('attend la fin de la CI du commit, malgré une erreur passagère, puis laisse publier', () => {
    const r = run(['null null', 'ERREUR', 'in_progress null', 'completed success']);
    expect(r.status).toBe(0);
    expect(r.args.trim().split('\n')).toHaveLength(4);
    expect(r.args).toContain('repos/o/r/actions/workflows/ci.yml/runs?head_sha=abc123&event=push');
  });

  it.each(['failure', 'cancelled', 'timed_out'])('CI « %s » : refuse de publier', (conclusion) => {
    const r = run([`completed ${conclusion}`]);
    expect(r.status).toBe(1);
    expect(r.out).toContain('version non publiée');
  });

  it('aucun résultat à temps : refuse de publier', () => {
    expect(run(['queued null', 'in_progress null']).status).toBe(1);
  });
});

describe('apps.yml', () => {
  it('la publication exige la réussite de l’attente de la CI', () => {
    const yml = readFileSync(resolve(ROOT, '.github/workflows/apps.yml'), 'utf8');
    expect(yml).toContain('run: scripts/wait-for-ci.sh');
    expect(yml).toMatch(/actions: read/);
    const release = yml.slice(yml.indexOf('\n  release:\n'), yml.indexOf('\n  mirror:\n'));
    expect(release).toContain('needs: [android, ios, ci]');
    expect(release).toContain("needs.ci.result == 'success'");
  });
});
