/** Page d'une version sur GitHub : elle dit ce qui change, et comment installer ses fichiers. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RELEASE_NOTES } from '@kinetic/core';
import { releaseBody } from '../../scripts/release-body.mjs';

const [latest, previous] = RELEASE_NOTES;
const yml = readFileSync('.github/workflows/apps.yml', 'utf8');
const job = (name: string): string => yml.split(`\n  ${name}:\n`)[1]!.split(/\n {2}[a-z]+:\n/)[0]!;

describe('page d’une version sur GitHub', () => {
  it('les nouveautés montrées par l’app, celles de cette version seulement', () => {
    const body = releaseBody(latest!.version, latest!.items);
    expect(body).toMatch(new RegExp(`^## Nouveau dans la ${latest!.version}\n\n- `));
    for (const item of latest!.items) expect(body).toContain(`\n- ${item}\n`);
    for (const item of previous!.items) expect(body).not.toContain(item);
  });

  it('une version sans nouveautés écrites ne se publie pas', () => {
    expect(() => releaseBody('99.0.0')).toThrow('Aucune nouveauté écrite pour la 99.0.0');
    expect(() => releaseBody('99.0.0', [])).toThrow();
  });

  it('nomme les fichiers que le flux publie vraiment', () => {
    const body = releaseBody('1.2.3', ['Une nouveauté.']);
    for (const kind of ['apk', 'ipa']) {
      expect(body).toContain(`\`kinetic-v1.2.3.${kind}\``);
      expect(yml).toContain(`kinetic-v\${{ steps.version.outputs.version }}.${kind}`);
    }
    expect(body).toContain('/kinetic-vercel-ready/releases/latest/download/altstore.json`');
    // GitHub y garde chaque retour à la ligne : aucune phrase coupée en deux.
    for (const line of body.split('\n')) expect(line).toMatch(/^$|^(## |- |\*\*).+|\.$/);
  });

  it('le flux l’écrit, la publie, et ne la joint pas aux fichiers à télécharger', () => {
    const android = job('android');
    expect(android.indexOf('node scripts/release-body.mjs')).toBeGreaterThan(
      android.indexOf('pnpm --filter @kinetic/core build'),
    );
    expect(android).toMatch(/path: \|\n\s+kinetic-v\S+ steps\S+ }}\.apk\n\s+release-body\.md\n/);
    const release = job('release');
    const out = release.indexOf('mv out/release-body.md release-body.md');
    expect(out).toBeGreaterThan(release.indexOf('actions/download-artifact'));
    expect(release.indexOf('body_path: release-body.md')).toBeGreaterThan(out);
    expect(release).not.toContain('body: |');
    // Le dépôt vitrine reprend le même texte.
    expect(job('mirror')).toContain("--json body --jq '.body' > notes.md");
  });
});
