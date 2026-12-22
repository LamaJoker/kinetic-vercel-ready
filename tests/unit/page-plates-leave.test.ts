/** Chargement de barre quitté pendant la lecture des réglages : aucun $watch posé ensuite. */
import { describe, expect, it, vi } from 'vitest';

const read = vi.hoisted(() => ({ resolve: (_: unknown) => undefined as void }));
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: () =>
    Promise.resolve({
      storage: {
        get: () => new Promise((r) => (read.resolve = r as (_: unknown) => void)),
        set: () => Promise.resolve(),
      },
    }),
}));

import { plates } from '../../apps/web/src/pages/plates.page';

async function open(leave: boolean) {
  const page = plates();
  const watch = vi.fn();
  page.$watch = watch;
  const ready = page.init();
  await Promise.resolve();
  await Promise.resolve();
  if (leave) page.destroy();
  read.resolve({ barKg: 15, targetKg: 80, enabledPlates: [20] });
  await ready;
  return { page, watch };
}

describe('Chargement de barre : lecture des réglages', () => {
  it('page quittée avant la fin : rien n’est surveillé sur le composant détruit', async () => {
    expect((await open(true)).watch).not.toHaveBeenCalled();
  });

  it('page toujours là : réglages repris, changements surveillés', async () => {
    const { page, watch } = await open(false);
    expect([page.barKg, page.targetKg]).toEqual([15, 80]);
    expect(watch.mock.calls.map((c) => c[0])).toEqual(['targetKg', 'barKg']);
  });
});
