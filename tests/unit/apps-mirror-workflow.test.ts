/**
 * apps.yml dans le dépôt vitrine LamaJoker/Kinetic (copie du code) : il n'a ni clé de
 * signature ni réglages Supabase. Il ne compile donc rien et republie l'APK signé et l'IPA
 * de la même version, publiés par le dépôt source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const yml = readFileSync(resolve(ROOT, '.github/workflows/apps.yml'), 'utf8');
const SOURCE = "github.repository == 'LamaJoker/kinetic-vercel-ready'";

function job(name: string): string {
  const start = yml.indexOf(`\n  ${name}:\n`);
  expect(start, name).toBeGreaterThan(-1);
  const next = yml.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
  return next === -1 ? yml.slice(start) : yml.slice(start, start + 1 + next);
}

describe('apps.yml : dépôt source et dépôt vitrine', () => {
  it('APK et IPA compilés seulement dans le dépôt source', () => {
    expect(job('android')).toContain(`if: ${SOURCE}`);
    expect(job('ios')).toMatch(
      /if: github\.ref == 'refs\/heads\/main' && github\.repository == 'LamaJoker\/kinetic-vercel-ready'/,
    );
    // La publication dépend de la compilation : sautée elle aussi dans la vitrine.
    expect(job('release')).toContain('needs: [android, ios, ci]');
    expect(job('release')).toContain("needs.android.result == 'success'");
  });

  it('la vitrine reprend la version publiée par le source, sur main seulement', () => {
    const mirror = job('mirror');
    expect(mirror).toContain(
      "if: github.repository != 'LamaJoker/kinetic-vercel-ready' && github.ref == 'refs/heads/main'",
    );
    expect(mirror).toContain('SOURCE_REPO: LamaJoker/kinetic-vercel-ready');
    expect(mirror).not.toMatch(/secrets\.(KINETIC_KEYSTORE|VITE_)/);
    const wait = mirror.indexOf('name: Wait for the source release');
    const download = mirror.indexOf(
      'gh release download "$TAG" --repo "$SOURCE_REPO" -p \'*.apk\' -p \'*.ipa\'',
    );
    const publish = mirror.indexOf('softprops/action-gh-release');
    expect(wait).toBeGreaterThan(-1);
    expect(download).toBeGreaterThan(wait);
    expect(publish).toBeGreaterThan(download);
    expect(mirror).toContain('tag_name: v${{ steps.version.outputs.version }}');
    expect(mirror).toContain('overwrite_files: true');
    expect(mirror).toContain('body_path: notes.md');
  });

  it('attente bornée : APK exigé, IPA attendue jusqu’à la dernière tentative', () => {
    const mirror = job('mirror');
    expect(mirror).toContain('for i in $(seq 1 160); do');
    expect(mirror).toContain(
      'if [ "$apk" -ge 1 ] && { [ "$ipa" -ge 1 ] || [ "$i" -ge 160 ]; }; then',
    );
    expect(mirror).toContain('timeout-minutes: 90');
  });
});
