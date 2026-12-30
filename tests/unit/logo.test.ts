/**
 * Un seul logo, à la même couleur partout (10.21) : l'icône du site, celle du Play Store et le widget
 * Android étaient restés jaunes, alors que l'app et son icône sont corail. Les images sortent de
 * scripts/logo.mjs par `pnpm assets` ; ici, on lit les vrais fichiers, point par point.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { CORAL, favicon, NIGHT, VARIANTS } from '../../scripts/logo.mjs';
import { ACCENT_HEX } from '../../apps/web/src/lib/palette.js';

const ROOT = resolve(__dirname, '../..');
const read = (path: string): string => readFileSync(resolve(ROOT, path), 'utf8');
const RES = 'apps/web/android/app/src/main/res';
const IOS = 'apps/web/ios/App/App/Assets.xcassets';

/** Couleur d'un point d'un PNG (8 bits, sans entrelacement), en #RRGGBB. */
function png(path: string): { size: string; at: (x: number, y: number) => string } {
  const file = readFileSync(resolve(ROOT, path));
  const [width, height] = [file.readUInt32BE(16), file.readUInt32BE(20)];
  const channels = { 2: 3, 6: 4 }[file[25]!];
  if (file[24] !== 8 || !channels || file[28] !== 0) throw new Error(`${path} : PNG inattendu`);
  const data: Buffer[] = [];
  for (let at = 8; at < file.length; at += file.readUInt32BE(at) + 12)
    if (file.toString('latin1', at + 4, at + 8) === 'IDAT')
      data.push(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(data));
  const line = width * channels;
  const out = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)]!;
    for (let i = 0; i < line; i++) {
      const left = i < channels ? 0 : out[y * line + i - channels]!;
      const up = y ? out[(y - 1) * line + i]! : 0;
      const corner = y && i >= channels ? out[(y - 1) * line + i - channels]! : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const [a, b, c] = [up - corner, left - corner, left + up - 2 * corner];
        const [da, db, dc] = [Math.abs(a), Math.abs(b), Math.abs(c)];
        add = da <= db && da <= dc ? left : db <= dc ? up : corner;
      }
      out[y * line + i] = raw[y * (line + 1) + 1 + i]! + add;
    }
  }
  return {
    size: `${width}×${height}`,
    at: (x, y) => {
      const i = Math.floor(y * height) * line + Math.floor(x * width) * channels;
      return `#${out.toString('hex', i, i + 3).toUpperCase()}`;
    },
  };
}

/** Le disque, le moyeu et le coin : là où la couleur est pleine. */
const colours = (path: string) => {
  const { size, at } = png(path);
  return { size, disc: at(0.5, 0.17), hub: at(0.5, 0.5), corner: at(0.02, 0.5) };
};

describe('un seul logo', () => {
  it('à la couleur d’accent de l’app', () => {
    expect(CORAL).toBe(ACCENT_HEX);
  });

  it('onglet du navigateur : le même dessin, refait par `pnpm assets`', () => {
    expect(read('apps/web/public/favicon.svg')).toBe(favicon());
  });

  it.each([
    ['apps/web/public/icons/icon-96.png', '96×96'],
    ['apps/web/public/icons/icon-192.png', '192×192'],
    ['apps/web/public/icons/icon-512.png', '512×512'],
    ['docs/play-store/icon-512.png', '512×512'],
    [`${RES}/mipmap-xxxhdpi/ic_launcher.png`, '192×192'],
    [`${IOS}/AppIcon.appiconset/AppIcon-512@2x.png`, '1024×1024'],
  ])('%s : disque corail sur bleu nuit', (path, size) => {
    expect(colours(path)).toEqual({ size, disc: CORAL, hub: NIGHT, corner: NIGHT });
  });

  it('écrans de démarrage : le même disque, au milieu', () => {
    for (const path of [
      `${RES}/drawable-port-xxxhdpi/splash.png`,
      `${IOS}/Splash.imageset/splash-2732x2732.png`,
    ]) {
      const { at } = png(path);
      expect([at(0.5, 0.5), at(0.02, 0.02)], path).toEqual([NIGHT, NIGHT]);
      const column = Array.from({ length: 400 }, (_, i) => at(0.5, i / 400));
      expect(column, path).toContain(CORAL);
    }
  });

  it('widget Android : les mêmes tracés que l’icône', () => {
    const paths = (file: string) =>
      [...read(`${RES}/drawable/${file}`).matchAll(/<path[^>]*>/g)].map((m) =>
        m[0].replace(/\s+/g, ' '),
      );
    expect(paths('widget_logo.xml')).toHaveLength(3);
    expect(paths('widget_logo.xml')).toEqual(paths('ic_launcher_foreground.xml'));
    for (const layout of ['widget_kinetic.xml', 'widget_kinetic_wide.xml'])
      expect(read(`${RES}/layout/${layout}`), layout).toContain('@drawable/widget_logo');
  });

  it('choix de l’icône dans Profil › Apparence : les dessins montrés sont les vrais', () => {
    const page = read('apps/web/src/pages/profile.html');
    const shown = page.slice(page.indexOf('x-data="appIconPicker"'));
    for (const { id, bg, plate, ring, hub } of VARIANTS) {
      const from = shown.indexOf(`choose('${id}')`);
      const button = shown.slice(from, shown.indexOf('</button>', from));
      for (const colour of [bg, plate.stroke ?? plate.fill, ring.color, hub])
        expect(button, id).toContain(colour);
    }
  });

  it('bienvenue, connexion, retour d’e-mail et bannière montrent ce logo, pas une copie', () => {
    for (const page of ['src/pages/onboarding.html', 'src/pages/login.html', 'index.html'])
      expect(read(`apps/web/${page}`), page).toContain('src="/icons/icon-192.png"');
    expect(read('apps/web/src/pages/auth-callback.html')).toContain('src="/icons/icon-192.png"');
  });

  it('l’ancien jaune n’est plus écrit nulle part', () => {
    const android = ['values', 'drawable'].flatMap((dir) =>
      readdirSync(resolve(ROOT, RES, dir))
        .filter((file) => file.endsWith('.xml'))
        .map((file) => `${RES}/${dir}/${file}`),
    );
    expect(android.length).toBeGreaterThan(10);
    const scripts = ['generate-store-assets.mjs', 'generate-native-assets.mjs'];
    for (const file of [...scripts.map((name) => `scripts/${name}`), ...android])
      expect(read(file), file).not.toMatch(/#(FF)?(F2C230|FFD60A)/i);
  });
});
