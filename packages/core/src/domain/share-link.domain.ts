/**
 * Liens de partage (séance, profil) : tout le contenu est dans l'adresse, aucun serveur.
 *
 * Il est placé après le « # » : un navigateur n'envoie jamais cette partie au site qu'il
 * ouvre. Les liens d'avant la 10.15.1 le mettaient après le « ? » : ils restent lus.
 *
 * Jeton : `<version>.<base64url>` d'un JSON minifié. Pur, Node et navigateur (btoa, atob).
 */

/** Paramètre de l'adresse : une séance (`import`) ou un profil. */
export type ShareKind = 'import' | 'profile';

/** Lien à envoyer : il ouvre le site, que tout le monde peut lire. */
export function shareWebLink(site: string, kind: ShareKind, token: string): string {
  return `${site.replace(/\/+$/, '')}/#${kind}=${token}`;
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

/** Contenu du jeton ; `null` s'il est abîmé, d'une autre version, ou n'est pas un objet. */
export function decodeToken(version: string, token: string): Record<string, unknown> | null {
  if (typeof token !== 'string' || !token.startsWith(version)) return null;
  try {
    const bytes = atob(token.slice(version.length).replace(/-/g, '+').replace(/_/g, '/'));
    const utf8 = bytes.replace(/[^]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
    const content: unknown = JSON.parse(decodeURIComponent(utf8));
    return content && typeof content === 'object' ? (content as Record<string, unknown>) : null;
  } catch {
    return null;
  }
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
