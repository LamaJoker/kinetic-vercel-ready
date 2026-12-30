/**
 * Le logo Kinetic : un disque de fonte. Un seul dessin et une seule couleur pour toutes les images
 * (site, Android, iPhone, AltStore, Google Play) : `pnpm assets` les refait toutes.
 *
 * Trois variantes, choisies dans Profil › Apparence sur l'application installée :
 *
 *  - Corail (par défaut) : disque corail sur fond bleu nuit ;
 *  - Nuit : disque sombre cerclé de corail, fond bleu nuit plus profond ;
 *  - Minimaliste : disque au trait sur fond clair.
 */

/** Palette « Nuit profonde & corail » (apps/web/src/lib/palette.ts). */
export const NIGHT = '#0B0E1A';
export const CORAL = '#FF7A66';

/**
 * `suffix` : suffixe des ressources Android ; `ios` : nom du jeu d'icônes iOS. Garder les
 * identifiants alignés sur APP_ICONS (apps/web/src/lib/app-icon.ts) et les plugins KineticIcon.
 */
export const VARIANTS = [
  {
    id: 'corail',
    suffix: '',
    ios: 'AppIcon',
    bg: NIGHT,
    plate: { fill: CORAL },
    ring: { color: NIGHT, opacity: 0.25 },
    hub: NIGHT,
  },
  {
    id: 'nuit',
    suffix: '_nuit',
    ios: 'AppIcon-Nuit',
    bg: '#05070F',
    plate: { fill: '#1A2036' },
    ring: { color: CORAL, opacity: 0.9 },
    hub: CORAL,
  },
  {
    id: 'minimal',
    suffix: '_minimal',
    ios: 'AppIcon-Minimal',
    bg: '#F4F2EE',
    plate: { fill: 'none', stroke: NIGHT },
    ring: { color: NIGHT, opacity: 0.25 },
    hub: NIGHT,
  },
];
export const LOGO = VARIANTS[0];

/** Disque centré dans un carré de 32 unités. */
export const plate = (v = LOGO) => {
  const disc = v.plate.stroke
    ? `<circle cx="16" cy="16" r="11.2" fill="none" stroke="${v.plate.stroke}" stroke-width="1.6"/>`
    : `<circle cx="16" cy="16" r="12" fill="${v.plate.fill}"/>`;
  return `${disc}
  <circle cx="16" cy="16" r="8.5" fill="none" stroke="${v.ring.color}" stroke-opacity="${v.ring.opacity}" stroke-width="1.5"/>
  <circle cx="16" cy="16" r="3.2" fill="${v.hub}"/>`;
};

/** Icône carrée ; `radius` : coins arrondis (0 : le téléphone les arrondit lui-même). */
export const icon = (v = LOGO, radius = 0) =>
  `<rect width="32" height="32"${radius ? ` rx="${radius}"` : ''} fill="${v.bg}"/>
  ${plate(v)}`;

/** Icône d'onglet du navigateur (apps/web/public/favicon.svg). */
export const favicon = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  ${icon(LOGO, 7)}
</svg>
`;
