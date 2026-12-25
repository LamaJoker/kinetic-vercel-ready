/**
 * chunk-recovery.ts — fichier de l'app qui ne se charge pas.
 *
 * Causes : fichier disparu depuis un déploiement (onglet ouvert sur l'ancienne version),
 * réseau coupé, ou Safari qui échoue parfois à démarrer un module importé avec d'autres.
 * Dans tous les cas, Safari comme Chrome gardent l'échec en mémoire jusqu'au rechargement du
 * document : un second `import()` échoue aussitôt, sans nouvelle requête.
 *
 * Recharger sur-le-champ ferait disparaître l'écran utilisé (feuille ouverte, saisie,
 * défilement) pour un fichier que personne n'attend parfois. L'échec est donc retenu, et l'app
 * est chargée à neuf au prochain changement de page (router.ts) ; une page demandée qui ne
 * s'ouvre pas recharge tout de suite.
 *
 * Safari garde même l'échec d'un fichier préchargé pendant un rechargement : les fichiers en
 * échec sont redemandés au réseau juste avant.
 */
import { STORAGE_KEYS } from '@kinetic/core';

/** Au-delà, la navigation a été abandonnée : la page vit toujours. */
const LEAVING_MS = 10_000;
/** Garde anti-boucle : au plus un rechargement par période (sessionStorage). */
const RETRY_MS = 30_000;

let leavingAt = Number.NEGATIVE_INFINITY;
let failed = false;
/** Fichiers préchargés (`modulepreload`, ou `preload` avant Safari 17) en échec. */
const failedFiles = new Set<string>();
/** Réseau lent : on recharge sans attendre davantage. */
const REFETCH_MS = 3000;

async function refetchFailed(win: Window): Promise<void> {
  const files = [...failedFiles].map((url) => win.fetch(url, { cache: 'reload' }));
  const timeout = new Promise((done) => setTimeout(done, REFETCH_MS));
  if (files.length > 0) await Promise.race([Promise.allSettled(files), timeout]);
}

const isLeaving = (): boolean => Date.now() - leavingAt < LEAVING_MS;

/** Un fichier de l'app a échoué depuis le chargement du document. */
export const hasFailedChunk = (): boolean => failed;

/**
 * Recharge l'app à l'adresse courante ; faux (rien n'est fait) si on la quitte déjà, si elle
 * est hors ligne ou vient d'être rechargée.
 */
export function reloadOnce(win: Window = window): boolean {
  if (isLeaving() || win.navigator.onLine === false) return false;
  const GUARD = STORAGE_KEYS.PRELOAD_RELOAD_AT;
  try {
    const last = Number(win.sessionStorage.getItem(GUARD) ?? 0);
    if (Date.now() - last < RETRY_MS) return false;
    win.sessionStorage.setItem(GUARD, String(Date.now()));
  } catch {
    return false; // sans garde, un fichier vraiment absent rechargerait en boucle
  }
  void refetchFailed(win)
    .then(() => import('./full-reload'))
    .then(
      ({ fullReload }) => fullReload(),
      () => win.location.reload(),
    );
  return true;
}

export function initChunkRecovery(win: Window = window): void {
  leavingAt = Number.NEGATIVE_INFINITY;
  failed = false;
  failedFiles.clear();
  const leave = (): void => {
    leavingAt = Date.now();
  };
  win.addEventListener('beforeunload', leave);
  win.addEventListener('pagehide', leave);
  // Page rendue telle quelle par le cache de retour arrière : elle n'est plus quittée.
  win.addEventListener('pageshow', () => {
    leavingAt = Number.NEGATIVE_INFINITY;
  });
  win.addEventListener('vite:preloadError', () => {
    failed = true;
  });
  // Erreur d'un <link> : elle ne remonte pas, on l'écoute en phase de capture.
  win.addEventListener(
    'error',
    (event) => {
      const link = event.target as Partial<HTMLLinkElement> | null;
      if (link?.rel?.endsWith('preload') && link.href) failedFiles.add(link.href);
    },
    true,
  );
}
