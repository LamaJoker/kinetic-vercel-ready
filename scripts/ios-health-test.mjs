#!/usr/bin/env node
/**
 * scripts/ios-health-test.mjs — IPA d'essai Apple Santé (« kinetic-health-test.ipa »).
 *
 * L'IPA iPhone normale n'embarque ni le plugin Santé ni l'entitlement HealthKit. L'IPA
 * d'essai, construite EN PLUS par .github/workflows/apps.yml, ajoute :
 *  1. le plugin @capgo/capacitor-health (KINETIC_IOS_HEALTH=1 pnpm exec cap sync ios,
 *     voir apps/web/capacitor.config.ts) ;
 *  2. les deux textes NSHealth*UsageDescription dans Info.plist : sans eux, iOS ferme
 *     l'app à la première demande d'accès à Santé ;
 *  3. l'entitlement HealthKit (apps/web/ios/health-test/App.entitlements), posé par une
 *     signature ad hoc (codesign) : AltStore re-signe ensuite avec le compte Apple.
 *
 * Utilisation :
 *   node scripts/ios-health-test.mjs plist <Info.plist>        ajoute les textes (étape 2)
 *   node scripts/ios-health-test.mjs check-app <App.app> health|normal
 *       vérifie que le plugin Santé est (health) ou n'est PAS (normal) dans l'app compilée.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Textes montrés par iOS dans la feuille d'autorisation Santé. */
export const HEALTH_USAGE = {
  NSHealthShareUsageDescription:
    'Kinetic lit tes pas et ton sommeil dans Santé pour cocher les tâches de ta routine.',
  NSHealthUpdateUsageDescription:
    'Kinetic enregistre tes pesées (poids et masse grasse) dans Santé.',
};

/** Classe native du plugin, listée par `cap sync` dans capacitor.config.json. */
export const HEALTH_PLUGIN_CLASS = 'HealthPlugin';

const escapeXml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Ajoute les textes NSHealth* à un Info.plist XML (dictionnaire racine), sans toucher au
 * reste. Sans effet pour une clé déjà présente. Erreur si le fichier n'a pas la forme
 * attendue (mieux vaut échouer que livrer une app qui plante à la demande d'accès).
 */
export function addHealthUsage(plist) {
  const end = plist.lastIndexOf('</dict>');
  if (end < 0 || !/<\/plist>\s*$/.test(plist)) {
    throw new Error('Info.plist inattendu : dictionnaire racine introuvable.');
  }
  const missing = Object.entries(HEALTH_USAGE).filter(
    ([key]) => !plist.includes(`<key>${key}</key>`),
  );
  if (missing.length === 0) return plist;
  const lines = missing
    .map(([key, text]) => `\t<key>${key}</key>\n\t<string>${escapeXml(text)}</string>\n`)
    .join('');
  return plist.slice(0, end) + lines + plist.slice(end);
}

/** Plugins natifs de l'app compilée (capacitor.config.json copié par `cap sync`). */
export function nativePluginClasses(capacitorConfigJson) {
  const list = JSON.parse(capacitorConfigJson).packageClassList;
  return Array.isArray(list) ? list.map(String) : [];
}

/**
 * Garde-fou : l'IPA d'essai DOIT contenir le plugin Santé, l'IPA normale NE DOIT PAS
 * (sans l'entitlement, HealthKit refuserait ou l'app fermerait).
 */
export function checkHealthPlugin(classes, variant) {
  const has = classes.includes(HEALTH_PLUGIN_CLASS);
  if (variant === 'health' && !has) return 'Plugin Santé absent de l’IPA d’essai.';
  if (variant === 'normal' && has) return 'Plugin Santé présent dans l’IPA normale.';
  if (variant !== 'health' && variant !== 'normal') return `Variante inconnue : ${variant}`;
  return null;
}

function main([command, path, variant]) {
  if (command === 'plist' && path) {
    writeFileSync(path, addHealthUsage(readFileSync(path, 'utf8')));
    console.log(`Textes Santé ajoutés : ${path}`);
    return 0;
  }
  if (command === 'check-app' && path) {
    const classes = nativePluginClasses(readFileSync(join(path, 'capacitor.config.json'), 'utf8'));
    const problem = checkHealthPlugin(classes, variant);
    console.log(`Plugins natifs : ${classes.join(', ')}`);
    if (problem) {
      console.error(problem);
      return 1;
    }
    return 0;
  }
  console.error(
    'Usage : ios-health-test.mjs plist <Info.plist> | check-app <App.app> health|normal',
  );
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main(process.argv.slice(2)));
}
