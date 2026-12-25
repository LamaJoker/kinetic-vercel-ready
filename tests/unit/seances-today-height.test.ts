/**
 * Carte « Séance du jour » de Séances : lue après coup, elle grandit (nom ou jour sur deux
 * lignes) et décale le reste. Au retour sur une page laissée plus bas, elle est là d'emblée,
 * même si le programme se relit lentement ; en haut de page, seul le jour est repris.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { DayDecision } from '@kinetic/core';

const TEMPLATE = {
  id: 'haut',
  name: 'Haut du corps A',
  createdAt: '2026-01-01T00:00:00Z',
  exercises: [{ exerciseId: 'bp', sets: 3, targetReps: 8, targetRpe: 8 }],
};
const ADVICE: DayDecision = {
  verdict: 'normale',
  titre: 'Séance normale',
  texte: 'Tout va bien : tu peux y aller.',
  choix: 'normal',
  conseil: false,
  semaine: false,
};
let when = 'vendredi';
let made = false;
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: async () => ({
    storage: {
      get: async () => null,
      set: async () => {},
      remove: async () => {},
      keys: async () => [],
    },
  }),
}));
vi.mock('../../apps/web/src/lib/today-session.js', () => ({
  todaySession: vi.fn(async () => ({ session: TEMPLATE, when })),
}));
vi.mock('../../apps/web/src/lib/coach.js', async (original) => ({
  ...(await original<object>()),
  readCoachToday: async () => null,
  readDay: async () => ADVICE,
}));

const { seances } = await import('../../apps/web/src/pages/seances.page.js');
const { todaySession } = await import('../../apps/web/src/lib/today-session.js');
const { currentHistoryIdx, forgetScroll, rememberScroll } =
  await import('../../apps/web/src/lib/nav-motion.js');

const open = () => {
  const page = seances();
  page.loading = false;
  const other = { ...TEMPLATE, id: 'autre', name: 'Autre' };
  page.templates = made ? [other] : [TEMPLATE, other];
  return page;
};
const card = (page: ReturnType<typeof open>) => [
  page.todayKicker(),
  page.todayName(),
  page.todayDetail(),
  page.todayTitle(),
  page.todayText(),
  page.todayCoach(),
];
/** Une visite : la carte au premier affichage, puis une fois le programme lu. */
async function visit() {
  const page = open();
  const first = card(page);
  await page._loadToday();
  return [first, card(page)] as const;
}
const FULL = [
  'Prochaine séance : vendredi',
  'Haut du corps A',
  '1 exercice, 3 séries',
  ADVICE.titre,
  ADVICE.texte,
  true,
];

beforeEach(() => {
  forgetScroll(currentHistoryIdx());
  when = 'vendredi';
  made = false;
});

it('page neuve : seul le jour est repris de la dernière visite, puis il suit le programme', async () => {
  const kickers = async () => (await visit()).map(([kicker]) => kicker);
  const later = 'Prochaine séance : vendredi';
  expect(await visit()).toEqual([['Séance du jour', '', '', '', '', true], FULL]);
  expect(await visit()).toEqual([[later, '', '', '', '', true], FULL]);
  when = '';
  expect(await kickers()).toEqual([later, 'Séance du jour']);
  expect(await kickers()).toEqual(['Séance du jour', 'Séance du jour']);
});

it.each([false, true])(
  'retour plus bas dans la page : la carte entière est là d’emblée (sans modèle : %s)',
  async (without) => {
    made = without;
    await visit();
    rememberScroll(currentHistoryIdx(), 900);
    expect(await visit()).toEqual([FULL, FULL]);
  },
);

it('retour pendant une séance, puis séance abandonnée : la carte est relue', async () => {
  await visit();
  rememberScroll(currentHistoryIdx(), 900);
  const target = {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  };
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', target);
  const page = open();
  page.currentSession = { id: 's', name: 'x', startedAt: '2026-12-25T10:00:00Z', entries: [] };
  const watched: Array<() => void> = [];
  Object.assign(page, { $watch: (key: string, cb: () => void) => watched.push(cb) && key });
  vi.mocked(todaySession).mockClear();
  await page._loadToday(); // séance en cours : rien à lire
  page._watchActiveSession();
  expect(todaySession).not.toHaveBeenCalled();
  page.currentSession = null;
  watched.forEach((cb) => cb());
  await vi.waitFor(() => expect(todaySession).toHaveBeenCalledTimes(1));
  vi.unstubAllGlobals();
});
