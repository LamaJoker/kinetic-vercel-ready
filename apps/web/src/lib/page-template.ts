/**
 * Téléchargement d'un gabarit de page émis en fichier statique au build
 * (plugin compactPageHtml de vite.config.ts). En dev, les gabarits restent des
 * chaînes (`?raw`) et ce module ne sert pas.
 */

/** Entre deux pages d'un même fichier (groupes : apps/web/page-groups.ts). */
export const PAGE_SEPARATOR = '\f';

/** Attente avant le second essai d'un téléchargement échoué (réseau). */
export const RETRY_DELAY_MS = 300;

/** Fichiers demandés, par adresse : les pages d'un même groupe partagent le téléchargement. */
const files = new Map<string, Promise<string[]>>();

/** Échoue si la réponse n'est pas le fichier attendu : erreur HTTP, ou page HTML servie à sa
 *  place (repli SPA sur un fichier disparu après un déploiement). */
async function download(url: string): Promise<string[]> {
  let resp: Response;
  try {
    resp = await fetch(url);
  } catch {
    // Échec réseau ponctuel (service worker qui s'active au premier lancement,
    // réseau qui bascule) : un second essai, sinon le message « Impossible de charger ».
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    resp = await fetch(url);
  }
  const type = resp.headers.get('content-type') ?? '';
  if (!resp.ok || type.includes('text/html')) {
    throw new Error(`[page-template] ${url} : ${resp.status} ${type}`);
  }
  return (await resp.text()).split(PAGE_SEPARATOR);
}

/**
 * Renvoie une fonction qui télécharge le gabarit n° `index` du fichier `url` (une fois, puis
 * gardé en mémoire). Un échec est oublié : la demande suivante réessaie ; le routeur affiche
 * son message « Impossible de charger ».
 */
export function pageTemplate(url: string, index = 0): () => Promise<string> {
  return async () => {
    let pending = files.get(url);
    if (!pending) {
      pending = download(url);
      files.set(url, pending);
      pending.catch(() => files.delete(url));
    }
    const html = (await pending)[index];
    if (html === undefined) throw new Error(`[page-template] ${url} : page ${index} absente`);
    return html;
  };
}
