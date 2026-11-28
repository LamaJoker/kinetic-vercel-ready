/**
 * lib/capacitor-stubs/web.ts
 *
 * Remplace, au build, l'implémentation web (`dist/esm/web.js`) des plugins
 * Capacitor que Kinetic n'appelle QUE dans l'app native (iOS / Android),
 * derrière `Capacitor.isNativePlatform()` : appareil photo, fichiers, partage,
 * vibrations, écran de lancement, cycle de vie de l'app, notifications locales,
 * lecteur de codes-barres (Android seulement).
 * Sur téléphone, Capacitor passe par le code natif et ne charge jamais ces
 * fichiers ; sur le web, l'app ne les appelle pas. Ils pesaient ~9 KiB gzip.
 *
 * Classes vides : si un appel web survenait quand même, Capacitor lèverait son
 * erreur habituelle « "Camera.getPhoto()" is not implemented on web ».
 * Liste et vérifications : CAPACITOR_NATIVE_ONLY_PLUGINS (vite.config.ts),
 * tests/unit/capacitor-stubs.test.ts. Pour rendre un plugin au web : le
 * retirer de cette liste.
 */
export class CameraWeb {}
export class FilesystemWeb {}
export class ShareWeb {}
export class HapticsWeb {}
export class SplashScreenWeb {}
export class AppWeb {}
export class LocalNotificationsWeb {}
export class BarcodeScannerWeb {}
