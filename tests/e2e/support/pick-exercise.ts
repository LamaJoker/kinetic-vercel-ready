/** Choisir un exercice dans le sélecteur commun (Séances, séance passée, modèle). */
import type { Page } from '@playwright/test';

export const exerciseSearch = (page: Page) =>
  page.getByRole('searchbox', { name: 'Chercher un exercice à ajouter' }).filter({ visible: true });

/** Tape `query`, puis touche l'exercice d'identifiant `id` (sinon le premier résultat). */
export async function pickExercise(page: Page, query: string, id?: string): Promise<void> {
  await exerciseSearch(page).fill(query);
  const results = page.getByTestId('exercise-results').filter({ visible: true });
  await results
    .locator(id ? `[data-exercise="${id}"]` : '[data-exercise]')
    .first()
    .click();
}
