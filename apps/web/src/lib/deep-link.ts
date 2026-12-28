/**
 * Liens internes `com.lamajoker.kinetic://open/<page>` : widget, notifications,
 * raccourcis de l'icône (Android : res/xml/shortcuts.xml ; iPhone :
 * UIApplicationShortcutItems d'Info.plist) et app Raccourcis d'iPhone (« Ouvrir l'URL »).
 * Sur Android, aussi les liens du site que l'app installée ouvre elle-même (AndroidManifest.xml) :
 * séance ou profil partagés, invitation d'un ami.
 *
 * Fonctions pures, testées dans tests/unit/deep-link.test.ts. Les actions
 * elles-mêmes vivent dans lib/shortcut-actions.ts (chargé à la demande).
 */
import { STORAGE_KEYS, isShareAddress } from '@kinetic/core';

export const DEEP_LINK_PREFIX = 'com.lamajoker.kinetic://open/';
/** Invitation d'un ami (page Amis) : `com.lamajoker.kinetic://amis?invite=CODE`, ou le site. */
const FRIEND_INVITE = /^(?:com\.lamajoker\.kinetic:\/\/|https?:\/\/[^/]+\/)amis(?:[/?#]|$)/;
/** Code d'invitation lisible dans un lien (alphabet sans ambiguïté, tiret toléré). */
const INVITE_PARAM = /[?&](?:invite|code)=([23456789A-Za-z-]{8,9})(?:[&#]|$)/;

/**
 * Action déclenchée par un raccourci, en plus d'ouvrir la page. `health` : retour de l'app
 * Raccourcis (Apple Santé, lib/health-shortcut.ts : open/sante, sante-erreur, sante-annule,
 * sante-pesee), sans changer de page ; le lien entier est gardé (jeton et données vérifiés).
 */
export type ShortcutAction = 'start-today' | 'log-weight' | 'add-water' | 'checkin' | 'health';

/**
 * Liens des raccourcis → page ouverte et action. Titres et textes affichés :
 * lib/shortcut-list.ts (hors démarrage).
 */
export const SHORTCUT_LINKS: Readonly<
  Record<string, { route: string; action: ShortcutAction | null }>
> = {
  'seance-du-jour': { route: '/seances', action: 'start-today' },
  pesee: { route: '/bodyweight', action: 'log-weight' },
  eau: { route: '/', action: 'add-water' },
  checkin: { route: '/', action: 'checkin' },
  minuteurs: { route: '/minuteurs', action: null },
};

export interface DeepLink {
  /** Page à ouvrir ; vide : rester sur la page en cours. */
  route: string;
  action: ShortcutAction | null;
  /** Lien complet, gardé seulement pour les retours de Santé (jeton et données vérifiés). */
  url?: string;
}

/**
 * Lien de retour de Santé dans le journal de debug : jamais son contenu (données de
 * santé), seulement sa longueur. Null pour un autre lien.
 */
export function maskHealthLink(url: string): string | null {
  return url.startsWith(`${DEEP_LINK_PREFIX}sante`) ? `open/sante (${url.length} car.)` : null;
}

export function shortcutUrl(slug: string): string {
  return `${DEEP_LINK_PREFIX}${slug}`;
}

/**
 * Lien interne → page à ouvrir et action éventuelle. `null` pour tout autre
 * lien, dont le retour de connexion (com.lamajoker.kinetic://auth-callback…).
 */
export function parseDeepLink(url: string): DeepLink | null {
  // Séance ou profil : la page où ils se rangent, comme le lien de l'app (shareAppLink).
  if (isShareAddress(url)) {
    return { route: /[?#&]profile=/.test(url) ? '/profile' : '/seances', action: null };
  }
  if (FRIEND_INVITE.test(url)) {
    // Seul un code au bon format est transmis à la page ; le reste du lien est ignoré.
    const code = INVITE_PARAM.exec(url)?.[1]?.replace('-', '').toUpperCase();
    return { route: code ? `/amis?invite=${code}` : '/amis', action: null };
  }
  if (!url.startsWith(DEEP_LINK_PREFIX)) return null;
  const page = url.slice(DEEP_LINK_PREFIX.length).split(/[?#]/)[0] ?? '';
  if (!/^[a-z][a-z-]*$/.test(page)) return { route: '/', action: null };
  if (/^sante(-erreur|-annule|-pesee)?$/.test(page)) return { route: '', action: 'health', url };
  const shortcut = Object.prototype.hasOwnProperty.call(SHORTCUT_LINKS, page)
    ? SHORTCUT_LINKS[page]
    : undefined;
  return shortcut ? { ...shortcut } : { route: `/${page}`, action: null };
}

/** Page visée par un lien interne (`null` si ce n'en est pas un). */
export function deepLinkRoute(url: string): string | null {
  return parseDeepLink(url)?.route ?? null;
}

/**
 * Filtre anti-doublon : au lancement à froid, le même lien peut arriver deux
 * fois (App.getLaunchUrl puis l'événement appUrlOpen) ; un verre d'eau ne doit
 * pas être compté deux fois. Renvoie vrai si le lien doit être traité.
 */
export function createDeepLinkGate(
  windowMs = 3000,
  now: () => number = Date.now,
): (url: string) => boolean {
  let last = '';
  let at = -Infinity;
  return (url) => {
    const t = now();
    if (url === last && t - at < windowMs) return false;
    last = url;
    at = t;
    return true;
  };
}

/** Mémoire de session (sessionStorage) : survit au rechargement de la page. */
export interface SessionMemory {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Vrai la première fois qu'un lien de lancement est vu dans cette session :
 * App.getLaunchUrl() renvoie le même lien après un rechargement de la page, qui
 * ne doit pas rejouer l'action (un 2e verre d'eau, par exemple).
 */
export function firstLaunchUrl(url: string, memory: SessionMemory | null): boolean {
  try {
    if (!memory) return true;
    // Retour de Santé : jamais ses données en mémoire, seulement sa forme masquée (le lien
    // de lancement ne change pas pendant une session : aucune confusion possible).
    const seen = maskHealthLink(url) ?? url;
    if (memory.getItem(STORAGE_KEYS.DEEP_LINK_LAUNCH) === seen) return false;
    memory.setItem(STORAGE_KEYS.DEEP_LINK_LAUNCH, seen);
  } catch {
    /* sessionStorage indisponible : on traite le lien */
  }
  return true;
}
