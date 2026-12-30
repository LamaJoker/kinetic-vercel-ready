/**
 * lib/avatar.ts
 *
 * Ce qu'affiche l'avatar (accueil, profil). Ordre de priorité :
 *   1. la photo choisie dans Profil (components/avatar-sheet.ts) ;
 *   2. l'initiale du nom de profil local (Profil → « Ton prénom »), même sans compte ;
 *   3. les initiales du compte connecté (nom complet, sinon e-mail) ;
 *   4. rien : l'avatar affiche alors une silhouette (jamais « ? »).
 */

/** Photo de profil (STORAGE_KEYS.AVATAR). Retirée : `src` vide, pour que les autres appareils le sachent. */
export interface AvatarPhoto {
  /** Image JPEG de 256 × 256 en data URL. */
  src: string;
  /** Dernier changement : départage la synchro. */
  at: string;
  /** Montrée aux amis : seulement si la personne l'a demandé. */
  shared: boolean;
}

const JPEG_URL = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

/** Image de profil acceptable : un JPEG en data URL, jamais une adresse ni un autre format. */
export const isAvatarImage = (src: unknown): src is string =>
  typeof src === 'string' && JPEG_URL.test(src);

/** Photo de profil lue dans le stockage, une sauvegarde ou la synchro ; `null` : jamais choisie. */
export function asAvatarPhoto(raw: unknown): AvatarPhoto | null {
  if (!raw || typeof raw !== 'object') return null;
  const { src, at, shared } = raw as Partial<Record<keyof AvatarPhoto, unknown>>;
  if (typeof at !== 'string' || !(src === '' || isAvatarImage(src))) return null;
  return { src, at, shared: shared === true };
}

/** Utilisateur minimal (sous-ensemble de AuthUser). */
export interface AvatarUser {
  id: string;
  email: string | null;
  full_name: string | null;
}

/** Première lettre (graphème complet : accents, émojis) d'un nom, en majuscule. */
export function firstInitial(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '';
  const first = Array.from(trimmed)[0] ?? '';
  return first.toLocaleUpperCase('fr-FR');
}

/** Initiales (2 au plus) d'un nom complet ou d'une adresse e-mail. */
export function accountInitials(user: AvatarUser | null | undefined): string {
  const source = user?.full_name?.trim() || user?.email?.trim() || '';
  return source
    .split(/\s+|@/)
    .filter(Boolean)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toLocaleUpperCase('fr-FR')
    .slice(0, 2);
}

/**
 * Texte de l'avatar, ou '' pour afficher la silhouette.
 * Le compte invité (id 'guest', nom « Invité ») ne compte pas comme un nom.
 */
export function avatarText(
  profileName: string | null | undefined,
  user: AvatarUser | null | undefined,
): string {
  const local = firstInitial(profileName);
  if (local) return local;
  if (!user || user.id === 'guest') return '';
  return accountInitials(user);
}
