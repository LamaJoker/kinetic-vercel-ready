/**
 * Mouvement entre écrans, façon iOS (logique pure + état partagé du routeur).
 *
 * Le routeur (router.ts) choisit un « sens » pour chaque navigation et le pose
 * sur <html data-k-nav="…"> pendant une View Transition ; native-feel.css
 * l'anime :
 *   forward : l'écran suivant glisse depuis la droite par-dessus le précédent,
 *             qui recule d'un tiers (parallaxe) et s'estompe légèrement ;
 *   back    : mouvement inverse ;
 *   tab     : simple fondu court (changement d'onglet, comme iOS) ;
 *   swipe   : après le geste « retour » (native-gestures.ts) : l'écran courant est déjà
 *             sorti sous le doigt, la copie du précédent s'efface devant la vraie page ;
 *   none    : pas d'animation (premier rendu, redirection).
 * Le sens avant / arrière d'un popstate est déduit d'un index rangé dans
 * history.state (kIdx), incrémenté à chaque pushState du routeur.
 */

import { STORAGE_KEYS } from '@kinetic/core';

export type NavDirection = 'forward' | 'back' | 'tab' | 'swipe' | 'none';
export type NavKind = 'push' | 'replace' | 'pop' | 'initial';

/** Écrans racines : un par onglet de la barre (Corps = poids + mensurations + photos ;
 *  Récup = routine + mobilité). */
export const ROOT_TABS: readonly string[] = [
  '/',
  '/seances',
  '/nutrition',
  '/bodyweight',
  '/mensurations',
  '/photos',
  '/vitalite',
  '/mobilite',
  '/profile',
];

/** Écrans plein cadre : on les enchaîne en fondu, jamais en glissé. */
const FULLSCREEN: readonly string[] = ['/onboarding', '/login', '/auth-callback', '/auth/callback'];

/** Pages de l'onglet « Nutrition » de la barre du bas : journal du jour et historique. */
export function isNutritionTab(path: string): boolean {
  return ['/nutrition', '/nutrition-historique'].includes(normalize(path));
}

/** Pages de l'onglet « Corps » de la barre du bas : Poids, Mensurations, Photos de progrès. */
export function isBodyTab(path: string): boolean {
  return ['/bodyweight', '/mensurations', '/photos'].includes(normalize(path));
}

/** Pages de l'onglet « Récup » de la barre du bas : Routine (/vitalite) et Mobilité. */
export function isRecupTab(path: string): boolean {
  return ['/vitalite', '/mobilite'].includes(normalize(path));
}

/** Sous-pages de l'onglet « Séances » : tout ce qui touche à l'entraînement. */
const TRAINING_PAGES: readonly string[] = [
  '/seances',
  '/exercices',
  '/modele',
  '/program',
  '/programs',
  '/progression',
  '/records',
  '/bilan',
  '/outils',
  '/plates',
  '/minuteurs',
];

/** Sous-pages de l'onglet « Profil » : compte, amis, récompenses, aide. */
const PROFILE_PAGES: readonly string[] = [
  '/profile',
  '/achievements',
  '/amis',
  '/ami',
  '/glossaire',
  '/explorer',
];

/** Pages de l'onglet « Séances » de la barre du bas. */
export function isTrainingTab(path: string): boolean {
  return TRAINING_PAGES.includes(normalize(path));
}

/** Pages de l'onglet « Profil » de la barre du bas. */
export function isProfileTab(path: string): boolean {
  return PROFILE_PAGES.includes(normalize(path));
}

export function isRootTab(path: string): boolean {
  return ROOT_TABS.includes(normalize(path));
}

/** Écran racine en tenant compte de la requête : les fiches de Mobilité (/mobilite?routine=…,
 *  ?exo=…, ?tous=1, ?test=…) et le lecteur (…&lecture=1) sont des sous-écrans, le geste
 *  « retour » y reste permis. */
export function isRootScreen(path: string, search = ''): boolean {
  return (
    isRootTab(path) && !(isRecupTab(path) && /[?&](routine|exo|tous|test|lecture)=/.test(search))
  );
}

function normalize(path: string): string {
  const p = (path || '/').split('?')[0]!.split('#')[0]!;
  return p.length > 1 ? p.replace(/\/+$/, '') : p;
}

/**
 * Sens d'animation d'une navigation de `from` vers `to`.
 * `fromIdx` / `toIdx` : index d'historique (history.state.kIdx), utiles au popstate.
 */
export function navDirection(
  from: string,
  to: string,
  kind: NavKind,
  fromIdx?: number | null,
  toIdx?: number | null,
): NavDirection {
  const a = normalize(from);
  const b = normalize(to);
  if (kind === 'initial' || a === b) return 'none';
  if (FULLSCREEN.includes(a) || FULLSCREEN.includes(b)) return 'tab';
  // Entre onglets racines (dont les segments de Corps : Poids | Mensurations | Photos).
  if (isRootTab(a) && isRootTab(b)) return 'tab';
  if (kind === 'replace') return 'tab';
  if (kind === 'pop') {
    if (typeof fromIdx !== 'number' || typeof toIdx !== 'number' || fromIdx === toIdx) {
      return 'tab';
    }
    return toIdx < fromIdx ? 'back' : 'forward';
  }
  // push : vers un onglet racine (appui dans la barre) = changement d'onglet.
  return isRootTab(b) ? 'tab' : 'forward';
}

// ─── État partagé routeur ↔ gestes ─────────────────────────────────────────

let historyIdx = 0;
let forcedNext: NavDirection | null = null;

/** Index de l'entrée d'historique courante (0 = première page de la session). */
export function currentHistoryIdx(): number {
  return historyIdx;
}

export function setHistoryIdx(idx: number): void {
  historyIdx = idx;
}

/** Lit kIdx dans un history.state quelconque (null si absent). */
export function readHistoryIdx(state: unknown): number | null {
  const v = (state as { kIdx?: unknown } | null)?.kIdx;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Le geste « retour » impose le sens de la navigation qu'il déclenche. */
export function forceNextDirection(dir: NavDirection): void {
  forcedNext = dir;
}

/** Consomme le sens imposé (une seule fois). */
export function takeForcedDirection(): NavDirection | null {
  const d = forcedNext;
  forcedNext = null;
  return d;
}

/**
 * Vrai si l'utilisateur a demandé à réduire les animations, ou pendant un parcours
 * automatique (`data-autotest` sur <html>, lib/autotest.ts) : ni View Transition ni
 * animation pilotée en JS dans les émulateurs.
 */
export function prefersReducedMotion(): boolean {
  try {
    return (
      globalThis.document?.documentElement?.hasAttribute?.('data-autotest') === true ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

// ─── Écran précédent pendant le geste « retour » ───────────────────────────
// Le routeur note le chemin de chaque entrée d'historique (index kIdx) et, quand
// le geste est disponible (iOS), garde une copie figée du DOM de chaque page
// quittée. native-gestures.ts l'affiche derrière la page pendant le glissement.

const pathsByIdx = new Map<number, string>();
const snapshots = new Map<string, HTMLElement>();
const MAX_SNAPSHOTS = 6;
let snapshotsOn = false;

/** Mémorise le chemin d'une entrée d'historique. */
export function rememberPath(idx: number, path: string): void {
  pathsByIdx.set(idx, normalize(path));
  saveNavMemory();
}

/**
 * Bouton « Retour » d'une page (`.k-back`) : vrai si l'écran précédent de l'historique est
 * un écran de l'app, différent de celui-ci (on y revient, comme le geste retour). Sinon
 * (lien ouvert directement, raccourci, notification) le lien suit son `href` habituel.
 */
export function backGoesToPrevious(
  idx: number,
  current: string,
  previous: string | undefined,
): boolean {
  return idx > 0 && previous !== undefined && previous !== normalize(current);
}

// Hauteur de défilement de chaque entrée d'historique : « Retour » rouvre la page là où
// on l'avait laissée, au lieu de la reprendre tout en haut.
const scrollByIdx = new Map<number, number>();

export function rememberScroll(idx: number, top: number): void {
  scrollByIdx.set(idx, Math.max(0, Math.round(top)));
  saveNavMemory();
}

/** Entrée neuve (ou remplacée) : elle commence en haut. */
export function forgetScroll(idx: number): void {
  scrollByIdx.delete(idx);
  saveNavMemory();
}

export function scrollAt(idx: number): number {
  return scrollByIdx.get(idx) ?? 0;
}

/**
 * Copie dans sessionStorage : l'app peut se recharger en cours de visite (fichier non
 * chargé, onglet déchargé par iOS) alors que l'historique du navigateur, lui, reste.
 */
function saveNavMemory(): void {
  try {
    const memory = { paths: [...pathsByIdx], tops: [...scrollByIdx] };
    sessionStorage.setItem(STORAGE_KEYS.NAV_MEMORY, JSON.stringify(memory));
  } catch {
    /* stockage indisponible : mémoire de la page seulement */
  }
}

/** Au démarrage, si l'entrée d'historique est déjà connue (rechargement) : tout reprendre. */
export function restoreNavMemory(): void {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEYS.NAV_MEMORY) ?? '{}') as {
      paths?: unknown;
      tops?: unknown;
    };
    for (const [idx, path] of (raw.paths ?? []) as Array<[unknown, unknown]>) {
      if (typeof idx === 'number' && typeof path === 'string') pathsByIdx.set(idx, path);
    }
    for (const [idx, top] of (raw.tops ?? []) as Array<[unknown, unknown]>) {
      if (typeof idx === 'number' && typeof top === 'number') scrollByIdx.set(idx, top);
    }
  } catch {
    /* absente ou illisible : « Retour » suit le lien habituel, en haut de page */
  }
}

/** Chemin connu d'une entrée d'historique (undefined si inconnu). */
export function pathAt(idx: number): string | undefined {
  return pathsByIdx.get(idx);
}

/** Active la copie des pages quittées (seulement là où le geste existe). */
export function enableSnapshots(on = true): void {
  snapshotsOn = on;
  if (!on) snapshots.clear();
}

export function snapshotsEnabled(): boolean {
  return snapshotsOn;
}

/** Range la copie d'une page quittée (les plus anciennes sont oubliées). */
export function storeSnapshot(path: string, el: HTMLElement): void {
  if (!snapshotsOn) return;
  const key = normalize(path);
  snapshots.delete(key);
  snapshots.set(key, el);
  while (snapshots.size > MAX_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value;
    if (oldest === undefined) break;
    snapshots.delete(oldest);
  }
}

export function getSnapshot(path: string): HTMLElement | undefined {
  return snapshots.get(normalize(path));
}

/** Émis (window) par le routeur juste avant de remplacer la page affichée. */
export const PAGE_SWAP_EVENT = 'k-page-swap';

/**
 * Émis (window) par le routeur une fois la nouvelle page posée : remise en haut
 * de page et focus faits. Une page qui veut défiler ailleurs le fait après.
 */
export const PAGE_SETTLED_EVENT = 'k-page-settled';
