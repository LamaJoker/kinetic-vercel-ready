/**
 * Changement de page demandé par un parcours. WebKit présente une requête coupée par ce
 * changement (ex. fil des amis encore en chargement) comme un refus du serveur : « … due to
 * access control checks ». Écarté seulement PENDANT ce changement : un vrai refus, à tout
 * autre moment, fait toujours échouer le parcours.
 */
import type { Page } from '@playwright/test';

const leaving = new WeakSet<Page>();

export async function visit(page: Page, url: string): Promise<void> {
  leaving.add(page);
  try {
    await page.goto(url);
  } finally {
    leaving.delete(page);
  }
}

/** Rechargement demandé par un parcours : même coupure possible (synchro en vol). */
export async function reload(page: Page): Promise<void> {
  leaving.add(page);
  try {
    await page.reload();
  } finally {
    leaving.delete(page);
  }
}

export function cutByVisit(page: Page, message: string): boolean {
  return leaving.has(page) && / due to access control checks/.test(message);
}
