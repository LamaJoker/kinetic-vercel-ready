export { validateStorageKey, validateStorageValue } from '@kinetic/core';

/**
 * apps/web/src/lib/security.ts
 *
 * Nettoyage des saisies utilisateur (texte, e-mail, nombre).
 *
 * La CSP réelle est l'en-tête de vercel.json (testé dans tests/unit/csp-header.test.ts).
 * Les limites de débit sont côté serveur (quotas SQL Supabase) : une limite en
 * mémoire du client ne protège rien, elle a été retirée.
 */

/**
 * Nettoie un texte saisi pour être STOCKÉ et AFFICHÉ comme texte : espaces de bord
 * retirés, caractères de contrôle supprimés, longueur bornée. Aucun encodage HTML :
 * Alpine l'affiche avec x-text (textContent), qui ne l'interprète jamais — un « & »
 * encodé en « &amp; » s'afficherait tel quel. Encoder seulement là où l'on construit
 * du HTML (jamais avec du texte utilisateur dans ce projet).
 */
export function cleanUserText(input: unknown, maxLength = 500): string {
  if (input === null || input === undefined) return '';
  return (
    String(input)
      // eslint-disable-next-line no-control-regex -- on retire justement les contrôles
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .trim()
      .slice(0, maxLength)
  );
}

/**
 * Titres enregistrés avant v9.37.1 : ils passaient par un encodage HTML
 * (« Pain &amp; beurre »). On les décode à la lecture, sans rien réécrire.
 */
export function decodeLegacyEntities(text: string): string {
  if (typeof text !== 'string' || !text.includes('&')) return text;
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
}

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim().toLowerCase());
}

export function sanitizeEmail(email: string): string {
  const normalized = email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9@._+-]/g, '');
  return isValidEmail(normalized) ? normalized : '';
}

export function sanitizeNumber(value: unknown, min: number, max: number): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < min || n > max) return null;
  return Math.round(n * 100) / 100;
}

export const SECURE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '0',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), notifications=(self)',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
} as const;
