import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const scanner = vi.hoisted(() => ({
  isGoogleBarcodeScannerModuleAvailable: vi.fn(),
  installGoogleBarcodeScannerModule: vi.fn(),
  scan: vi.fn(),
}));

/** Méthodes « natives » du plugin iOS KineticBarcode. */
const ios = vi.hoisted(() => ({
  isSupported: vi.fn(),
  scan: vi.fn(),
}));

/**
 * Imite registerPlugin : toute propriété inconnue (dont `.then`) est relayée au natif et
 * n'aboutit jamais — renvoyer ce plugin depuis une promesse bloquerait le scan.
 */
const registerPlugin = vi.hoisted(() =>
  vi.fn((_name: string) => {
    const methods: Record<string, unknown> = ios;
    return new Proxy(methods, {
      get(target, prop) {
        if (typeof prop === 'string' && prop in target) return target[prop];
        return () => new Promise(() => undefined);
      },
    });
  }),
);

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: vi.fn(() => true), getPlatform: vi.fn(() => 'android') },
  registerPlugin,
}));
vi.mock('@capacitor-mlkit/barcode-scanning', () => ({
  BarcodeScanner: scanner,
  BarcodeFormat: { Ean13: 'EAN_13', Ean8: 'EAN_8', UpcA: 'UPC_A', UpcE: 'UPC_E' },
}));

import { Capacitor } from '@capacitor/core';
import {
  cameraScanMessage,
  cameraScanSupported,
  iosScanError,
  iosScannerDiagnostic,
  scanBarcodeWithCamera,
} from '../../apps/web/src/lib/barcode-camera.js';

/** Échoue au lieu d'attendre indéfiniment si la promesse ne se résout jamais. */
function within<T>(p: Promise<T>, ms = 1000): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('promesse jamais résolue')), ms),
    ),
  ]);
}

/** Rejet tel que le pont iOS de Capacitor le produit (Error + `code`). */
function nativeError(message: string, code?: string): Error {
  return Object.assign(new Error(message), code ? { code } : {});
}

beforeEach(() => {
  for (const fn of Object.values(scanner)) fn.mockReset();
  for (const fn of Object.values(ios)) fn.mockReset();
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
  vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
  scanner.isGoogleBarcodeScannerModuleAvailable.mockResolvedValue({ available: true });
});

describe('scanBarcodeWithCamera', () => {
  it('renvoie le code lu', async () => {
    scanner.scan.mockResolvedValue({ barcodes: [{ rawValue: ' 3017620422003 ' }] });
    expect(await scanBarcodeWithCamera()).toEqual({ status: 'ok', code: '3017620422003' });
  });

  it('installe le scanner à la première utilisation', async () => {
    scanner.isGoogleBarcodeScannerModuleAvailable.mockResolvedValue({ available: false });
    expect(await scanBarcodeWithCamera()).toEqual({ status: 'unavailable', reason: 'installing' });
    expect(scanner.installGoogleBarcodeScannerModule).toHaveBeenCalled();
  });

  it("distingue l'annulation d'une panne", async () => {
    scanner.scan.mockResolvedValueOnce({ barcodes: [] });
    expect(await scanBarcodeWithCamera()).toEqual({ status: 'cancelled' });
    scanner.scan.mockRejectedValueOnce(new Error('scan canceled.'));
    expect(await scanBarcodeWithCamera()).toEqual({ status: 'cancelled' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    scanner.scan.mockRejectedValueOnce(new Error('play services missing'));
    expect(await scanBarcodeWithCamera()).toEqual({ status: 'unavailable' });
    warn.mockRestore();
  });

  it('est indisponible sur le web', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    expect(cameraScanSupported()).toBe(false);
    expect(await scanBarcodeWithCamera()).toEqual({ status: 'unavailable' });
    expect(scanner.scan).not.toHaveBeenCalled();
    expect(ios.scan).not.toHaveBeenCalled();
  });
});

describe('choix de la plateforme', () => {
  it('Android et iPhone natifs : scan proposé', () => {
    expect(cameraScanSupported()).toBe(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
    expect(cameraScanSupported()).toBe(true);
  });

  it('autre plateforme native inconnue : pas de scan', async () => {
    vi.mocked(Capacitor.getPlatform).mockReturnValue('electron');
    expect(cameraScanSupported()).toBe(false);
    expect(await scanBarcodeWithCamera()).toEqual({ status: 'unavailable' });
  });

  it('Android : scanner Google, jamais le plugin iOS', async () => {
    scanner.scan.mockResolvedValue({ barcodes: [{ rawValue: '3017620422003' }] });
    await scanBarcodeWithCamera();
    expect(scanner.scan).toHaveBeenCalledOnce();
    expect(ios.scan).not.toHaveBeenCalled();
  });

  it('iPhone : plugin local KineticBarcode, jamais le scanner Google', async () => {
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
    ios.scan.mockResolvedValue({ code: '3017620422003' });
    expect(await within(scanBarcodeWithCamera())).toEqual({
      status: 'ok',
      code: '3017620422003',
    });
    expect(registerPlugin).toHaveBeenCalledWith('KineticBarcode');
    expect(scanner.scan).not.toHaveBeenCalled();
    expect(scanner.isGoogleBarcodeScannerModuleAvailable).not.toHaveBeenCalled();
  });
});

describe('iPhone : résultats du plugin natif', () => {
  beforeEach(() => {
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
  });

  it('code nettoyé ; UPC-A (EAN-13 avec 0 en tête) gardé tel quel', async () => {
    ios.scan.mockResolvedValueOnce({ code: ' 0012345678905\n' });
    expect(await within(scanBarcodeWithCamera())).toEqual({
      status: 'ok',
      code: '0012345678905',
    });
  });

  it('réponse vide → annulé', async () => {
    ios.scan.mockResolvedValueOnce({});
    expect(await within(scanBarcodeWithCamera())).toEqual({ status: 'cancelled' });
    ios.scan.mockResolvedValueOnce({ code: '  ' });
    expect(await within(scanBarcodeWithCamera())).toEqual({ status: 'cancelled' });
  });

  it('rejets : annulé, autorisation refusée, indisponible', async () => {
    ios.scan.mockRejectedValueOnce(nativeError('Scan annulé', 'cancelled'));
    expect(await within(scanBarcodeWithCamera())).toEqual({ status: 'cancelled' });
    ios.scan.mockRejectedValueOnce(nativeError('Accès refusé', 'permission_denied'));
    expect(await within(scanBarcodeWithCamera())).toEqual({ status: 'denied' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    ios.scan.mockRejectedValueOnce(nativeError('Appareil photo indisponible', 'unavailable'));
    expect(await within(scanBarcodeWithCamera())).toEqual({ status: 'unavailable' });
    ios.scan.mockRejectedValueOnce(
      nativeError('"KineticBarcode" plugin is not implemented on ios', 'UNIMPLEMENTED'),
    );
    expect(await within(scanBarcodeWithCamera())).toEqual({ status: 'unavailable' });
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('double toucher sur « Scanner » : un seul scan natif, même résultat pour les deux', async () => {
    let resolveScan: (v: { code?: string }) => void = () => undefined;
    ios.scan.mockReturnValueOnce(
      new Promise<{ code?: string }>((done) => {
        resolveScan = done;
      }),
    );
    const first = scanBarcodeWithCamera();
    const second = scanBarcodeWithCamera();
    resolveScan({ code: '3017620422003' });
    const ok = { status: 'ok', code: '3017620422003' };
    expect(await within(first)).toEqual(ok);
    expect(await within(second)).toEqual(ok);
    expect(ios.scan).toHaveBeenCalledOnce();
    // Scan terminé : le suivant relance bien le natif (même après un rejet).
    ios.scan.mockRejectedValueOnce(nativeError('Scan annulé', 'cancelled'));
    expect(await within(scanBarcodeWithCamera())).toEqual({ status: 'cancelled' });
    ios.scan.mockResolvedValueOnce({ code: '5449000000996' });
    expect(await within(scanBarcodeWithCamera())).toEqual({ status: 'ok', code: '5449000000996' });
    expect(ios.scan).toHaveBeenCalledTimes(3);
  });

  it('iosScanError : sans code, « cancel » dans le message vaut annulation', () => {
    expect(iosScanError(new Error('User cancelled'))).toEqual({ status: 'cancelled' });
    expect(iosScanError({ code: 'permission_denied', message: 'x' })).toEqual({
      status: 'denied',
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(iosScanError('boom')).toEqual({ status: 'unavailable' });
    expect(iosScanError({ code: 42 })).toEqual({ status: 'unavailable' });
    warn.mockRestore();
  });
});

describe('cameraScanMessage', () => {
  it('rien à dire pour un code lu ou un scan annulé', () => {
    expect(cameraScanMessage({ status: 'ok', code: '123' })).toBeNull();
    expect(cameraScanMessage({ status: 'cancelled' })).toBeNull();
  });

  it('autorisation refusée : explique où l’activer', () => {
    const msg = cameraScanMessage({ status: 'denied' });
    expect(msg).toContain('Réglages › Kinetic › Appareil photo');
    expect(msg).toContain('à la main');
  });

  it('indisponible : installation Android en cours ou saisie manuelle', () => {
    expect(cameraScanMessage({ status: 'unavailable', reason: 'installing' })).toContain(
      'se prépare',
    );
    expect(cameraScanMessage({ status: 'unavailable' })).toBe(
      'Scanner indisponible sur cet appareil. Saisis le code-barres à la main.',
    );
  });
});

describe('iosScannerDiagnostic (parcours automatique)', () => {
  it('hors iPhone : aucun diagnostic', async () => {
    expect(await iosScannerDiagnostic()).toBeNull();
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
    expect(await iosScannerDiagnostic()).toBeNull();
  });

  it('simulateur sans caméra : enregistré, caméra absente (pas d’erreur)', async () => {
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
    ios.isSupported.mockResolvedValueOnce({ supported: false });
    expect(await within(iosScannerDiagnostic())).toBe('enregistré (caméra absente)');
    ios.isSupported.mockResolvedValueOnce({ supported: true });
    expect(await within(iosScannerDiagnostic())).toBe('enregistré (caméra disponible)');
  });

  it('plugin absent du natif : signalé', async () => {
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
    ios.isSupported.mockRejectedValueOnce(
      nativeError('"KineticBarcode.isSupported()" is not implemented on ios', 'UNIMPLEMENTED'),
    );
    expect(await within(iosScannerDiagnostic())).toMatch(/^non enregistré : .*not implemented/);
  });
});

describe('cohérence avec le projet iOS', () => {
  const NATIVE = resolve(__dirname, '../../apps/web/ios/App');
  const read = (p: string): string => readFileSync(resolve(NATIVE, p), 'utf8');

  it('plugin Swift : nom JS, méthodes et codes de rejet attendus par le JS', () => {
    const swift = read('App/KineticBarcodePlugin.swift');
    expect(swift).toContain('public let jsName = "KineticBarcode"');
    for (const m of ['isSupported', 'scan']) {
      expect(swift).toContain(`CAPPluginMethod(name: "${m}", returnType: CAPPluginReturnPromise)`);
      expect(swift).toContain(`@objc func ${m}(_ call: CAPPluginCall)`);
    }
    for (const code of ['cancelled', 'permission_denied', 'unavailable']) {
      expect(swift).toContain(`"${code}")`);
    }
    for (const type of ['.ean13', '.ean8', '.upce']) expect(swift).toContain(type);
  });

  it('écran de scan fermé autrement que par le scanner : la promesse JS est quand même tranchée', () => {
    const swift = read('App/KineticBarcodePlugin.swift');
    // Sans ce garde-fou, un écran retiré sans finish() laisserait scan() sans réponse.
    expect(swift).toMatch(
      /override func viewDidDisappear\(_ animated: Bool\) \{[\s\S]*?finish\(\.cancelled\)[\s\S]*?\n {4}\}/,
    );
    // Une seule réponse par appel : finish() est gardé par `finished`.
    expect(swift).toMatch(
      /private func finish\(_ outcome: Outcome\) \{\s*guard !finished else \{ return \}/,
    );
  });

  it('plugin enregistré par le contrôleur du storyboard et compilé avec l’app', () => {
    const delegate = read('App/AppDelegate.swift');
    expect(delegate).toContain('bridge?.registerPluginInstance(KineticBarcodePlugin())');
    expect(read('App/Base.lproj/Main.storyboard')).toContain('customClass="KineticViewController"');
    const project = read('App.xcodeproj/project.pbxproj');
    const ref = project.match(
      /([0-9A-F]{24}) \/\* KineticBarcodePlugin\.swift \*\/ = \{isa = PBXFileReference;/,
    )?.[1];
    const build = project.match(
      new RegExp(
        `([0-9A-F]{24}) /\\* KineticBarcodePlugin\\.swift in Sources \\*/ = \\{isa = PBXBuildFile; fileRef = ${ref} `,
      ),
    )?.[1];
    expect(ref).toBeDefined();
    expect(build).toBeDefined();
    // Phase Sources et groupe App référencent le fichier ; identifiants uniques.
    expect(project).toMatch(
      new RegExp(`PBXSourcesBuildPhase;[\\s\\S]*?files = \\([\\s\\S]*?${build} /\\*`),
    );
    expect(project).toContain(`\t\t\t\t${ref} /* KineticBarcodePlugin.swift */,`);
    // Référence : définition, PBXBuildFile, groupe App ; fichier compilé : définition, Sources.
    expect(project.match(new RegExp(`\\b${ref}\\b`, 'g'))).toHaveLength(3);
    expect(project.match(new RegExp(`\\b${build}\\b`, 'g'))).toHaveLength(2);
  });

  it('Info.plist : usage de l’appareil photo expliqué en français', () => {
    const plist = read('App/Info.plist');
    expect(plist).toMatch(
      /<key>NSCameraUsageDescription<\/key>\s*<string>[^<]*code-barres des aliments[^<]*<\/string>/,
    );
  });
});
