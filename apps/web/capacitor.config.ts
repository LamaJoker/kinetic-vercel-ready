import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Plugins de l'app iPhone. Health Connect et le scanner Google n'existent que sur Android.
 * Apple Santé (@capgo/capacitor-health) n'entre QUE dans l'IPA d'essai
 * « kinetic-health-test.ipa » (KINETIC_IOS_HEALTH=1, .github/workflows/apps.yml), signée
 * avec l'entitlement HealthKit : l'IPA normale n'a ni plugin ni entitlement.
 */
export function iosPlugins(health: boolean): string[] {
  const plugins = [
    '@capacitor/app',
    '@capacitor/browser',
    '@capacitor/camera',
    '@capacitor/filesystem',
    '@capacitor/haptics',
    '@capacitor/local-notifications',
    '@capacitor/share',
    '@capacitor/splash-screen',
    '@capacitor/status-bar',
  ];
  return health ? [...plugins, '@capgo/capacitor-health'] : plugins;
}

const config: CapacitorConfig = {
  appId: 'com.lamajoker.kinetic',
  appName: 'Kinetic',
  webDir: 'dist',
  // Jamais de journal du pont natif, même en build debug (APK de bêta) : il écrirait dans
  // logcat chaque appel (en-têtes : clé et jeton Garmin) et chaque réponse (tests/unit/garmin).
  loggingBehavior: 'none',
  // Fond de la WebView avant la première image : bleu nuit (PAGE_BG_DARK), pas blanc.
  backgroundColor: '#0B0E1A',
  android: {
    allowMixedContent: false,
  },
  ios: {
    includePlugins: iosPlugins(process.env.KINETIC_IOS_HEALTH === '1'),
    contentInset: 'never',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_kinetic',
      iconColor: '#FF7A66', // corail (ACCENT_HEX, src/lib/palette.ts)
    },
    SplashScreen: {
      // Masquage automatique = filet seulement : lib/mobile.ts retire l'écran dès que la
      // première page est affichée (whenFirstRender).
      launchShowDuration: 3000,
      backgroundColor: '#0B0E1A', // fond bleu nuit (PAGE_BG_DARK)
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    SystemBars: {
      // Android bord-à-bord : la page déclare viewport-fit=cover (index.html). L'indiquer
      // d'avance évite qu'au lancement la WebView soit d'abord décalée des barres système,
      // puis recalée une fois la balise lue (saut de mise en page).
      initialViewportFitValueHint: 'cover',
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0B0E1A',
    },
  },
};

export default config;
