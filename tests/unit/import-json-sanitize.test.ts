/**
 * Restauration d'une sauvegarde JSON abîmée ou éditée à la main : les séances sont
 * nettoyées avant d'être écrites, pour qu'aucun total n'affiche « NaN kg » et
 * qu'aucune date illisible n'entre dans l'historique.
 */
import { describe, expect, it } from 'vitest';
import { parseKineticJson } from '../../apps/web/src/lib/training/import.js';

const json = (sessions: unknown[]) => JSON.stringify({ sessions, exercises: [] });
const good = {
  id: 's1',
  name: 'Push',
  startedAt: '2026-12-01T18:00:00.000Z',
  endedAt: '2026-12-01T19:00:00.000Z',
  entries: [
    {
      exerciseId: 'bench',
      sets: [
        { setIndex: 0, reps: 8, weightKg: 80, rpe: 8, performedAt: '2026-12-01T18:10:00.000Z' },
      ],
    },
  ],
};

describe('parseKineticJson — séances nettoyées', () => {
  it('une séance saine est gardée à l’identique', () => {
    expect(parseKineticJson(json([good])).sessions).toEqual([good]);
  });

  it('date de début illisible ou identifiant vide : séance ignorée', () => {
    const out = parseKineticJson(
      json([{ ...good, id: 'a', startedAt: 'hier' }, { ...good, id: '' }, good]),
    ).sessions;
    expect(out.map((s) => s.id)).toEqual(['s1']);
  });

  it('nombres en texte relus, illisibles ou négatifs ramenés à 0 : jamais de NaN', () => {
    const broken = {
      ...good,
      endedAt: 'jamais',
      entries: [
        null,
        { sets: [] }, // sans exerciseId
        {
          exerciseId: 'bench',
          sets: [
            { reps: '10', weightKg: '82.5', rpe: '9', performedAt: 'x' },
            { reps: null, weightKg: -20, rpe: 42 },
            'pas une série',
            { reps: 0, weightKg: 0, rpe: 0, durationSec: 'abc', distanceM: '40' },
          ],
        },
      ],
    };
    const [s] = parseKineticJson(json([broken])).sessions;
    expect(s).toBeDefined();
    expect('endedAt' in s!).toBe(false);
    expect(s!.entries).toHaveLength(1);
    const sets = s!.entries[0]!.sets;
    expect(sets).toHaveLength(3);
    expect(sets[0]).toMatchObject({ setIndex: 0, reps: 10, weightKg: 82.5, rpe: 9 });
    expect(sets[0]!.performedAt).toBe(good.startedAt);
    expect(sets[1]).toMatchObject({ setIndex: 1, reps: 0, weightKg: 0, rpe: 10 });
    expect(sets[2]).toMatchObject({ rpe: 0, distanceM: 40 });
    expect('durationSec' in sets[2]!).toBe(false);
    const tonnage = sets.reduce((t, x) => t + x.reps * x.weightKg, 0);
    expect(Number.isFinite(tonnage)).toBe(true);
  });

  it('champs inconnus gardés (sauvegarde d’une version plus récente)', () => {
    const future = { ...good, mood: 'top', entries: [{ ...good.entries[0], note: 'ok' }] };
    const [s] = parseKineticJson(json([future])).sessions;
    expect(s).toMatchObject({ mood: 'top' });
    expect(s!.entries[0]).toMatchObject({ note: 'ok' });
  });
});
