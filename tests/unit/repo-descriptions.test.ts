/**
 * Descriptions des dépôts : elles suivent l'app, version après version. La publication attend la
 * CI : une version dont le README ou la roadmap n'ont pas été mis à jour ne sort pas.
 *
 * L'atelier et la copie publique (LamaJoker/Kinetic) ont chacun leur README ; ces essais valent
 * pour les deux. Le texte « About » de GitHub n'est pas dans le code : il ne cite aucune version.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const json = (file: string): { version: string; scripts: Record<string, string> } =>
  JSON.parse(read(file));

const { version } = json('apps/web/package.json');
/** « 10.19 » pour la 10.19.0, « 10.19.1 » pour une version corrective. */
const spoken = version.replace(/\.0$/, '');

const markdown = (dir: string): string[] =>
  readdirSync(join(ROOT, dir))
    .filter((file) => file.endsWith('.md'))
    .map((file) => join(dir, file));
const DOCS = [...markdown('.'), ...markdown('docs')];

/** Le texte sans ses blocs de code, où un lien n'en est pas un. */
const prose = (file: string): string => read(file).replace(/```[\s\S]*?```/g, '');

/** L'adresse que GitHub donne à un titre. */
const anchor = (title: string): string =>
  title
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
    .trimEnd()
    .replace(/ /g, '-');
const anchors = (file: string): Set<string> =>
  new Set([...prose(file).matchAll(/^#{1,6} (.*)$/gm)].map((m) => anchor(m[1]!)));

describe('descriptions des dépôts', () => {
  const readme = read('README.md');

  it('README : le numéro de la version, partout où il est écrit', () => {
    expect(readme).toContain(`badge/version-${version}-`);
    // Atelier seulement : « Version actuelle » et le nombre d'essais de cette version.
    for (const [, cited] of readme.matchAll(/Version actuelle : \*\*([\d.]+)\*\*/g))
      expect(cited).toBe(version);
    for (const [, cited] of readme.matchAll(/ tests` répartis .*?, v([\d.]+)\)/g))
      expect(cited).toBe(version);
  });

  it('README : les nouveautés de cette version, et d’elle seule', () => {
    const titles = [...readme.matchAll(/^## .*Nouveau dans la ([\d.]+)$/gm)].map((m) => m[1]);
    expect(titles).toEqual([spoken]);
  });

  it('roadmap : la version annoncée en tête, avec sa partie', () => {
    const roadmap = read('ROADMAP.md');
    expect(roadmap).toMatch(new RegExp(`^Mise à jour : .*version \\*\\*${version}\\*\\*`, 'm'));
    expect(roadmap).toMatch(new RegExp(`^### La ${spoken.replaceAll('.', '\\.')} : `, 'm'));
  });

  it.each(DOCS)('%s : chaque lien et chaque image existent', (doc) => {
    const missing = [...prose(doc).matchAll(/\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"\s]+)"/g)]
      .map((m) => (m[1] ?? m[2])!)
      .filter((url) => !/^[a-z]+:/i.test(url))
      .filter((url) => {
        const [path, hash] = url.split('#') as [string, string?];
        const file = path ? join(dirname(doc), path) : doc;
        if (!existsSync(join(ROOT, file))) return true;
        return !!hash && file.endsWith('.md') && !anchors(file).has(decodeURIComponent(hash));
      });
    expect(missing).toEqual([]);
  });

  it('commandes et migrations citées : celles du projet', () => {
    const known = new Set([
      ...Object.keys(json('package.json').scripts),
      ...Object.keys(json('apps/web/package.json').scripts),
      ...['install', 'exec', 'patch', 'audit', 'monorepo'],
    ]);
    const last = readdirSync(join(ROOT, 'supabase/migrations')).sort().at(-1)!.slice(0, 3);
    for (const doc of DOCS) {
      const text = read(doc);
      const unknown = [...text.matchAll(/\bpnpm (?:-s |run )?([a-z][\w:-]*)/g)]
        .map((m) => m[1]!)
        .filter((name) => !known.has(name));
      expect([doc, ...unknown]).toEqual([doc]);
      for (const [, cited] of text.matchAll(/001 → (\d{3})/g))
        expect([doc, cited]).toEqual([doc, last]);
    }
  });
});
