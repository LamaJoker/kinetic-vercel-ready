/**
 * Liens reçus ouverts par l'app installée (Android App Links). Trois endroits doivent dire la même
 * chose : l'adresse des liens envoyés, le manifeste de l'app, et la déclaration du site. Un écart ne
 * casserait rien de visible : le lien s'ouvrirait dans le navigateur, sans que personne le sache.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SHARE_PATH, shareWebLink } from '@kinetic/core';
import config from '../../apps/web/capacitor.config.js';
import { parseDeepLink } from '../../apps/web/src/lib/deep-link.js';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

const manifest = read('apps/web/android/app/src/main/AndroidManifest.xml').replace(
  /<!--[\s\S]*?-->/g,
  '',
);
const filters = [...manifest.matchAll(/<intent-filter([^>]*)>([\s\S]*?)<\/intent-filter>/g)].map(
  ([, attributes, body]) => ({
    verified: attributes!.includes('android:autoVerify="true"'),
    names: [...body!.matchAll(/android:name="android\.intent\.([\w.]+)"/g)].map((m) => m[1]),
    data: [...body!.matchAll(/<data android:(\w+)="([^"]+)" \/>/g)].map((m) => [m[1]!, m[2]!]),
  }),
);
const web = filters.filter((f) => f.verified);
const values = (name: string): string[] =>
  web[0]!.data.filter(([key]) => key === name).map(([, value]) => value!);
const [HOST] = values('host');

describe('liens ouverts par l’app installée', () => {
  it('manifeste : l’adresse des liens envoyés et des invitations, rien d’autre du site', () => {
    expect(web).toHaveLength(1);
    expect(web[0]!.names).toEqual(['action.VIEW', 'category.DEFAULT', 'category.BROWSABLE']);
    expect(values('scheme')).toEqual(['https', 'http']);
    expect(values('host')).toHaveLength(1);
    // Adresses exactes : ni l'accueil, ni le retour de connexion, ni un préfixe qui les couvrirait.
    expect(values('path')).toEqual([SHARE_PATH, '/amis']);
    expect(web[0]!.data).toHaveLength(5);
  });

  it('le lien de l’app (com.lamajoker.kinetic://) n’est pas à vérifier : Android 12 le bloquerait', () => {
    const own = filters.filter((f) => f.data.some(([, value]) => value === config.appId));
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ verified: false, data: [['scheme', config.appId]] });
  });

  it('chaque lien que le téléphone donne à l’app ouvre une page', () => {
    const invitation = `https://${HOST}/amis?invite=ABCD2345`;
    for (const url of [
      shareWebLink(`https://${HOST}`, 'import', 'v2.X.z'),
      shareWebLink(`https://${HOST}`, 'profile', 'kp2.X.z'),
      invitation,
    ]) {
      expect(values('path')).toContain(new URL(url).pathname);
      expect(parseDeepLink(url)?.route, url).toMatch(/^\/(seances|profile|amis)/);
    }
  });

  it('déclaration du site : cette app, avec sa signature', () => {
    const links: unknown = JSON.parse(read('apps/web/public/.well-known/assetlinks.json'));
    expect(links).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: config.appId,
          // En majuscules : Android compare le texte.
          sha256_cert_fingerprints: [expect.stringMatching(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)],
        },
      },
    ]);
  });

  it('publication : arrêtée si l’app n’a pas la signature annoncée', () => {
    const step = read('.github/workflows/apps.yml')
      .split(/\n(?= {6}- )/)
      .find((s) => s.includes('name: Check APK signature'))!;
    expect(step).toContain('.well-known/assetlinks.json');
    expect(step).toContain('process.exit(1)');
  });

  it('une seule adresse du site, partout où elle est écrite', () => {
    for (const file of [
      'apps/web/index.html',
      'apps/web/src/pages/login.html',
      'apps/web/android/app/src/main/res/values/strings.xml',
      'docs/play-store.md',
      'tests/android/plugins.mjs',
    ]) {
      const hosts = new Set(read(file).match(/kinetic-[\w-]+\.vercel\.app/g));
      expect([file, ...hosts]).toEqual([file, HOST]);
    }
  });
});
