/**
 * Lots chargés avant le premier écran : tout autre lot doit rester à la demande
 * (check-bundle-size.mjs), et ceux-ci ne sont pas redemandés ensuite (apps/web/vite.config.ts).
 */
export const STARTUP_CHUNKS = [
  'main',
  'alpine',
  'capacitor',
  'core-superset',
  'core-text-search',
  'kinetic-adapters',
  'kinetic-core',
  'lib-training',
  'stores',
  'supabase',
  'vendor',
];

/** @param {string} file fichier de dist @returns {string} nom du lot, sans son empreinte */
export const chunkName = (file) => file.replace(/^.*\//, '').replace(/-[\w-]{8}\.js$/, '');

/** @param {string} file fichier de dist @returns {boolean} */
export const isStartupChunk = (file) => STARTUP_CHUNKS.includes(chunkName(file));
