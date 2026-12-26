/**
 * tests/e2e/support/demo.ts — chargement de la démo, partagé par les specs.
 *
 * « Voir la démo » écrit les données puis recharge la page (`fullReload('/')` :
 * écritures attendues, bases fermées, `location.replace`). Attendre le NOUVEAU document
 * avant toute navigation : sinon un `goto` peut être interrompu par lui
 * (« Navigation … is interrupted by another navigation to / », vu sous WebKit).
 */
import { expect, type Page } from '@playwright/test';

const BASE = 'http://localhost:3000';

/**
 * Erreur de page sans rapport avec l'app : WebKit signale ainsi une requête annulée par
 * une navigation (catalogue d'exercices préchargé, puis rechargement de la page).
 */
export function isIgnorablePageError(message: string): boolean {
  // Nos propres fichiers seulement : un vrai refus d'un service extérieur doit faire échouer.
  return /^\S*\/localhost:\d+\/\S+ due to access control checks/.test(message);
}

/**
 * « Maintenant » des parcours avec la démo : un mercredi à midi. La démo (8 semaines de
 * séances, repas, pesées) est générée par rapport au jour courant ; sans date fixe, un
 * parcours pouvait échouer seulement le vendredi, le lundi ou vers minuit.
 */
export const DEMO_NOW = new Date('2026-12-16T12:00:00');

/**
 * `DEMO_NOW` sans l'horloge simulée (`page.clock`), qui rejoue aussi les images : un bloc retiré
 * avec l'affichage d'une page y reste une image de trop. À appeler avant d'ouvrir la page, puis
 * `ownClock` ; seule la date change, minuteurs et images restent les vrais. Demandée plusieurs fois
 * pour une page, elle n'est décalée qu'une.
 */
export async function setDemoDate(page: Page): Promise<void> {
  await page.addInitScript((shift) => {
    const RealDate = Date;
    if ('shifted' in RealDate) return;
    window.Date = class extends RealDate {
      static readonly shifted = true;
      constructor(...args: [number]) {
        super(...(args.length ? args : ([RealDate.now() + shift] as [number])));
      }
      static override now(): number {
        return RealDate.now() + shift;
      }
    } as unknown as DateConstructor;
  }, DEMO_NOW.getTime() - Date.now());
}

/**
 * Clique « Voir la démo » (page d'onboarding affichée) et attend la page rechargée.
 * Horloge de la page installée à `DEMO_NOW` (le temps continue de s'écouler : minuteurs
 * et chronos fonctionnent) ; un parcours peut la régler ensuite (`page.clock`).
 * `ownClock` : le parcours a déjà installé SA propre horloge (ex. 23 h 59 pour minuit),
 * on ne la remplace pas. `origin` : autre adresse que le build invité (faux serveur).
 */
export async function clickDemoAndWaitForReload(
  page: Page,
  opts: { ownClock?: boolean; origin?: string } = {},
): Promise<void> {
  if (!opts.ownClock) await page.clock.install({ time: DEMO_NOW });
  await reloadedBy(page, () => page.getByRole('button', { name: 'Voir la démo' }).click());
  await page.waitForURL(`${opts.origin ?? BASE}/`, { timeout: 15_000 });
}

/**
 * Démo chargée → elle passe pour de vraies données : sa liste est retirée, puis l'app relancée.
 * Pour les parcours que la démo n'a pas (rappel de sauvegarde…).
 */
export async function demoAsRealData(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open('kinetic-guest');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').delete('kinetic:demo:manifest');
          tx.oncomplete = () => {
            open.result.close();
            done();
          };
          tx.onerror = () => fail(tx.error);
        };
      }),
  );
  await reloadedBy(page, () => page.reload());
}

/**
 * Lance `action` (qui provoque un rechargement complet de l'app) et attend que le NOUVEAU
 * document soit chargé. Un marqueur posé dans le document actuel ne disparaît qu'avec lui :
 * ni l'URL (le routeur peut déjà y être passé sans recharger) ni un événement `load` (celui
 * du document actuel peut arriver en retard sous WebKit) ne prouvent le rechargement ;
 * sans cela, le `goto` suivant était interrompu par lui.
 */
export async function reloadedBy(page: Page, action: () => Promise<unknown>): Promise<void> {
  await page.evaluate(() => {
    (window as Window & { __kineticBeforeReload?: boolean }).__kineticBeforeReload = true;
  });
  await action();
  await expect
    .poll(() => stateAfterReload(page), { timeout: 15_000, intervals: [100] })
    .toBe(READY);
}

const READY = 'prête';

/**
 * Où en est la page rechargée : un échec le dit. Question courte, reposée par l'horloge :
 * `waitForFunction` attend les images de la page, que WebKit sans carte graphique espace
 * parfois d'une seconde.
 */
async function stateAfterReload(page: Page): Promise<string> {
  try {
    return await page.evaluate((ready) => {
      if ((window as Window & { __kineticBeforeReload?: boolean }).__kineticBeforeReload)
        return 'pas rechargée';
      if (document.readyState !== 'complete') return 'en chargement';
      // Routeur démarré (son repère d'historique est posé) : il ne réécrira plus l'URL.
      const state = window.history.state as { kIdx?: unknown } | null;
      return typeof state?.kIdx === 'number' ? ready : 'routeur pas démarré';
    }, READY);
  } catch {
    return 'entre deux documents';
  }
}
