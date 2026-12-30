/**
 * IPA d'essai Apple Santé (scripts/ios-health-test.mjs, apps.yml) : l'IPA normale reste
 * sans plugin Santé, sans textes NSHealth* et sans entitlement HealthKit ; l'IPA d'essai
 * les reçoit tous, signée ad hoc avec l'entitlement.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import config, { iosPlugins } from '../../apps/web/capacitor.config.js';
import {
  HEALTH_USAGE,
  addHealthUsage,
  checkHealthPlugin,
  nativePluginClasses,
  // @ts-expect-error -- module JavaScript (script Node) sans déclaration de types
} from '../../scripts/ios-health-test.mjs';
import { releaseBody } from '../../scripts/release-body.mjs';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const PLIST = read('apps/web/ios/App/App/Info.plist');

describe('plugins iOS', () => {
  it("l'app normale n'embarque pas le plugin Santé ; l'IPA d'essai, si", () => {
    expect(iosPlugins(false)).not.toContain('@capgo/capacitor-health');
    expect(iosPlugins(true)).toEqual([...iosPlugins(false), '@capgo/capacitor-health']);
    // Sans KINETIC_IOS_HEALTH=1 (cas de l'IPA normale et des tests) : pas de plugin Santé.
    expect(config.ios?.includePlugins).toEqual(iosPlugins(false));
  });

  it('Package.swift commité = app normale (sans le plugin Santé)', () => {
    expect(read('apps/web/ios/App/CapApp-SPM/Package.swift')).not.toContain('capacitor-health');
  });
});

describe('Info.plist', () => {
  it("l'Info.plist commité n'a pas les textes Santé (IPA normale inchangée)", () => {
    expect(PLIST).not.toContain('NSHealth');
  });

  it('ajoute les deux textes une seule fois, dans le dictionnaire racine', () => {
    const out: string = addHealthUsage(PLIST);
    for (const [key, text] of Object.entries(HEALTH_USAGE as Record<string, string>)) {
      expect(out.split(`<key>${key}</key>`)).toHaveLength(2);
      expect(out).toContain(`<key>${key}</key>\n\t<string>${text}</string>`);
    }
    expect(out.trimEnd().endsWith('</dict>\n</plist>')).toBe(true);
    // Le reste du fichier est intact.
    expect(out.replace(/\t<key>NSHealth\w+<\/key>\n\t<string>[^<]*<\/string>\n/g, '')).toBe(PLIST);
    expect(addHealthUsage(out)).toBe(out);
  });

  it('échappe le texte et refuse un fichier inattendu', () => {
    const plist = '<plist version="1.0">\n<dict>\n</dict>\n</plist>\n';
    expect(addHealthUsage(plist)).not.toMatch(/<string>[^<]*[&<>][^<]*<\/string>/);
    expect(() => addHealthUsage('<dict></dict>')).toThrow(/dictionnaire racine/);
    expect(() => addHealthUsage('')).toThrow();
  });
});

describe('garde-fou du plugin dans l’app compilée', () => {
  const json = (list: string[]): string => JSON.stringify({ packageClassList: list });

  it('IPA normale : refusée si le plugin Santé y est', () => {
    expect(checkHealthPlugin(nativePluginClasses(json(['AppPlugin'])), 'normal')).toBeNull();
    expect(
      checkHealthPlugin(nativePluginClasses(json(['AppPlugin', 'HealthPlugin'])), 'normal'),
    ).toMatch(/IPA normale/);
  });

  it("IPA d'essai : refusée sans le plugin Santé", () => {
    expect(checkHealthPlugin(['AppPlugin', 'HealthPlugin'], 'health')).toBeNull();
    expect(checkHealthPlugin(['AppPlugin'], 'health')).toMatch(/absent/);
    expect(checkHealthPlugin([], 'autre')).toMatch(/inconnue/);
    expect(nativePluginClasses('{}')).toEqual([]);
  });
});

describe('entitlement HealthKit', () => {
  it("n'est déclaré que pour l'IPA d'essai, jamais dans le projet Xcode", () => {
    const entitlements = read('apps/web/ios/health-test/App.entitlements');
    expect(entitlements).toMatch(/<key>com\.apple\.developer\.healthkit<\/key>\s*<true\/>/);
    const pbxproj = read('apps/web/ios/App/App.xcodeproj/project.pbxproj');
    expect(pbxproj).not.toContain('CODE_SIGN_ENTITLEMENTS');
    expect(pbxproj).not.toMatch(/healthkit/i);
  });
});

describe('workflow apps.yml', () => {
  const yml = read('.github/workflows/apps.yml');
  const ios = yml.slice(yml.indexOf('\n  ios:'), yml.indexOf('\n  release:'));

  it('vérifie l’IPA normale puis l’envoie AVANT de construire l’essai Santé', () => {
    const guard = ios.indexOf('check-app "$app" normal');
    const upload = ios.indexOf('name: ios\n');
    const health = ios.indexOf('KINETIC_IOS_HEALTH=1');
    expect(guard).toBeGreaterThan(0);
    expect(upload).toBeGreaterThan(guard);
    expect(health).toBeGreaterThan(upload);
    // La synchro Capacitor de l'IPA normale n'active pas le plugin Santé.
    expect(ios.slice(0, upload)).not.toContain('KINETIC_IOS_HEALTH');
  });

  it("construit l'essai sans pouvoir bloquer l'IPA normale ni la publication", () => {
    const step = ios.slice(ios.indexOf('- name: Build Apple Health test IPA'));
    expect(step).toMatch(/id: health\n\s+continue-on-error: true/);
    expect(step).toContain(
      'node scripts/ios-health-test.mjs plist apps/web/ios/App/App/Info.plist',
    );
    expect(step).toContain('check-app "$app" health');
    expect(step).toContain('--entitlements apps/web/ios/health-test/App.entitlements "$app"');
    expect(step).toContain('grep -q "com.apple.developer.healthkit"');
    expect(step).toContain('kinetic-health-test.ipa');
    expect(step).toMatch(/if: steps\.health\.outcome == 'success'\n\s+with:\n\s+name: ios-health/);
    // Publication : tous les artefacts (sauf l'essai Santé, retiré), même si l'iPhone échoue.
    expect(yml).toContain('files: out/*');
    expect(yml).toContain("needs.android.result == 'success'");
  });
  it('essai Santé optionnel (v9.34.0) : à la demande seulement, jamais dans la release', () => {
    // Entrée manuelle, désactivée par défaut.
    expect(yml).toMatch(
      /workflow_dispatch:\n\s+inputs:\n\s+health_test_ipa:\n[^\n]*\n\s+type: boolean\n\s+default: false/,
    );
    const step = ios.slice(ios.indexOf('- name: Build Apple Health test IPA'));
    expect(step).toMatch(
      /^- name: Build Apple Health test IPA\n\s+if: github\.event_name == 'workflow_dispatch' && inputs\.health_test_ipa\n\s+id: health/,
    );
    // L'IPA normale, elle, n'a pas de condition.
    expect(ios.slice(0, ios.indexOf('- name: Build Apple Health test IPA'))).not.toContain(
      'inputs.health_test_ipa',
    );
    // Release : l'essai est retiré avant la publication, et n'est plus annoncé. Le texte de la
    // page est écrit par scripts/release-body.mjs.
    const release = yml.slice(yml.indexOf('\n  release:'));
    const rm = release.indexOf('rm -f out/kinetic-health-test.ipa');
    expect(rm).toBeGreaterThan(release.indexOf('download-artifact'));
    expect(rm).toBeLessThan(release.indexOf('action-gh-release'));
    const page = releaseBody('1.2.3', ['Essai.']);
    for (const text of [release, page]) expect(text).not.toContain('**Essai Apple Santé');
    expect(page).toContain("**Apple Santé (iPhone) :** passe par l'app Raccourcis");
  });
});
