/**
 * Workflow TestFlight : inactif sans secrets Apple, lancé à la main seulement, clé API
 * jamais écrite dans le dépôt ni affichée, guide présent.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const yml = readFileSync(resolve(ROOT, '.github/workflows/testflight.yml'), 'utf8');
const guide = readFileSync(resolve(ROOT, 'docs/testflight.md'), 'utf8');
const SECRETS = ['APPLE_TEAM_ID', 'ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_P8_BASE64'];

describe('testflight.yml', () => {
  it('lancement manuel uniquement (pas de tâche Mac à chaque envoi)', () => {
    const on = /\non:\n([\s\S]*?)\n\S/.exec(yml)![1]!;
    expect(on.trim()).toBe('workflow_dispatch:');
  });

  it('sans les 4 secrets : rien n’est construit, la tâche le dit et réussit', () => {
    for (const s of SECRETS) expect(yml).toContain(`secrets.${s}`);
    expect(yml).toContain('echo "ready=false" >> "$GITHUB_OUTPUT"');
    expect(yml).toContain("if: needs.secrets.outputs.ready == 'true'");
    expect(yml).toMatch(/::notice::TestFlight non configuré/);
  });

  it('dépôt principal seulement (le miroir public ne tente rien)', () => {
    expect(yml).toContain("github.repository == 'LamaJoker/kinetic-vercel-ready'");
  });

  it('clé API : hors du dépôt, jamais affichée, effacée même en cas d’échec', () => {
    expect(yml).toContain('"$RUNNER_TEMP/asc/AuthKey.p8"');
    expect(yml).not.toMatch(/echo[^\n]*\$\{\{ secrets\./);
    expect(yml).not.toMatch(/echo[^\n]*\$KEY_P8/);
    const clean = yml.split('- name: Clean up')[1]!;
    expect(clean).toContain('if: always()');
    expect(clean).toContain('rm -rf "$RUNNER_TEMP/asc"');
  });

  it('numéro de build neuf à chaque lancement', () => {
    expect(yml).toContain('.${{ github.run_number }}');
    expect(yml).toContain('CURRENT_PROJECT_VERSION=${{ steps.version.outputs.build }}');
  });

  it('guide : chaque secret expliqué, rappel de ne jamais committer le .p8', () => {
    for (const s of SECRETS) expect(guide).toContain(`\`${s}\``);
    expect(guide).toMatch(/ne jamais le mettre dans le dépôt/);
  });
});
