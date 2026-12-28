/**
 * Liens de partage (séance, profil) : tout le contenu est dans l'adresse, aucun serveur.
 *
 * Il est placé après le « # » : un navigateur n'envoie jamais cette partie au site qu'il
 * ouvre. Les liens d'avant la 10.15.1 le mettaient après le « ? » : ils restent lus.
 *
 * Un message montre le lien en entier : il est le plus court possible (encodeFields). Avant,
 * c'était un JSON en base64url (encodeToken), deux à trois fois plus long, lu lui aussi.
 * Pur, Node et navigateur (btoa, atob).
 */

/** Paramètre de l'adresse : une séance (`import`) ou un profil. */
export type ShareKind = 'import' | 'profile';

/**
 * Adresse réservée aux liens envoyés, sans page à elle : le site affiche l'accueil. Android ouvre
 * l'app installée pour elle seule (AndroidManifest.xml, assetlinks.json) : un lien vers une page du
 * site, ou un retour de connexion, reste dans le navigateur. Avant la 10.15.3, les liens partaient
 * vers l'accueil (`/#import=…`) : ils restent lus.
 */
export const SHARE_PATH = '/partage';
const SHARE_ADDRESS = /^https?:\/\/[^/]+\/partage\b/;

/** Lien à envoyer : il ouvre l'app installée sur Android, le site partout ailleurs. */
export function shareWebLink(site: string, kind: ShareKind, token: string): string {
  return `${site.replace(/\/+$/, '')}${SHARE_PATH}#${kind}=${token}`;
}

/** L'adresse est celle d'un lien envoyé, même coupé avant son contenu. */
export function isShareAddress(address: string): boolean {
  return SHARE_ADDRESS.test(address);
}

/** Le même partage, ouvert dans l'app installée (avant la 10.15.1 : la page seule). */
export function shareAppLink(kind: ShareKind, token: string): string {
  const page = kind === 'import' ? 'seances' : 'profile';
  return `com.lamajoker.kinetic://open/${page}?${kind}=${token}`;
}

export function encodeToken(version: string, content: unknown): string {
  // btoa n'accepte que des octets : le texte est d'abord mis en UTF-8.
  const utf8 = encodeURIComponent(JSON.stringify(content)).replace(/%(..)/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  return version + btoa(utf8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Contenu du jeton ; `null` s'il est abîmé ou d'une autre version. */
export function decodeToken(version: string, token: string): unknown {
  if (!token.startsWith(version)) return null;
  try {
    const bytes = atob(token.slice(version.length).replace(/-/g, '+').replace(/_/g, '/'));
    const utf8 = bytes.replace(/[^]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
    return JSON.parse(decodeURIComponent(utf8));
  } catch {
    return null;
  }
}

/**
 * Jeton court : des champs séparés par des points. Nombres et identifiants y sont tels quels
 * (42,5 s'écrit `42_5`), le reste en base64url derrière un tiret. `z` le ferme : sans lui, le
 * lien a été coupé en route. Aucun champ ne commence par « z », il ne peut donc pas tromper.
 */
export function encodeFields(version: string, fields: readonly unknown[]): string {
  const written = fields.map((field) => {
    if (typeof field === 'number' && field >= 0) return String(field).replace('.', '_');
    return typeof field === 'string' && /^[a-yA-Z][\w-]*$/.test(field)
      ? field
      : encodeToken('-', field);
  });
  return `${version}${written.join('.')}.z`;
}

/** Champs d'un jeton court ; `null` s'il est coupé ou d'une autre version. */
export function decodeFields(version: string, token: string): unknown[] | null {
  if (!token.startsWith(version) || !token.endsWith('.z')) return null;
  const fields = token.slice(version.length, -2).split('.');
  return fields.map((field) => {
    if (/^\d/.test(field)) return Number(field.replace('_', '.'));
    return field.startsWith('-') ? decodeToken('-', field) : field;
  });
}

/**
 * Texte d'un lien, à l'envoi comme à l'arrivée : une ligne, sans caractère de contrôle, moitié
 * d'emoji ni inversion du sens de lecture.
 */
export function sharedText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const line = value.replace(/[\s\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
  return [...line].slice(0, max).join('').trim();
}

/** Nombre venu d'un lien, ramené entre deux bornes. */
export function sharedNumber(value: unknown, min: number, max: number, fallback = min): number {
  const n = typeof value === 'number' ? value : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
