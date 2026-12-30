/**
 * Photos de progrès et photo de profil dans l'appli native : le WebView ouvre l'appareil photo
 * (`capture`) ou la galerie depuis les deux champs fichier de la page, ou de la feuille.
 * Garde-fous sur la configuration versionnée (aucun plugin : WebView seul).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB = resolve(__dirname, '../../apps/web');
const read = (p: string) => readFileSync(resolve(WEB, p), 'utf8');

describe('page Photos : deux façons d’ajouter', () => {
  const html = read('src/pages/photos.html');
  const inputs = html.match(/<input\s[^>]*type="file"[^>]*>/g) ?? [];

  it('« Prendre une photo » (appareil arrière) et « Depuis la galerie » (plusieurs, sans capture)', () => {
    expect(inputs).toHaveLength(2);
    const [camera, gallery] = inputs;
    expect(camera).toMatch(/accept="image\/\*"/);
    expect(camera).toMatch(/capture="environment"/);
    expect(camera).not.toMatch(/multiple/);
    expect(gallery).toMatch(/accept="image\/\*"/);
    expect(gallery).toMatch(/\smultiple\s/);
    expect(gallery).not.toMatch(/capture/);
    expect(html).toContain('Prendre une photo');
    expect(html).toContain('Depuis la galerie');
  });
});

describe('photo de profil : deux façons de la choisir', () => {
  const inputs = read('src/pages/profile.html').match(/<input\s[^>]*type="file"[^>]*>/g) ?? [];
  const named = (name: string) => inputs.find((i) => i.includes(`name="${name}"`)) ?? '';

  it('« Choisir une photo » (galerie) et « Prendre une photo » (appareil avant), une seule image', () => {
    for (const name of ['avatarFile', 'avatarCamera'])
      expect(named(name), name).toMatch(/accept="image\/\*"/);
    expect(named('avatarFile')).not.toMatch(/capture/);
    expect(named('avatarCamera')).toMatch(/capture="user"/);
    expect(inputs.join()).not.toMatch(/\smultiple/);
  });
});

describe('Android : sélecteur de fichiers du WebView', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');

  it('appareil photo : permission CAMERA, intention visible (Android 11+), FileProvider', () => {
    expect(manifest).toContain('android.permission.CAMERA');
    expect(manifest).toMatch(
      /<queries>[\s\S]*android\.media\.action\.IMAGE_CAPTURE[\s\S]*<\/queries>/,
    );
    // BridgeWebChromeClient écrit la photo via « <package>.fileprovider »
    expect(manifest).toContain('android:authorities="${applicationId}.fileprovider"');
    expect(read('android/app/src/main/res/xml/file_paths.xml')).toMatch(/external-path/);
  });

  it('galerie : GET_CONTENT, sans permission de lecture du stockage', () => {
    expect(manifest).toContain('android.intent.action.GET_CONTENT');
    expect(manifest).not.toMatch(/READ_(EXTERNAL_STORAGE|MEDIA_IMAGES)/);
  });
});

describe('iOS : textes de permission en français', () => {
  const plist = read('ios/App/App/Info.plist');
  const value = (key: string) =>
    new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`).exec(plist)?.[1] ?? '';

  it('appareil photo et photothèque', () => {
    expect(value('NSCameraUsageDescription')).toMatch(
      /appareil photo.*photo de profil.*photos de progression.*code-barres/,
    );
    expect(value('NSPhotoLibraryUsageDescription')).toMatch(
      /photo de profil.*photos de progression/,
    );
  });
});
