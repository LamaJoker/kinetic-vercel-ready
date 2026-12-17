/**
 * Workflow « Fonctions Supabase » : lancé à la main, inactif sans secrets, dépôt principal
 * seulement, aucun secret affiché ni écrit dans le dépôt, guide à jour.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const yml = readFileSync(resolve(ROOT, '.github/workflows/supabase-functions.yml'), 'utf8');
const guide = readFileSync(resolve(ROOT, 'docs/ops/MISE-EN-PRODUCTION.md'), 'utf8');

describe('supabase-functions.yml', () => {
  it('lancement manuel uniquement', () => {
    const on = /\non:\n([\s\S]*?)\n\S/.exec(yml)![1]!;
    expect(on.trim().split('\n')[0]).toBe('workflow_dispatch:');
    expect(on).not.toMatch(/^\s{2}(push|schedule|pull_request):/m);
  });

  it('sans secrets : rien n’est déployé, la tâche le dit et réussit', () => {
    expect(yml).toContain('secrets.SUPABASE_ACCESS_TOKEN');
    expect(yml).toContain('secrets.SUPABASE_PROJECT_REF');
    expect(yml).toContain('echo "ready=false" >> "$GITHUB_OUTPUT"');
    expect(yml).toMatch(/::notice::Fonctions Supabase non configurées/);
    const gated = yml
      .split('- name: Secrets GitHub')[1]!
      .split(/\n\s+- (?:uses|name):/)
      .slice(1);
    expect(gated.length).toBeGreaterThan(0);
    for (const step of gated) expect(step).toContain("if: steps.ready.outputs.ready == 'true'");
  });

  it('dépôt principal seulement (le miroir public ne tente rien)', () => {
    expect(yml).toContain("if: github.repository == 'LamaJoker/kinetic-vercel-ready'");
  });

  it('déploie exactement delete-account et report-error, CLI épinglée, sans Docker', () => {
    expect(yml).toContain('for fn in delete-account report-error; do');
    expect(yml).toMatch(/SUPABASE_CLI: supabase@\d+\.\d+\.\d+/);
    expect(yml).toContain('functions deploy "$fn" --use-api');
    expect(yml).not.toContain('--prune');
    expect(yml).not.toContain('--no-verify-jwt');
  });

  it('secret de limitation : généré, masqué, jamais affiché', () => {
    expect(yml).toContain('value=$(openssl rand -hex 32)');
    expect(yml).toContain('echo "::add-mask::$value"');
    expect(yml).not.toMatch(/echo[^\n]*\$\{\{ secrets\./);
    const echoes = yml.split('\n').filter((l) => /\becho\b/.test(l) && l.includes('$value'));
    expect(echoes.map((l) => l.trim())).toEqual(['echo "::add-mask::$value"']);
    expect(yml).not.toMatch(/sbp_[A-Za-z0-9]/);
  });

  it('ALLOWED_ORIGINS existant jamais écrasé ; applis toujours, site seulement s’il est saisi', () => {
    expect(yml).toContain('if ! grep -qw ALLOWED_ORIGINS <<<"$names"; then');
    expect(yml).toContain('origins="capacitor://localhost,https://localhost"');
    expect(yml).toContain('if [ -n "$SITE" ]; then');
    expect(yml).toContain('origins="$SITE,$origins"');
    expect(yml).toContain('grep -qE \'^https://[A-Za-z0-9.-]+$\' <<<"$SITE"');
  });

  it('le guide explique le bouton et les deux secrets GitHub', () => {
    expect(guide).toContain('Fonctions Supabase');
    expect(guide).toContain('SUPABASE_ACCESS_TOKEN');
    expect(guide).toContain('SUPABASE_PROJECT_REF');
    expect(guide).toContain('Run workflow');
  });
});
