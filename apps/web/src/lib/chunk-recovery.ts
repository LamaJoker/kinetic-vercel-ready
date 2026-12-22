/**
 * chunk-recovery.ts — fichier de l'app introuvable après un déploiement.
 *
 * Un onglet ouvert sur une ancienne version peut demander un chunk qui n'existe plus : Vite
 * émet `vite:preloadError` et on recharge UNE fois pour récupérer la nouvelle version (garde
 * anti-boucle en sessionStorage).
 *
 * Exception : la page est en train d'être quittée. Safari annule alors les chunks en cours,
 * ce qui ressemble à un chunk absent ; recharger annulerait la navigation demandée et
 * ramènerait sur la page quittée.
 */
import { STORAGE_KEYS } from '@kinetic/core';

/** Au-delà, la navigation a été abandonnée : la page vit toujours. */
const LEAVING_MS = 10_000;
const RETRY_MS = 30_000;

export function initChunkRecovery(win: Window = window): void {
  let leavingAt = Number.NEGATIVE_INFINITY;
  const leave = (): void => {
    leavingAt = Date.now();
  };
  win.addEventListener('beforeunload', leave);
  win.addEventListener('pagehide', leave);
  // Page rendue telle quelle par le cache de retour arrière : elle n'est plus quittée.
  win.addEventListener('pageshow', () => {
    leavingAt = Number.NEGATIVE_INFINITY;
  });

  win.addEventListener('vite:preloadError', (event) => {
    if (Date.now() - leavingAt < LEAVING_MS) return;
    const GUARD = STORAGE_KEYS.PRELOAD_RELOAD_AT;
    try {
      const last = Number(win.sessionStorage.getItem(GUARD) ?? 0);
      if (Date.now() - last < RETRY_MS) return;
      win.sessionStorage.setItem(GUARD, String(Date.now()));
    } catch {
      /* sessionStorage indisponible : on tente quand même un rechargement */
    }
    event.preventDefault();
    void import('./full-reload').then(
      ({ fullReload }) => fullReload(),
      () => win.location.reload(),
    );
  });
}
