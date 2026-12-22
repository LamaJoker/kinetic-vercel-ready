/** Source AltStore : tout vient de l'Info.plist de l'app, rien n'est annoncé à tort. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { altstoreSource } from '../../scripts/altstore-source.mjs';

const info = {
  CFBundleIdentifier: 'com.lamajoker.kinetic',
  CFBundleShortVersionString: '10.0.0',
  CFBundleVersion: '100000',
  MinimumOSVersion: '15.0',
  NSCameraUsageDescription: 'Photos de progression',
  NSPhotoLibraryUsageDescription: 'Importer des photos',
  UILaunchStoryboardName: 'LaunchScreen',
};
const base = { info, ipaName: 'kinetic-v10.0.0.ipa', size: 1234, date: '2026-12-31T10:00:00Z' };

describe('source AltStore', () => {
  it('version, build, taille et lien de l’IPA publiée', () => {
    const [app] = altstoreSource({ ...base, notes: ['Nouveau', 'Corrigé'] }).apps;
    expect(app.bundleIdentifier).toBe('com.lamajoker.kinetic');
    expect(app.versions).toEqual([
      {
        version: '10.0.0',
        buildVersion: '100000',
        date: '2026-12-31T10:00:00Z',
        localizedDescription: '• Nouveau\n• Corrigé',
        downloadURL:
          'https://github.com/LamaJoker/kinetic-vercel-ready/releases/download/v10.0.0/kinetic-v10.0.0.ipa',
        size: 1234,
        minOSVersion: '15.0',
      },
    ]);
  });

  it('autorisations : exactement celles de l’app (sinon AltStore refuse l’installation)', () => {
    const [app] = altstoreSource(base).apps;
    expect(app.appPermissions).toEqual({
      entitlements: [],
      privacy: {
        NSCameraUsageDescription: 'Photos de progression',
        NSPhotoLibraryUsageDescription: 'Importer des photos',
      },
    });
  });

  it('refuse une IPA d’une autre version, vide, ou un Info.plist incomplet', () => {
    expect(() => altstoreSource({ ...base, ipaName: 'kinetic-v9.99.7.ipa' })).toThrow();
    expect(() => altstoreSource({ ...base, size: 0 })).toThrow();
    expect(() => altstoreSource({ ...base, info: { ...info, CFBundleVersion: '' } })).toThrow();
  });

  it('le flux publie la source avec l’IPA', () => {
    const yml = readFileSync('.github/workflows/apps.yml', 'utf8');
    expect(yml).toContain('node scripts/altstore-source.mjs Info.json');
    expect(yml).toMatch(/\.ipa\n\s+altstore\.json\n/);
  });
});
