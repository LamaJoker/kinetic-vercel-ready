/**
 * Workflow « Clé de signature » (.github/workflows/key-transfer.yml) : copie la clé Android
 * vers LamaJoker/Kinetic et en produit une sauvegarde chiffrée. Garde-fous : lancement
 * manuel seulement, aucun secret sur une ligne de commande ni dans le journal, archive
 * chiffrée (noms compris) et de courte durée, sauvegarde indépendante du jeton de copie.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const yml = readFileSync(resolve(ROOT, '.github/workflows/key-transfer.yml'), 'utf8');

/** Blocs d'étapes (« - name: … » ou « - uses: … ») dans l'ordre du fichier. */
function steps(): string[] {
  return yml.split(/\n(?= {6}- )/).slice(1);
}

function step(name: string): string {
  const s = steps().find((b) => b.includes(`name: ${name}`));
  expect(s, name).toBeDefined();
  return s!;
}

describe('key-transfer.yml', () => {
  it('lancé uniquement à la main, avec des droits en lecture seule', () => {
    const on = yml.slice(yml.indexOf('\non:'), yml.indexOf('\npermissions:'));
    expect(on).toContain('workflow_dispatch:');
    expect(on).not.toMatch(/\n {2}(push|pull_request|pull_request_target|schedule|workflow_run):/);
    expect(yml).toMatch(/\npermissions:\n {2}contents: read\n/);
    expect(yml).toContain('TARGET_REPO: LamaJoker/Kinetic');
  });

  it('aucun secret affiché ni passé en argument à gh ou keytool', () => {
    // echo/printf d'une variable secrète vers le journal (hors tube ou redirection).
    for (const v of ['KEYSTORE_BASE64', 'KEYSTORE_PASSWORD', 'PASSPHRASE', 'GH_TOKEN']) {
      for (const line of yml.split('\n')) {
        if (!line.includes(`$${v}`) || !/\b(echo|printf)\b/.test(line)) continue;
        expect(line, line).toMatch(/\|\s*(base64|gh)\b|>\s*"\$RUNNER_TEMP/);
      }
    }
    expect(yml).toContain(`printf '%s' "$2" | gh secret set "$1" --repo "$TARGET_REPO"`);
    expect(yml).not.toMatch(/gh secret set [^\n]*--body/);
    expect(yml).not.toMatch(/-storepass "/);
    expect(yml).toContain('-storepass:file "$RUNNER_TEMP/storepass"');
  });

  it('clé vérifiée avant tout usage (mot de passe et alias kinetic)', () => {
    const list = steps();
    const check = list.findIndex((s) => s.includes('name: Vérifier la clé'));
    const backup = list.findIndex((s) => s.includes('name: Préparer la sauvegarde chiffrée'));
    const copy = list.findIndex((s) => s.includes('name: Copier vers LamaJoker/Kinetic'));
    expect(check).toBeGreaterThan(-1);
    expect(backup).toBeGreaterThan(check);
    // La sauvegarde passe avant la copie : un jeton manquant ne l'empêche pas.
    expect(copy).toBeGreaterThan(backup);
    expect(step('Vérifier la clé')).toContain('-alias kinetic');
  });

  it('sauvegarde : 7z AES aux noms chiffrés, mot de passe ≥ 16, conservée un jour', () => {
    const backup = step('Préparer la sauvegarde chiffrée');
    expect(backup).toContain('if: inputs.sauvegarde_chiffree');
    expect(backup).toContain('-lt 16');
    expect(backup).toMatch(/7z a -t7z -mhe=on -p"\$PASSPHRASE"/);
    const upload = steps().find((s) => s.includes('actions/upload-artifact'))!;
    expect(upload).toContain('retention-days: 1');
    expect(upload).toContain('kinetic-cle-signature.7z');
    expect(upload).not.toContain('/cle/');
  });

  it('fichiers temporaires toujours effacés en fin de job', () => {
    const list = steps();
    const last = list[list.length - 1]!;
    expect(last).toContain('name: Effacer les fichiers temporaires');
    expect(last).toContain('if: always()');
    expect(last).toContain('rm -rf "$RUNNER_TEMP/cle"');
  });
});
