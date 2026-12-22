/**
 * Politique de sécurité (CSP) inscrite dans la page elle-même, au build.
 *
 * Le site la reçoit en en-tête (vercel.json) ; l'app installée n'a pas d'en-tête et pouvait
 * donc contacter n'importe quel serveur. Source unique : vercel.json. Différences :
 *  - Supabase : l'adresse exacte du projet, pas tout `*.supabase.co` ;
 *  - api.github.com : dernière version publiée (lib/app-update.ts) ; le site ne l'appelle
 *    pas et son en-tête, qui s'ajoute à cette balise, le refuse toujours ;
 *  - `capacitor://localhost` : origine de l'app iPhone, en plus de `'self'` ;
 *  - `frame-ancestors` (ignoré dans une balise) et `upgrade-insecure-requests` (casserait
 *    le site servi en http://localhost pendant les tests) sont retirés.
 * Garmin passe par le HTTP natif, hors de la page : il n'a pas à figurer ici.
 */
import type { Plugin } from 'vite';
import vercel from '../../vercel.json';

const SUPABASE = /^(https|wss):\/\/\*\.supabase\.co$/;
const DROPPED = new Set(['frame-ancestors', 'upgrade-insecure-requests']);
const IOS_ORIGIN = 'capacitor://localhost';
const RELEASES_API = 'https://api.github.com';

export function siteCsp(): string {
  const found = vercel.headers
    .flatMap((h) => h.headers)
    .find((h) => h.key === 'Content-Security-Policy');
  if (!found) throw new Error('CSP introuvable dans vercel.json');
  return found.value;
}

/**
 * Origine du projet ; null sans projet configuré. Adresse mal saisie : le build s'arrête,
 * plutôt que de livrer une app coupée de son cloud sans le dire.
 */
function originOf(url: string | undefined): string | null {
  if (!url?.trim()) return null;
  const { protocol, origin, hostname } = new URL(url);
  if (protocol !== 'https:' && hostname !== 'localhost' && hostname !== '127.0.0.1')
    throw new Error('[csp] VITE_SUPABASE_URL doit être en https');
  return origin;
}

/** CSP de la page à partir de celle du site ; sans projet Supabase, aucun hôte Supabase. */
export function pageCsp(site: string, supabaseUrl: string | undefined): string {
  const project = originOf(supabaseUrl);
  const source = (s: string): string[] => {
    const scheme = SUPABASE.exec(s)?.[1];
    if (scheme) return project ? [scheme === 'wss' ? project.replace(/^http/, 'ws') : project] : [];
    return s === "'self'" ? [s, IOS_ORIGIN] : [s];
  };
  return site
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .filter(([name]) => name && !DROPPED.has(name))
    .map(([name, ...sources]) => {
      const kept = sources.flatMap(source);
      if (name === 'connect-src') kept.push(RELEASES_API);
      return [name, ...kept].join(' ');
    })
    .join('; ');
}

/** Première balise de <head> après l'encodage : s'applique à tout ce qui suit. */
export function withPageCsp(html: string, csp: string): string {
  const charset = '<meta charset="UTF-8" />';
  if (!html.includes(charset)) throw new Error('[csp] balise charset introuvable');
  return html.replace(
    charset,
    () => `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
  );
}

export function pageCspPlugin(): Plugin {
  let supabaseUrl: string | undefined;
  return {
    name: 'kinetic-page-csp',
    apply: 'build',
    configResolved(config) {
      supabaseUrl = config.env['VITE_SUPABASE_URL'] as string | undefined;
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html) => withPageCsp(html, pageCsp(siteCsp(), supabaseUrl)),
    },
  };
}
