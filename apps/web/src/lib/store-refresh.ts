/**
 * Stores globaux (XP, routine, nutrition, récompenses, avatar) rechargés quand leurs données
 * changent hors de l'écran :
 *  - autre base ouverte (`EVENT_DEPS_READY` : connexion, autre compte, retour de
 *    connexion sur mobile, sans rechargement de page) : tout est relu, sinon l'accueil
 *    montrait l'XP et la routine du compte précédent ;
 *  - synchro ou autre onglet (`EVENT_SYNC_APPLIED`, avec les clés modifiées) : seuls
 *    les stores concernés sont relus (un repas ajouté sur la tablette apparaît sur le
 *    téléphone sans relancer l'app). Une séance, une routine de mobilité ou une tâche faite
 *    là-bas compte aussi dans la série de jours, recomptée ici (`streak`, lib/streak.ts).
 * Les relectures d'un même lot d'événements sont regroupées.
 */
import { STORAGE_KEYS } from '@kinetic/core';
import { getDeps } from '../deps';
import { syncStreak } from './streak';

type StoreName = 'xp' | 'vitalite' | 'nutrition' | 'rewards' | 'auth' | 'streak';
type GetStore = (name: StoreName) => unknown;

const NUTRITION_LOG_PREFIX = STORAGE_KEYS.NUTRITION_LOG('');
const VITALITE_DONE_PREFIX = STORAGE_KEYS.VITALITE_DONE('');

/** Stores dont une clé a changé ; liste absente ou vide = tous (lot inconnu). */
export function storesTouchedBy(keys: unknown): Set<StoreName> {
  const all = new Set<StoreName>(['xp', 'vitalite', 'nutrition', 'rewards', 'auth', 'streak']);
  if (!Array.isArray(keys) || keys.length === 0) return all;
  const out = new Set<StoreName>();
  for (const k of keys) {
    if (typeof k !== 'string') return all;
    if (
      k === STORAGE_KEYS.MOBILITY_LOG ||
      k.startsWith(STORAGE_KEYS.TRAINING_SESSION_PREFIX) ||
      k.startsWith(VITALITE_DONE_PREFIX)
    )
      out.add('streak');
    if (k === STORAGE_KEYS.XP || k === STORAGE_KEYS.STREAK) out.add('xp');
    else if (
      k === STORAGE_KEYS.VITALITE_CUSTOM_TASKS ||
      k === STORAGE_KEYS.VITALITE_HIDDEN_TASKS ||
      k === STORAGE_KEYS.VITALITE_TASK_EDITS ||
      k === STORAGE_KEYS.VITALITE_INTERVAL_LAST_DONE ||
      k === STORAGE_KEYS.WELLNESS_WATER_PREFS || // « Boire 2,75 L d'eau »
      k.startsWith(VITALITE_DONE_PREFIX)
    )
      out.add('vitalite');
    else if (
      k === STORAGE_KEYS.NUTRITION_PLAN ||
      k === STORAGE_KEYS.NUTRITION_UNLOGGABLE ||
      k.startsWith(NUTRITION_LOG_PREFIX)
    )
      out.add('nutrition');
    else if (
      k === STORAGE_KEYS.REWARDS_FREEZE_TOKENS ||
      k === STORAGE_KEYS.REWARDS_FREEZE_WEEK ||
      k === STORAGE_KEYS.REWARDS_THEME
    )
      out.add('rewards');
    else if (k === STORAGE_KEYS.PROFILE || k === STORAGE_KEYS.AVATAR) out.add('auth');
  }
  return out;
}

async function reloadStore(name: StoreName, getStore: GetStore): Promise<void> {
  if (name === 'streak') {
    await syncStreak((await getDeps()).storage);
    return;
  }
  const s = getStore(name) as
    | {
        init?: (withHealth?: boolean) => unknown;
        reload?: () => unknown;
        loadProfile?: () => unknown;
        day?: string;
        showDay?: (d: string) => unknown;
      }
    | undefined;
  if (!s) return;
  if (name === 'xp') await s.reload?.();
  else if (name === 'auth')
    await s.loadProfile?.(); // prénom et photo de l'avatar, rien de la session
  else if (name === 'nutrition') {
    // Jour passé affiché dans Nutrition : il reste affiché, relu lui aussi.
    const day = s.day;
    await s.init?.();
    if (day) await s.showDay?.(day);
  } else if (name === 'vitalite')
    await s.init?.(false); // sans relire Santé (écrit)
  else await s.init?.();
}

/** Installe les écouteurs ; renvoie « tout relire » (base changée avant l'installation). */
export function installStoreRefresh(target: Window, getStore: GetStore): () => void {
  let pending = new Set<StoreName>();
  let scheduled = false;
  const schedule = (names: Set<StoreName>): void => {
    for (const n of names) pending.add(n);
    if (scheduled || pending.size === 0) return;
    scheduled = true;
    setTimeout(() => {
      const batch = pending;
      pending = new Set();
      scheduled = false;
      for (const name of batch) {
        Promise.resolve(reloadStore(name, getStore)).catch((err) =>
          console.warn(`[store-refresh] ${name} reload failed:`, err),
        );
      }
    }, 0);
  };
  target.addEventListener(STORAGE_KEYS.EVENT_DEPS_READY, () => schedule(storesTouchedBy(null)));
  target.addEventListener(STORAGE_KEYS.EVENT_SYNC_APPLIED, (e: Event) =>
    schedule(storesTouchedBy((e as CustomEvent<{ keys?: unknown }>).detail?.keys)),
  );
  return () => schedule(storesTouchedBy(null));
}
