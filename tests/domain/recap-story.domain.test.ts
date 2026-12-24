/** Récapitulatif animé : quelles pages, avec quels mots, et rien sans donnée réelle. */
import { describe, expect, it } from 'vitest';
import {
  buildRecap,
  hourProfile,
  recapStory,
  recapTeaser,
  yearStoryPeriod,
  type RecapSession,
} from '@kinetic/core';

const at = (day: string, h = 18) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00`);
const session = (day: string, name: string, kg: number, h = 18): RecapSession => ({
  name,
  startedAt: at(day, h).toISOString(),
  durationMin: 60,
  entries: [
    {
      exerciseId: 'bench',
      sets: [
        { reps: 5, weightKg: 200, kind: 'warmup' },
        { reps: 10, weightKg: kg },
        { reps: 8, weightKg: kg },
      ],
    },
    { exerciseId: name === 'Pull' ? 'row' : 'dip', sets: [{ reps: 10, weightKg: 40 }] },
  ],
});
const YEAR = { kind: 'year', key: '2026' } as const;
const sessions = [
  session('2026-10-05', 'Push', 60),
  session('2026-11-02', 'Push', 62.5),
  session('2026-11-09', 'Pull', 65),
  session('2026-11-16', 'Push', 70, 8),
  session('2027-01-04', 'Legs', 150),
];
const recap = (list = sessions, period: Parameters<typeof buildRecap>[1] = YEAR) =>
  buildRecap(
    { sessions: list, musclesOf: (id) => (id === 'row' ? ['back'] : ['chest', 'triceps']) },
    period,
    at('2026-12-22'),
  );
const nameOf = (id: string) =>
  ({ bench: 'Développé couché', row: 'Rowing', dip: 'Dips' })[id] ?? id;

describe('buildRecap : temps forts', () => {
  it('séance préférée, charge la plus lourde, mois, heure : période seule, sans échauffement', () => {
    const r = recap();
    expect(r.favoriteSession).toEqual({ name: 'Push', count: 3 });
    expect(r.heaviest).toMatchObject({ exerciseId: 'bench', weightKg: 70, reps: 10 });
    expect(r.months).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3, 0]);
    expect(r.usualHour).toBe(18);
    expect(r.reps).toBe(4 * 28);
    expect(r.biggestSession).toMatchObject({ name: 'Push', tonnageKg: 70 * 18 + 400 });
    expect(r.topExercises[0]).toEqual({ exerciseId: 'bench', sessions: 4 });
  });
});

describe('recapStory', () => {
  const story = recapStory(recap(), nameOf);
  const page = (key: string) => story.find((x) => x.key === key)!;

  it('commence par l’année, finit par le partage, une clé par page', () => {
    expect(story[0]).toMatchObject({ key: 'intro', title: '2026' });
    expect(story.at(-1)).toMatchObject({ key: 'fin', end: true, title: 'Cap sur 2027' });
    expect(new Set(story.map((x) => x.key)).size).toBe(story.length);
  });
  it('dit ce qui a été fait', () => {
    expect(page('seances')).toMatchObject({ big: '4', unit: 'séances' });
    expect(page('charge')).toMatchObject({ big: '70', text: 'Développé couché, 10 reps.' });
    expect(page('seance')).toMatchObject({ title: 'Push', text: 'Faite 3 fois.' });
    expect(page('exercices').rows).toHaveLength(3);
    expect(page('muscle')).toMatchObject({ muscles: true });
    expect(page('mois')).toMatchObject({ title: 'Novembre', text: '3 séances en un mois.' });
    expect(page('mois').bars.filter((b) => b.top)).toHaveLength(1);
    expect(page('habitudes').text).toContain('18 h');
    expect(page('progres').big).toMatch(/^\+/);
  });
  it('un disque par page, avec sa statistique ; ni sur l’ouverture ni sur la fin', () => {
    expect(story[0]!.plate).toBe('');
    expect(story.at(-1)!.plate).toBe('');
    for (const x of story.slice(1, -1)) expect(x.plate, x.key).not.toBe('');
    expect(page('seances').plate).toBe('4 séances');
    expect(page('charge').plate).toBe('70 kg max');
    expect(page('seance').plate).toBe('Push × 3');
    expect(page('mois').plate).toBe('Novembre');
    // La plus longue histoire possible tient sur la barre (10 disques de 9 % au plus).
    expect(story.length - 2).toBeLessThanOrEqual(10);
  });
  it('peu de données : moins de pages, jamais de page vide', () => {
    const one = recapStory(recap([sessions[0]!]), nameOf);
    const keys = one.map((x) => x.key);
    for (const k of ['mois', 'seance', 'progres', 'records', 'habitudes'])
      expect(keys).not.toContain(k);
    for (const x of [...one, ...story]) expect(x.big || x.title).not.toBe('');
    expect(recapStory(recap([]), nameOf)).toEqual([]);
  });
  it('un mois : pas de barres par mois, au revoir du mois', () => {
    const month = recapStory(recap(sessions, { kind: 'month', key: '2026-11' }), nameOf);
    expect(month.some((x) => x.key === 'mois')).toBe(false);
    expect(month.at(-1)!.title).toBe('Voilà ton mois de novembre');
    expect(month.at(-1)!.kicker).toBe('Bravo');
    expect(month.at(-1)!.text).toBe('Ton mois, à bout de bras.');
    expect(story.at(-1)!.text).toBe('Ton année, à bout de bras.');
  });
  it('mois le plus fort avec une seule séance : « 1 séance »', () => {
    const one = recapStory(recap(sessions.slice(0, 2)), nameOf);
    expect(one.find((x) => x.key === 'mois')!.text).toBe('1 séance en un mois.');
  });
  it('charges au quart de kilo : jamais arrondies à une charge non soulevée', () => {
    const list = [session('2026-10-05', 'Push', 60), session('2026-10-12', 'Push', 61.25)];
    const quarter = recapStory(recap(list), nameOf);
    const get = (key: string) => quarter.find((x) => x.key === key)!;
    expect(get('charge')).toMatchObject({ big: '61,25', plate: '61,25 kg max' });
    expect(get('records').rows[0]!.value).toBe('61,25 kg × 10');
  });
  it('profil d’après l’heure habituelle', () => {
    expect([6, 10, 13, 15, 18, 22, 2].map((h) => hourProfile(h).title)).toEqual([
      'Lève-tôt',
      'Du matin',
      'Pause de midi',
      'De l’après-midi',
      'Après la journée',
      'Oiseau de nuit',
      'Oiseau de nuit',
    ]);
  });
});

describe('carte de fin d’année sur l’accueil', () => {
  it('du 20 décembre au 10 janvier', () => {
    expect(yearStoryPeriod(at('2026-12-19'))).toBeNull();
    expect(yearStoryPeriod(at('2026-12-20'))?.key).toBe('2026');
    expect(yearStoryPeriod(at('2027-01-10'))?.key).toBe('2026');
    expect(yearStoryPeriod(at('2027-01-11'))).toBeNull();
  });
  it('proposée avec 3 séances, jusqu’à ce que l’histoire soit vue', () => {
    const now = at('2026-12-22');
    expect(recapTeaser(now, sessions)).toMatchObject({
      title: 'Ton année 2026 en mouvement',
      href: '/bilan?periode=2026&histoire=1',
    });
    expect(recapTeaser(now, sessions, '2026')).toBeNull();
    expect(recapTeaser(now, sessions, '2025')).not.toBeNull();
    expect(recapTeaser(now, sessions.slice(0, 2))).toBeNull();
  });
});
