/**
 * Taille du texte (Profil › Préférences) : taille de base de la page, d'où
 * découlent toutes les mesures en rem (Tailwind). Pur, zéro I/O.
 *
 * - « Système » suit la taille du texte réglée sur le téléphone, connue dans l'app
 *   (Android) et sur iPhone (app et site). Ailleurs, la base reste celle du navigateur.
 * - Les autres choix fixent la base, quel que soit l'appareil.
 */

export type TextSizePref = 'system' | 'normal' | 'large' | 'xlarge';

export const TEXT_SIZE_PREFS: readonly TextSizePref[] = ['system', 'normal', 'large', 'xlarge'];

export const TEXT_SIZE_LABELS: Readonly<Record<TextSizePref, string>> = {
  system: 'Système',
  normal: 'Normal',
  large: 'Grand',
  xlarge: 'Très grand',
};

/** Taille de base de référence (rem du design). */
export const TEXT_BASE_PX = 16;
/** Bornes de la base en mode « Système », sur un écran de 320 px : 87,5 % à 125 %. */
export const TEXT_BASE_MIN_PX = 14;
export const TEXT_BASE_MAX_PX = 20;
/** Jamais plus de 200 %, même sur une tablette. */
const TEXT_BASE_LIMIT_PX = 32;

const FIXED_BASE_PX: Readonly<Record<Exclude<TextSizePref, 'system'>, number>> = {
  normal: 16,
  large: 18,
  xlarge: 20,
};

export function parseTextSizePref(raw: unknown): TextSizePref {
  return typeof raw === 'string' && (TEXT_SIZE_PREFS as readonly string[]).includes(raw)
    ? (raw as TextSizePref)
    : 'system';
}

/**
 * Taille de base en px, ou null pour laisser celle du navigateur.
 * `scale` : taille du texte du téléphone (1 = normale), null si on ne la connaît pas.
 * `screen` : petit côté de l'écran, en px. Une page qui tient à 125 % sur 320 px tient à 160 %
 * sur 411 px, agrandie d'un bloc : la base va jusqu'à un seizième de l'écran.
 */
export function textBasePx(
  pref: TextSizePref,
  scale: number | null,
  screen: number,
): number | null {
  if (pref !== 'system') return FIXED_BASE_PX[pref];
  if (scale === null || !Number.isFinite(scale) || scale <= 0) return null;
  const quarter = (px: number) => Math.floor(px * 4) / 4;
  const max = Math.min(TEXT_BASE_LIMIT_PX, Math.max(TEXT_BASE_MAX_PX, quarter(screen / 16)));
  return Math.min(max, Math.max(TEXT_BASE_MIN_PX, Math.round(scale * TEXT_BASE_PX * 4) / 4));
}

/**
 * Valeur CSS de `font-size` sur <html> (en %, pour composer avec le zoom du navigateur). Au-delà
 * de 125 %, un seizième de la fenêtre au plus : elle peut être plus étroite que l'écran.
 */
export function textBaseCss(px: number | null): string {
  if (px === null) return '';
  const wanted = `${Math.round((px / TEXT_BASE_PX) * 10000) / 100}%`;
  return px > TEXT_BASE_MAX_PX ? `min(${wanted}, max(125%, 6.25vw))` : wanted;
}
