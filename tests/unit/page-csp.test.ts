/** Liste des serveurs autorisés dans l'app installée (apps/web/csp.ts, tirée de vercel.json). */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageCsp, siteCsp, withPageCsp } from '../../apps/web/csp';

const root = resolve(__dirname, '../..');
const PROJECT = 'https://abcd.supabase.co';
const parse = (csp: string) =>
  new Map(
    csp.split('; ').map((d) => {
      const [name, ...sources] = d.split(' ');
      return [name!, sources] as const;
    }),
  );

describe('CSP de la page (app installée)', () => {
  const csp = parse(pageCsp(siteCsp(), PROJECT));

  it('contacte seulement ce projet Supabase, OpenFoodFacts et GitHub', () => {
    expect(csp.get('connect-src')).toEqual([
      "'self'",
      'capacitor://localhost',
      PROJECT,
      'wss://abcd.supabase.co',
      'https://world.openfoodfacts.org',
      'https://search.openfoodfacts.org',
      'https://api.github.com',
    ]);
    expect([...csp.values()].flat().filter((s) => s.includes('*'))).toEqual([]);
  });

  it('scripts : ceux de l’app seulement', () => {
    expect(csp.get('script-src')).toEqual(["'self'", 'capacitor://localhost']);
    expect(csp.get('object-src')).toEqual(["'none'"]);
  });

  it('sans projet Supabase : aucun hôte Supabase', () => {
    for (const url of [undefined, '', ' '])
      expect(pageCsp(siteCsp(), url)).not.toContain('supabase');
  });

  it('adresse Supabase mal saisie : le build s’arrête', () => {
    for (const url of ['abcd.supabase.co', 'http://abcd.supabase.co'])
      expect(() => pageCsp(siteCsp(), url)).toThrow();
    expect(pageCsp(siteCsp(), 'http://localhost:54321')).toContain('ws://localhost:54321');
  });

  it('retire ce qu’une balise ne sait pas faire', () => {
    expect(csp.has('frame-ancestors')).toBe(false);
    expect(csp.has('upgrade-insecure-requests')).toBe(false);
  });

  it('le site, lui, n’ouvre pas GitHub', () => {
    expect(siteCsp()).not.toContain('github');
  });

  it('balise avant tout script, une seule fois', () => {
    const html = readFileSync(resolve(root, 'apps/web/index.html'), 'utf8');
    const out = withPageCsp(html, 'x');
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<script'));
    expect(out.match(/Content-Security-Policy/g)).toHaveLength(1);
    expect(() => withPageCsp('<html></html>', 'x')).toThrow();
  });
});

describe('règles de copie d’Android', () => {
  const res = resolve(root, 'apps/web/android/app/src/main/res');
  const read = (p: string) => readFileSync(resolve(res, p), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const manifest = readFileSync(resolve(res, '../AndroidManifest.xml'), 'utf8');

  it('le manifeste les applique', () => {
    expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');
    expect(manifest).toContain('android:fullBackupContent="@xml/backup_rules"');
    expect(readdirSync(resolve(res, 'xml'))).toContain('backup_rules.xml');
  });

  it('cloud : les fichiers de sauvegarde seulement, chiffrés de bout en bout', () => {
    const cloud = /<cloud-backup([^>]*)>([\s\S]*?)<\/cloud-backup>/.exec(
      read('xml/data_extraction_rules.xml'),
    )!;
    expect(cloud[1]).toContain('disableIfNoEncryptionCapabilities="true"');
    expect(cloud[2]!.match(/<include[^>]*>/g)).toEqual(['<include domain="file" path="." />']);
    // Android 9 à 11 : toute règle est réservée au chiffrement ou au transfert direct.
    for (const rule of read('xml-v28/backup_rules.xml').match(/<include[^>]*>/g)!) {
      expect(rule).toMatch(
        rule.includes('domain="file"')
          ? /requireFlags="(clientSideEncryption|deviceToDeviceTransfer)"/
          : /requireFlags="deviceToDeviceTransfer"/,
      );
    }
  });
});
