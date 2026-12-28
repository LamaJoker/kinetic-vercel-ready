/**
 * Séance ou profil reçus par un lien (share-link.domain) : retirés de l'adresse à l'arrivée et
 * gardés, le temps d'entrer dans l'app, jusqu'à la réponse de la personne. Module du démarrage,
 * donc petit ; la feuille qui les montre (received-share.ts) n'est chargée que s'il y en a un.
 */
import { STORAGE_KEYS, isShareAddress, type ShareKind } from '@kinetic/core';

const KEY = STORAGE_KEYS.PENDING_SHARE;

/** Aussi en mémoire de l'onglet : « Voir la démo » et la connexion rechargent la page. */
let pending: string | null = null;

/** Retient le partage porté par une adresse. Faux si elle n'en porte pas. */
export function takeShare(address: string): boolean {
  const share =
    /[?#&]((?:import|profile)=[\w.-]*[\w-])/.exec(address)?.[1] ??
    // Coupé avant son contenu : retenu quand même, pour le dire au lieu d'ouvrir l'accueil sans un mot.
    (isShareAddress(address) && 'import=-');
  if (!share) return false;
  pending = share;
  try {
    sessionStorage.setItem(KEY, share);
  } catch {
    /* mémoire de l'onglet refusée : gardé jusqu'au prochain rechargement */
  }
  return true;
}

export function pendingShare(): { kind: ShareKind; token: string } | null {
  try {
    pending ??= sessionStorage.getItem(KEY);
  } catch {
    /* idem */
  }
  const [kind, token] = (pending ?? '').split('=');
  return token ? { kind: kind as ShareKind, token } : null;
}

/** La personne a répondu. */
export function clearShare(): void {
  pending = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* idem */
  }
}

/** Au démarrage, avant tout ce qui lit l'adresse (page d'arrivée, comptage des écrans). */
export function initSharedLink(): void {
  const readAddress = (): void => {
    const { href, pathname } = window.location;
    if (takeShare(href))
      window.history.replaceState(window.history.state, '', isShareAddress(href) ? '/' : pathname);
  };
  readAddress();
  // Lien ouvert dans un onglet où l'app tourne déjà : seule la fin de l'adresse change. Lue dès
  // « popstate », et avant le routeur (initRouter vient après) : « hashchange » arrive parfois une
  // fois la page réaffichée (Safari), le lien reçu n'était alors pas montré.
  window.addEventListener('popstate', readAddress);
  window.addEventListener(STORAGE_KEYS.EVENT_ROUTE_CHANGED, () => {
    if (!pendingShare()) return;
    void import('./received-share')
      .then((m) => m.showReceived())
      .catch((err: unknown) => console.warn('[kinetic] partage reçu indisponible :', err));
  });
}
