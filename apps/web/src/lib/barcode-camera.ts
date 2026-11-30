/**
 * Scan de code-barres à l'appareil photo (application native) :
 *  - Android : scanner Google des services Play (@capacitor-mlkit/barcode-scanning),
 *    aucune autorisation caméra à demander ;
 *  - iPhone : plugin local `KineticBarcode` (KineticBarcodePlugin.swift, AVFoundation),
 *    car le plugin ML Kit n'existe pas en Swift Package Manager. L'autorisation caméra
 *    est demandée au premier scan (NSCameraUsageDescription, Info.plist).
 *
 * iOS remonte un UPC-A comme un EAN-13 précédé d'un 0 (« 0012345678905 ») : le code est
 * gardé tel quel, Open Food Facts accepte les deux écritures.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export type CameraScanResult =
  | { status: 'ok'; code: string }
  | { status: 'cancelled' }
  | { status: 'denied' }
  | { status: 'unavailable'; reason?: 'installing' };

/** Plateforme dont le scan à l'appareil photo est pris en charge, sinon `null`. */
function scanPlatform(): 'android' | 'ios' | null {
  if (!Capacitor.isNativePlatform()) return null;
  const platform = Capacitor.getPlatform();
  return platform === 'android' || platform === 'ios' ? platform : null;
}

export function cameraScanSupported(): boolean {
  return scanPlatform() !== null;
}

interface KineticBarcodePlugin {
  isSupported(): Promise<{ supported?: boolean }>;
  scan(): Promise<{ code?: string }>;
}

let kineticBarcode: KineticBarcodePlugin | null = null;

/**
 * Plugin iOS, enregistré au premier usage. Fonction SYNCHRONE : un objet de plugin
 * Capacitor ne doit jamais être la valeur d'une promesse (il relaierait `.then` au
 * natif, voir tests/unit/capacitor-plugin-thenable.test.ts).
 */
function iosScanner(): KineticBarcodePlugin {
  kineticBarcode ??= registerPlugin<KineticBarcodePlugin>('KineticBarcode');
  return kineticBarcode;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function errorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const { code } = err as { code?: unknown };
    if (typeof code === 'string') return code;
  }
  return '';
}

/** Rejet du plugin iOS → résultat (codes posés par KineticBarcodePlugin.swift). */
export function iosScanError(err: unknown): CameraScanResult {
  const code = errorCode(err);
  if (code === 'cancelled') return { status: 'cancelled' };
  if (code === 'permission_denied') return { status: 'denied' };
  if (!code && /cancel/i.test(errorText(err))) return { status: 'cancelled' };
  console.warn('[barcode] scan iOS impossible :', err);
  return { status: 'unavailable' };
}

async function scanAndroid(): Promise<CameraScanResult> {
  try {
    const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning');
    const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (!available) {
      await BarcodeScanner.installGoogleBarcodeScannerModule();
      return { status: 'unavailable', reason: 'installing' };
    }
    const { barcodes } = await BarcodeScanner.scan({
      formats: [BarcodeFormat.Ean13, BarcodeFormat.Ean8, BarcodeFormat.UpcA, BarcodeFormat.UpcE],
    });
    const code = barcodes[0]?.rawValue?.trim();
    return code ? { status: 'ok', code } : { status: 'cancelled' };
  } catch (err) {
    if (/cancel/i.test(errorText(err))) return { status: 'cancelled' };
    console.warn('[barcode] camera scan failed:', err);
    return { status: 'unavailable' };
  }
}

async function scanIos(): Promise<CameraScanResult> {
  try {
    const res = await iosScanner().scan();
    const code = typeof res.code === 'string' ? res.code.trim() : '';
    return code ? { status: 'ok', code } : { status: 'cancelled' };
  } catch (err) {
    return iosScanError(err);
  }
}

/** Scan en cours : un double toucher sur « Scanner » le rejoint au lieu d'en ouvrir un second. */
let inFlight: Promise<CameraScanResult> | null = null;

export function scanBarcodeWithCamera(): Promise<CameraScanResult> {
  const platform = scanPlatform();
  if (platform === null) return Promise.resolve({ status: 'unavailable' });
  if (!inFlight) {
    // Sans ce partage, le second appel iOS était refusé (« Scan déjà en cours ») et
    // affichait « Scanner indisponible » par-dessus le scan ouvert.
    inFlight = (platform === 'android' ? scanAndroid() : scanIos()).finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

/** Message à afficher après un scan (`null` : rien à dire — code lu ou scan annulé). */
export function cameraScanMessage(result: CameraScanResult): string | null {
  switch (result.status) {
    case 'denied':
      return 'Kinetic n’a pas accès à l’appareil photo. Autorise-le dans Réglages › Kinetic › Appareil photo, ou saisis le code à la main.';
    case 'unavailable':
      return result.reason === 'installing'
        ? 'Le scanner se prépare (première utilisation). Réessaie dans un instant.'
        : 'Scanner indisponible sur cet appareil. Saisis le code-barres à la main.';
    default:
      return null;
  }
}

/**
 * Diagnostic du parcours automatique (simulateur iPhone) : le plugin natif répond-il ?
 * Le simulateur n'a pas d'appareil photo : « enregistré (caméra absente) » est attendu.
 * `null` hors iPhone.
 */
export async function iosScannerDiagnostic(): Promise<string | null> {
  if (scanPlatform() !== 'ios') return null;
  try {
    const { supported } = await iosScanner().isSupported();
    return `enregistré (caméra ${supported === true ? 'disponible' : 'absente'})`;
  } catch (err) {
    return `non enregistré : ${errorText(err).slice(0, 160)}`;
  }
}
