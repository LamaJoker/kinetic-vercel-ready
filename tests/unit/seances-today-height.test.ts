/**
 * Carte « Séance du jour » de Séances : « Prochaine séance : vendredi » prend une ligne de plus.
 * Au retour sur la page, cette ligne est là dès le premier affichage : la hauteur quittée se
 * retrouve au pixel près, même si le programme se relit lentement.
 */
import { expect, it, vi } from 'vitest';

const TEMPLATE = {
  id: 'push',
  name: 'Push A',
  createdAt: '2026-01-01T00:00:00Z',
  exercises: [{ exerciseId: 'bp', sets: 3, targetReps: 8, targetRpe: 8 }],
};
let when = 'vendredi';
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: async () => ({ storage: {} }) }));
vi.mock('../../apps/web/src/lib/today-session.js', () => ({
  todaySession: async () => ({ session: TEMPLATE, when }),
}));
vi.mock('../../apps/web/src/lib/coach.js', () => ({
  readCoachToday: async () => null,
  readDay: async () => null,
}));

const { seances } = await import('../../apps/web/src/pages/seances.page.js');

/** Une visite : la ligne au premier affichage, puis une fois le programme lu. */
async function visit(): Promise<string[]> {
  const page = seances();
  page.loading = false;
  page.templates = [TEMPLATE];
  const first = page.todayKicker();
  await page._loadToday();
  return [first, page.todayKicker()];
}

it('au retour, la ligne du jour est écrite d’emblée ; relue, elle suit le programme', async () => {
  const later = 'Prochaine séance : vendredi';
  expect(await visit()).toEqual(['Séance du jour', later]);
  expect(await visit()).toEqual([later, later]);
  when = '';
  expect(await visit()).toEqual([later, 'Séance du jour']);
  expect(await visit()).toEqual(['Séance du jour', 'Séance du jour']);
});
