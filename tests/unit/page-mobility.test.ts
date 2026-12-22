/**
 * Page Récup › Mobilité : écrans portés par la requête, liste filtrée, fiches, lecteur
 * guidé (transitions, côtés, répétitions, pause), journal et suppression avec tombstone.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  STORAGE_KEYS,
  itemTombstoneKey,
  routineDurationSec,
  getMobilityRoutine,
} from '@kinetic/core';

const store = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : null)),
  set: vi.fn(async (k: string, v: unknown) => void store.set(k, structuredClone(v))),
  setMany: vi.fn(async (writes: Array<{ key: string; value: unknown }>) => {
    for (const w of writes) store.set(w.key, structuredClone(w.value));
  }),
  remove: vi.fn(async (k: string) => void store.delete(k)),
  keys: vi.fn(async () => [...store.keys()]),
};
let nextId = 0;
const idGen = { newId: vi.fn(() => `log-${++nextId}`) };
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage, idGen }) }));
vi.mock('../../apps/web/src/lib/haptics', () => ({
  hapticLight: vi.fn(),
  hapticMedium: vi.fn(),
  hapticHeavy: vi.fn(),
  hapticSuccess: vi.fn(),
}));
const audio = vi.hoisted(() => ({
  unlockAudio: vi.fn(),
  resumeAudio: vi.fn(),
  closeAudio: vi.fn(),
  playCue: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/timer-audio', () => audio);
const lock = vi.hoisted(() => ({
  enabled: false,
  setSessionActive: vi.fn(async () => undefined),
  refresh: vi.fn(async () => undefined),
}));
vi.mock('../../apps/web/src/lib/wake-lock', () => ({
  wakeLockSupported: () => lock.enabled,
  wakeLockEnabled: () => lock.enabled,
  createSessionWakeLock: () => ({ setSessionActive: lock.setSessionActive, refresh: lock.refresh }),
}));
const motion = vi.hoisted(() => ({
  granted: true,
  cb: null as null | ((g: { x: number; y: number; z: number }, now: number) => void),
  stop: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/motion-sensor', () => ({
  requestMotionPermission: async () => motion.granted,
  watchGravity: (cb: (g: { x: number; y: number; z: number }, now: number) => void) => {
    motion.cb = cb;
    return () => {
      motion.cb = null;
      motion.stop();
    };
  },
}));
const nav = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('../../apps/web/src/router', () => nav);
const recup = vi.hoisted(() => ({
  tasks: [{ id: 'morning-stretch', done: false }],
  complete: vi.fn(async (id: string) => {
    const t = recup.tasks.find((x) => x.id === id);
    if (t) t.done = true;
  }),
}));
vi.mock('alpinejs', () => ({
  default: { store: (name: string) => (name === 'vitalite' ? recup : undefined) },
}));
const training = vi.hoisted(() => ({
  templates: [] as Array<Record<string, unknown>>,
  sessions: [] as Array<Record<string, unknown>>,
  sessionReads: 0,
}));
vi.mock('../../apps/web/src/lib/training/storage', () => ({
  loadExercises: async () => [
    { id: 'sq', name: 'Squat', muscles: ['quads', 'glutes'] },
    { id: 'fsq', name: 'Squat avant', muscles: ['quads'] },
    { id: 'bp', name: 'Développé couché', muscles: ['chest', 'triceps'] },
    { id: 'ohp', name: 'Développé militaire', muscles: ['shoulders'] },
    { id: 'perso-1', name: 'Mon exo', muscles: ['chest'] },
  ],
  loadTemplates: async () => structuredClone(training.templates),
  loadSessions: async () => {
    training.sessionReads++;
    return structuredClone(training.sessions);
  },
}));

const { mobilityPage, relativeDay, screenKey, historyDay, totalDuration, weekBarsSvg } =
  await import('../../apps/web/src/pages/mobility.page.js');
const { setHistoryIdx } = await import('../../apps/web/src/lib/nav-motion.js');

const local = new Map<string, string>();
const replaceState = vi.fn();
const back = vi.fn();
const confirm = vi.fn(() => true);
const docAdd = vi.fn();
const docRemove = vi.fn();

function stubWindow(search: string) {
  vi.stubGlobal('window', {
    location: { search },
    dispatchEvent: vi.fn(),
    confirm,
    history: { state: { kIdx: 2 }, replaceState, back },
  });
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: docAdd,
    removeEventListener: docRemove,
  });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, v),
  });
}

async function page(search: string) {
  stubWindow(search);
  const p = mobilityPage();
  await p.init();
  return p;
}

beforeEach(() => {
  store.clear();
  training.templates = [];
  training.sessions = [];
  training.sessionReads = 0;
  local.clear();
  replaceState.mockClear();
  back.mockClear();
  confirm.mockClear();
  confirm.mockReturnValue(true);
  docAdd.mockClear();
  docRemove.mockClear();
  nav.navigate.mockClear();
  recup.complete.mockClear();
  recup.tasks[0]!.done = false;
  lock.enabled = false;
  lock.setSessionActive.mockClear();
  for (const f of Object.values(audio)) f.mockClear();
  setHistoryIdx(0);
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 3, 18, 0));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('page Mobilité : liste', () => {
  it('objectif lu dans la requête, filtre mémorisé et adresse mise à jour', async () => {
    const p = await page('?objectif=souplesse');
    expect(p.view).toBe('list');
    expect(p.isList()).toBe(true);
    expect(p.title()).toBe('Mobilité');
    expect(p.goal).toBe('souplesse');
    expect(p.goalPressed('souplesse')).toBe('true');
    expect(p.rows()).toHaveLength(3);
    expect(p.goalIntro()).toMatch(/minutes par muscle et par semaine/);
    expect(p.goals().map((g) => p.segLabel(g))).toEqual([
      'Échauffer',
      'Amplitude',
      'Souplesse',
      'Calme',
    ]);
    p.setGoal('echauffer');
    expect(p.goalLabel()).toBe('Échauffer');
    const row = p.rows()[0]!;
    expect(row.href).toBe('/mobilite?routine=echauffer-squat');
    expect(row.meta).toMatch(/^\d+ min ou \d+ min · \d+ mouvements$/);
    expect(row.equipment).not.toMatch(/Vélo/);
    // Étapes optionnelles exclues, alternatives (bâton ou élastique) comptées une fois.
    const ohp = p.rows().find((r) => r.id === 'echauffer-overhead')!;
    expect(ohp.equipment).not.toMatch(/Banc|Barre fixe/);
    expect(ohp.equipment).toBe('Mur +1');
    expect(ohp.equipmentTitle).toBe('Matériel : mur, bâton ou élastique');
    expect(replaceState).toHaveBeenCalledWith({ kIdx: 2 }, '', '/mobilite?objectif=echauffer');
    expect(JSON.parse(local.get(STORAGE_KEYS.MOBILITY_PREFS)!)).toMatchObject({
      goal: 'echauffer',
    });
    p.setGoal('echauffer'); // déjà actif : rien
    expect(replaceState).toHaveBeenCalledTimes(1);
    // Sans requête : le dernier filtre revient.
    const q = await page('');
    expect(q.goal).toBe('echauffer');
  });

  it('semaine, série de jours, historique et bandeau de sécurité', async () => {
    const empty = await page('');
    expect(empty.weekLabel()).toBe('Aucune routine ces 7 derniers jours');
    expect(empty.streakLabel()).toMatch(/lancer ta série/);
    expect(empty.hasHistory()).toBe(false);
    store.set(STORAGE_KEYS.MOBILITY_LOG, [
      {
        id: 'a',
        routineId: 'calme-general',
        version: 'complete',
        doneAt: new Date(2026, 11, 2, 19).toISOString(),
        durationSec: 300,
        stepsDone: 4,
        stepsTotal: 4,
        updatedAt: 'x',
      },
      {
        id: 'b',
        routineId: 'echauffer-squat',
        version: 'courte',
        doneAt: new Date(2026, 11, 3, 9).toISOString(),
        durationSec: 330,
        stepsDone: 7,
        stepsTotal: 7,
        updatedAt: 'x',
      },
    ]);
    const p = await page('');
    expect(p.weekLabel()).toBe('7 derniers jours : 2 routines · 11 min');
    expect(p.streakLabel()).toBe('Série : 2 jours d’affilée');
    expect(p.history().map((h) => h.meta)).toEqual([
      'Aujourd’hui · 6 min · courte',
      'Hier · 5 min · complète',
    ]);
    expect(p.history()[0]!.removeLabel).toMatch(/^Retirer « Échauffement squat »/);
    expect(p.safety().disclaimer).toMatch(/ne remplace pas l’avis d’un kiné/);
    expect(p.safetyGroups().map((g) => g.items.length)).toEqual([8, 5, 6]);
    expect(p.safetyExpanded()).toBe('false');
    p.toggleSafety();
    expect(p.safetyExpanded()).toBe('true');
    expect(p.drillCount()).toBe(53);
    expect(p.allGroups().reduce((n, g) => n + g.drills.length, 0)).toBe(53);
  });

  it('suppression d’une entrée : liste et marque de suppression écrites ensemble', async () => {
    store.set(STORAGE_KEYS.MOBILITY_LOG, [
      {
        id: 'a',
        routineId: 'calme-general',
        version: 'complete',
        doneAt: new Date(2026, 11, 3, 9).toISOString(),
        durationSec: 60,
        stepsDone: 4,
        stepsTotal: 4,
        updatedAt: 'x',
      },
    ]);
    const p = await page('');
    expect(p.streakLabel()).toBe('Série : 1 jour');
    await p.deleteEntry('a');
    expect(p.log).toEqual([]);
    expect(store.get(STORAGE_KEYS.MOBILITY_LOG)).toEqual([]);
    expect(store.get(itemTombstoneKey(STORAGE_KEYS.MOBILITY_LOG))).toHaveProperty('a');
  });

  it('dates relatives', () => {
    const now = new Date(2026, 11, 3, 18);
    expect(relativeDay(new Date(2026, 11, 3, 1).toISOString(), now)).toBe('Aujourd’hui');
    expect(relativeDay(new Date(2026, 11, 2, 23).toISOString(), now)).toBe('Hier');
    expect(relativeDay(new Date(2026, 10, 30).toISOString(), now)).toBe('Il y a 3 jours');
    expect(relativeDay(new Date(2026, 10, 12).toISOString(), now)).toMatch(/12 nov/);
  });
});

describe('page Mobilité : fiches', () => {
  it('fiche routine : version courte ou complète, étapes, sources, lancement', async () => {
    const p = await page('?routine=echauffer-squat');
    expect(p.view).toBe('routine');
    expect(p.title()).toBe('Échauffement squat');
    expect(p.hasSources()).toBe(true);
    p.setVersion('courte');
    const short = p.stepRows();
    expect(short.some((s) => s.optional)).toBe(false);
    p.setVersion('complete');
    expect(p.versionPressed('complete')).toBe('true');
    const full = p.stepRows();
    expect(full.length).toBeGreaterThan(short.length);
    expect(full.filter((s) => s.optional).length).toBe(full.length - short.length);
    expect(full[0]).toMatchObject({
      n: 1,
      dose: '5 min',
      href: '/mobilite?exo=gen-cardio&depuis=echauffer-squat',
    });
    expect(full.find((s) => s.note)?.note).toMatch(/cheville/);
    expect(full[1]!.evidenceTitle).toMatch(/^Preuve [ABC] : /);
    expect(p.durationLabel()).toBe(
      `Environ ${Math.round(routineDurationSec(getMobilityRoutine('echauffer-squat')!, 'complete') / 60)} min`,
    );
    expect(p.approach()).toBe(true);
    expect(p.approachHint().lines.length).toBeGreaterThan(2);
    expect(p.afterSession()).toBe(false);
    expect(p.launchHref()).toBe('/mobilite?routine=echauffer-squat&lecture=1&version=complete');
    const src = p.sources();
    expect(src.length).toBeGreaterThan(0);
    expect(src.every((s) => s.citation && s.type)).toBe(true);
    expect(src.find((s) => s.link)?.link).toMatch(/^https:\/\//);
    expect(p.whyExpanded()).toBe('false');
    p.toggleWhy();
    expect(p.whyExpanded()).toBe('true');
    expect(p.routineTarget()).toBeTruthy();
    expect(p.routineIntro()).toBeTruthy();
  });

  it('routine d’amplitude longue : avertissement « plutôt après la séance »', async () => {
    const p = await page('?routine=amplitude-squat');
    expect(p.afterSession()).toBe(true);
    expect(p.afterSessionHint().title).toBe('Plutôt après la séance');
    expect(p.frequency()).toMatch(/fin de séance ou un autre jour/);
    expect(p.reminder()).toBeTruthy();
  });

  it('fiche mouvement : zones, dose, consignes, prépare, avertissement', async () => {
    const p = await page('?exo=dyn-balancier-lateral');
    expect(p.view).toBe('drill');
    expect(p.title()).toBe('Balancement de jambe latéral');
    expect(p.drillCategory()).toBe('Mobilité dynamique');
    expect(p.drillZones()).toBe('Adducteurs, Fessiers');
    expect(p.drillJoints()).toBe('Hanche');
    expect(p.drillDose()).toBe('10 par côté');
    expect(p.drillPrepares()).toBe('squat, fente (Squat, Squat avant)');
    expect(p.drillMeta()).toBe('Débutant · Mur');
    expect(p.drillEvidence()).toMatch(/^Preuve A/);
    expect(p.drillWarning()).toBe('');
    expect(p.drillLists().map((g) => g.title)).toEqual(['Consignes', 'Erreurs fréquentes']);
    expect(p.sources().length).toBeGreaterThan(0);
    const st = await page('?exo=mob-cheville-elastique');
    expect(st.drillLists().at(-1)!.title).toBe('Arrête ou prends garde');
  });

  it('tous les mouvements, et id inconnu → liste', async () => {
    expect((await page('?tous=1')).title()).toBe('Tous les mouvements');
    const p = await page('?routine=inconnue');
    expect(p.view).toBe('list');
    expect(p.hasSources()).toBe(false);
    expect(p.durationLabel()).toBe('');
    expect(p.drillLists()).toEqual([]);
    expect(p.launchHref()).toBe('/mobilite');
  });
});

describe('page Mobilité : lecteur guidé', () => {
  it('transitions, côtés, répétitions « Fait », pause, précédent, suivant', async () => {
    const p = await page('?routine=echauffer-squat&lecture=1&version=courte');
    expect(p.view).toBe('player');
    expect(p.started).toBe(false);
    expect(p.playerIntro()).toMatch(/^\d+ mouvements · \d+ étapes · environ \d+ min$/);
    p.startPlayer();
    // Cardio : 5 s « Prépare-toi », puis 2 min chronométrées.
    expect(p.stageLabel()).toBe('Prépare-toi');
    expect(p.toneClass()).toBe('k-stage-prep');
    const moves = new Set(p.steps.map((x) => x.stepIndex)).size;
    expect(moves).toBeLessThan(p.steps.length);
    expect(p.progressLabel()).toBe(`Mouvement 1/${moves}`);
    vi.advanceTimersByTime(5_200);
    expect(p.stageLabel()).toBe('C’est parti');
    expect(p.setLabel()).toBe('');
    expect(p.nextLabel()).toBe('Ensuite : Balancement de jambe latéral');
    expect(p.isTimed()).toBe(true);
    expect(p.clockText()).toBe('2:00');
    expect(p.ringStyle()).toMatch(/^--p: (99|100)/);
    p.togglePause();
    expect(p.paused()).toBe(true);
    expect(p.pauseLabel()).toBe('Reprendre');
    expect(p.nextLabel()).toBe('En pause');
    vi.advanceTimersByTime(60_000);
    expect(p.clockText()).toBe('2:00');
    p.togglePause();
    vi.advanceTimersByTime(120_200);
    // Balancement latéral, côté gauche : répétitions, on attend « Fait ».
    expect(p.stepName()).toBe('Balancement de jambe latéral');
    expect(p.setLabel()).toBe('Côté gauche');
    expect(p.nextLabel()).toBe('Ensuite : l’autre côté');
    expect(p.progressLabel()).toBe(`Mouvement 2/${moves}`);
    vi.advanceTimersByTime(5_200);
    expect(p.awaitingReps()).toBe(true);
    expect(p.repsText()).toBe('× 10');
    vi.advanceTimersByTime(60_000); // pas de chrono : on attend toujours
    expect(p.pi).toBe(1);
    p.markDone();
    expect(p.setLabel()).toBe('Côté droit');
    expect(p.progressLabel()).toBe(`Mouvement 2/${moves}`); // même mouvement, autre côté
    expect(p.stageLabel()).toBe('Change de côté');
    p.prev();
    expect(p.pi).toBe(1);
    expect(p.canPrev()).toBe(true);
    // Pendant la transition, le bouton devient « Démarrer » : il lance le travail.
    expect(p.nextBtnLabel()).toBe('Démarrer');
    p.next();
    expect(p.pi).toBe(1);
    expect(p.awaitingReps()).toBe(true);
    expect(p.nextBtnLabel()).toBe('Suivant');
    // « Suivant » après des répétitions commencées : étape comptée.
    p.next();
    expect(p.pi).toBe(2);
    p.next();
    p.next();
    expect(p.pi).toBe(3);
    expect(p.stepsDone()).toBe(3);
    p.toggleInfo();
    expect(p.infoExpanded()).toBe('true');
    expect(p.stepCues().length).toBeGreaterThanOrEqual(3);
    expect(p.stepMistakes().length).toBeGreaterThanOrEqual(1);
    p.toggleSound();
    expect(p.soundLabel()).toBe('Muet');
    expect(p.soundPressed()).toBe('false');
    p.destroy();
  });

  it('plusieurs séries par côté : libellés de série et de la suite', async () => {
    const p = await page('?routine=amplitude-squat&lecture=1&version=courte');
    p.startPlayer();
    const i = p.steps.findIndex((s) => s.sets === 2 && s.side === 'D' && s.set === 1);
    expect(i).toBeGreaterThan(0);
    p.next();
    while (p.pi < i) p.next();
    expect(p.setLabel()).toBe('Série 1/2 · côté droit');
    expect(p.nextLabel()).toBe('Ensuite : série 2');
    p.next(); // « Démarrer » : fin de la transition
    expect(p.setLabel()).toBe('Série 1/2 · côté droit');
    p.next();
    expect(p.setLabel()).toBe('Série 2/2 · côté gauche');
    p.destroy();
  });

  it('jusqu’au bout : « Bravo » et routine enregistrée dans le journal', async () => {
    const p = await page('?routine=calme-general&lecture=1');
    p.startPlayer();
    for (let i = 0; i < 60 && !p.finished; i++) {
      vi.advanceTimersByTime(30_000);
      if (p.awaitingReps()) p.markDone();
    }
    await vi.runOnlyPendingTimersAsync();
    expect(p.finished).toBe(true);
    expect(p.saved).toBe(true);
    expect(p.doneTitle()).toMatch(/^Bravo, \d+ min$/);
    expect(p.approachAfter()).toBe(false); // retour au calme : pas de séries d'approche
    expect(p.doneText()).toBe(
      `${p.steps.length} étapes sur ${p.steps.length}. Routine enregistrée.`,
    );
    const log = store.get(STORAGE_KEYS.MOBILITY_LOG) as Array<Record<string, unknown>>;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      id: 'log-' + nextId,
      routineId: 'calme-general',
      stepsDone: p.steps.length,
      stepsTotal: p.steps.length,
    });
    expect(p.hasHistory()).toBe(true);
  });

  it('arrêt avant la moitié : confirmation, rien d’enregistré', async () => {
    const p = await page('?routine=echauffer-squat&lecture=1&version=courte');
    p.startPlayer();
    p.askEnd();
    expect(p.confirmEnd).toBe(true);
    p.cancelEnd();
    expect(p.confirmEnd).toBe(false);
    p.askEnd();
    await p.finish();
    expect(p.finished).toBe(true);
    expect(p.saved).toBe(false);
    expect(p.doneText()).toMatch(/moins de la moitié, routine non enregistrée/);
    expect(store.has(STORAGE_KEYS.MOBILITY_LOG)).toBe(false);
    // Plus aucun tic après la fin.
    p.tick();
    p.markDone();
    expect(p.stepsDone()).toBe(0);
  });
});

describe('page Mobilité : relecture (retours, journal, lecteur)', () => {
  const entry = (id: string, routineId: string, doneAt: Date, durationSec = 300) => ({
    id,
    routineId,
    version: 'complete',
    doneAt: doneAt.toISOString(),
    durationSec,
    stepsDone: 4,
    stepsTotal: 4,
    updatedAt: 'x',
  });

  it('suppression : relit le journal (entrée venue de la synchro gardée), confirmation', async () => {
    store.set(STORAGE_KEYS.MOBILITY_LOG, [
      entry('a', 'calme-general', new Date(2026, 11, 3, 9)),
      entry('b', 'calme-general', new Date(2026, 11, 2, 9)),
    ]);
    const p = await page('');
    // Pendant que la page est ouverte, la synchro apporte « c » d'un autre appareil.
    store.set(STORAGE_KEYS.MOBILITY_LOG, [
      entry('c', 'echauffer-squat', new Date(2026, 11, 3, 12)),
      ...(store.get(STORAGE_KEYS.MOBILITY_LOG) as unknown[]),
    ]);
    confirm.mockReturnValueOnce(false);
    await p.deleteEntry('a');
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/^Retirer « Retour au calme/));
    expect(p.log.map((e) => e.id)).toEqual(['a', 'b']); // refus : rien ne change
    await p.deleteEntry('a');
    expect(p.log.map((e) => e.id)).toEqual(['c', 'b']);
    const saved = store.get(STORAGE_KEYS.MOBILITY_LOG) as Array<{ id: string }>;
    expect(saved.map((e) => e.id)).toEqual(['c', 'b']);
    expect(store.get(itemTombstoneKey(STORAGE_KEYS.MOBILITY_LOG))).toHaveProperty('a');
  });

  it('historique : chaque ligne relance la même routine, dans la même version', async () => {
    store.set(STORAGE_KEYS.MOBILITY_LOG, [
      { ...entry('a', 'echauffer-squat', new Date(2026, 11, 3, 9)), version: 'courte' },
      entry('b', 'routine-disparue', new Date(2026, 11, 2, 9)),
    ]);
    const p = await page('');
    expect(p.history().map((h) => h.href)).toEqual([
      '/mobilite?routine=echauffer-squat&version=courte',
      null,
    ]);
    const r = await page('?routine=echauffer-squat&version=courte');
    expect(r.version).toBe('courte');
  });

  it('retour : fiche ouverte depuis une routine ou « tous », sinon liste de l’objectif', async () => {
    expect(screenKey('')).toBe('liste');
    expect(screenKey('?objectif=amplitude')).toBe('liste');
    expect(screenKey('?routine=x')).toBe('routine:x');
    expect(screenKey('?routine=x&lecture=1')).toBe('lecture:x');
    expect(screenKey('?exo=y&depuis=x')).toBe('exo:y');
    expect(screenKey('?tous=1')).toBe('tous');

    // Récup › « Ouvrir » (souplesse) → routine → retour : filtre Souplesse gardé.
    setHistoryIdx(0);
    const list = await page('?objectif=souplesse');
    expect(JSON.parse(local.get(STORAGE_KEYS.MOBILITY_PREFS)!).goal).toBe('souplesse');
    expect(list.backHref()).toBe('/mobilite?objectif=souplesse');
    setHistoryIdx(1);
    const r = await page('?routine=souplesse-bas');
    expect(r.backHref()).toBe('/mobilite?objectif=souplesse');
    r.goBack();
    expect(back).toHaveBeenCalledTimes(1); // l'écran parent est juste avant : on recule
    expect(nav.navigate).not.toHaveBeenCalled();

    // Fiche d'un mouvement ouverte depuis la routine : retour vers la routine.
    setHistoryIdx(2);
    const d = await page('?exo=dyn-balancier-lateral&depuis=souplesse-bas');
    expect(d.backHref()).toBe('/mobilite?routine=souplesse-bas');
    d.goBack();
    expect(back).toHaveBeenCalledTimes(2);

    // Ouverte directement (lien partagé) : on navigue vers le parent.
    setHistoryIdx(0);
    const direct = await page('?exo=dyn-balancier-lateral&depuis=tous');
    expect(direct.backHref()).toBe('/mobilite?tous=1');
    direct.goBack();
    expect(nav.navigate).toHaveBeenCalledWith('/mobilite?tous=1');
    const unknown = await page('?exo=dyn-balancier-lateral&depuis=inconnue');
    expect(unknown.backHref()).toMatch(/^\/mobilite\?objectif=/);

    // Une routine d'un autre objectif ouverte : c'est son objectif qui revient.
    await page('?routine=amplitude-squat');
    expect((await page('')).goal).toBe('amplitude');
  });

  it('versions égales (amplitude) : une seule durée, choix masqué', async () => {
    const p = await page('?objectif=amplitude');
    const same = p.rows().filter((r) => !/ ou /.test(r.meta));
    expect(same.length).toBeGreaterThan(0);
    expect(same[0]!.meta).toMatch(/^\d+ min · \d+ mouvements$/);
    const r = await page(`?routine=${same[0]!.id}`);
    expect(r.hasVersions()).toBe(false);
    expect((await page('?routine=echauffer-squat')).hasVersions()).toBe(true);
    expect((await page('')).hasVersions()).toBe(false);
  });

  it('fiche mouvement : dose des routines, matériel en minuscules après le premier', async () => {
    const p = await page('?exo=gen-cardio');
    expect(p.drillDose()).toMatch(/^3 min \(dans les routines : .*2 min.*5 min.*\)$/);
    expect(p.drillMeta()).toMatch(/ ou [a-zé]/);
    expect(p.drillMeta()).not.toMatch(/ ou [A-ZÉ]/);
    const plain = await page('?exo=dyn-balancier-lateral');
    expect(plain.drillDose()).toBe('10 par côté');
  });

  it('fiche mouvement ouverte depuis une routine : dose de cette routine', async () => {
    local.set(STORAGE_KEYS.MOBILITY_PREFS, JSON.stringify({ version: 'complete' }));
    const p = await page('?exo=st-mollet-tendu&depuis=souplesse-bas');
    const name = getMobilityRoutine('souplesse-bas')!.name;
    expect(p.drillDose()).toBe(`2 × 1 min par côté dans « ${name} » (seul : 2 × 30 s par côté)`);
    // Sans routine d'origine : dose de base et doses des routines.
    const alone = await page('?exo=st-mollet-tendu');
    expect(alone.drillDose()).toMatch(/^2 × 30 s par côté \(dans les routines : /);
  });

  it('« Suivant » sur une étape chronométrée : comptée seulement après la moitié du temps', async () => {
    const p = await page('?routine=echauffer-squat&lecture=1&version=courte');
    p.startPlayer();
    expect(p.announce()).toBe('Prépare-toi : Vélo ou rameur léger');
    p.next(); // Démarrer : 2 min de cardio
    expect(p.stageLabel()).toBe('C’est parti');
    vi.advanceTimersByTime(30_000);
    p.next(); // 30 s sur 120 : pas comptée
    expect(p.pi).toBe(1);
    expect(p.stepsDone()).toBe(0);
    p.prev();
    p.next();
    vi.advanceTimersByTime(61_000);
    p.next(); // 61 s sur 120 : comptée
    expect(p.stepsDone()).toBe(1);
    expect(p.announce()).toBe('Prépare-toi : Balancement de jambe latéral, côté gauche');
    p.togglePause();
    expect(p.announce()).toBe('En pause');
    p.destroy();
  });

  it('pause entre deux tics : le décompte affiché se fige tout de suite et ne bouge plus', async () => {
    const p = await page('?routine=echauffer-squat&lecture=1&version=courte');
    p.startPlayer();
    vi.advanceTimersByTime(6_800); // dernier tic : 1:59 affiché
    expect(p.clockText()).toBe('1:59');
    // 250 ms passent sans tic (le prochain serait à 7 000) : on franchit la seconde.
    vi.setSystemTime(Date.now() + 250);
    p.togglePause();
    const frozen = p.clockText();
    expect(frozen).toBe('1:58');
    vi.advanceTimersByTime(60_000);
    expect(p.clockText()).toBe(frozen);
    p.destroy();
  });

  it('« Terminer » met le temps en pause pendant la question, « Continuer » le relance', async () => {
    const p = await page('?routine=echauffer-squat&lecture=1&version=courte');
    p.startPlayer();
    vi.advanceTimersByTime(5_200);
    expect(p.clockText()).toBe('2:00');
    p.askEnd();
    p.askEnd(); // second appui : sans effet
    expect(p.paused()).toBe(true);
    vi.advanceTimersByTime(30_000);
    p.tick();
    expect(p.clockText()).toBe('2:00');
    p.cancelEnd();
    expect(p.paused()).toBe(false);
    // Déjà en pause avant « Terminer » : « Continuer » ne relance pas.
    p.togglePause();
    p.askEnd();
    p.cancelEnd();
    expect(p.paused()).toBe(true);
    p.destroy();
  });

  it('arrière-plan : une seule étape franchie, durée bornée, pas de rafale de bips', async () => {
    const p = await page('?routine=echauffer-squat&lecture=1&version=courte');
    p.startPlayer();
    expect(docAdd).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    // 10 min hors de l'app (horloge qui avance sans tic), puis retour au premier plan.
    vi.setSystemTime(Date.now() + 600_000);
    const onVisible = docAdd.mock.calls[0]![1] as () => void;
    onVisible();
    expect(audio.resumeAudio).toHaveBeenCalled();
    expect(p.pi).toBe(1);
    expect(audio.playCue.mock.calls.length).toBeLessThanOrEqual(1);
    p.askEnd();
    await p.finish();
    expect(p.durationSec).toBeLessThan(600);
    expect(p.doneTitle()).toMatch(/^Routine arrêtée · \d+ min$/);
    expect(p.approach()).toBe(true);
    expect(p.approachAfter()).toBe(false); // arrêtée : pas de rappel des séries d'approche
  });

  it('quitter le lecteur : minuterie, écouteur, verrou d’écran et audio rendus', async () => {
    lock.enabled = true;
    const p = await page('?routine=calme-general&lecture=1');
    p.startPlayer();
    expect(audio.unlockAudio).toHaveBeenCalled();
    expect(lock.setSessionActive).toHaveBeenCalledWith(true);
    const pi = p.pi;
    p.destroy();
    expect(docRemove).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(lock.setSessionActive).toHaveBeenLastCalledWith(false);
    expect(audio.closeAudio).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(120_000); // plus aucun tic
    expect(p.pi).toBe(pi);
    expect(p.elapsedMs).toBe(0);
  });

  it('« Lancer » : son débloqué, le lecteur démarre seul ; la fiche ne coupe pas l’audio', async () => {
    const fiche = await page('?routine=echauffer-squat');
    fiche.setVersion('courte');
    fiche.launch();
    expect(audio.unlockAudio).toHaveBeenCalledTimes(1);
    expect(nav.navigate).toHaveBeenCalledWith(
      '/mobilite?routine=echauffer-squat&lecture=1&version=courte',
    );
    const player = await page('?routine=echauffer-squat&lecture=1&version=courte');
    expect(player.started).toBe(true);
    fiche.destroy(); // l'ancienne page part après coup : l'audio du lecteur reste
    expect(audio.closeAudio).not.toHaveBeenCalled();
    player.destroy();
    expect(audio.closeAudio).toHaveBeenCalledTimes(1);
    // Ouverture directe du lecteur (sans « Lancer ») : écran « Commencer ».
    expect((await page('?routine=echauffer-squat&lecture=1')).started).toBe(false);
  });

  it('fin : tâche « Mobilité 10 minutes » cochée dès 8 min dans la journée, puis retour liste', async () => {
    store.set(STORAGE_KEYS.MOBILITY_LOG, [
      entry('a', 'echauffer-squat', new Date(2026, 11, 3, 8), 330),
    ]);
    const p = await page('?routine=calme-general&lecture=1');
    p.startPlayer();
    for (let i = 0; i < 60 && !p.finished; i++) {
      vi.advanceTimersByTime(30_000);
      if (p.awaitingReps()) p.markDone();
    }
    await vi.runOnlyPendingTimersAsync();
    expect(p.saved).toBe(true);
    const today = p.log.reduce((t, e) => t + e.durationSec, 0);
    expect(today).toBeGreaterThanOrEqual(8 * 60);
    expect(recup.complete).toHaveBeenCalledWith('morning-stretch', false);
    p.leave();
    expect(nav.navigate).toHaveBeenCalledWith('/mobilite?objectif=calme', true);
  });

  it('fin sous 8 min dans la journée : la tâche reste à cocher', async () => {
    const p = await page('?routine=calme-general&lecture=1');
    p.startPlayer();
    for (let i = 0; i < 60 && !p.finished; i++) {
      vi.advanceTimersByTime(30_000);
      if (p.awaitingReps()) p.markDone();
    }
    await vi.runOnlyPendingTimersAsync();
    expect(p.saved).toBe(true);
    expect(p.durationSec).toBeLessThan(8 * 60);
    expect(recup.complete).not.toHaveBeenCalled();
  });

  it('échauffement mené au bout : « Bravo » et rappel des séries d’approche', async () => {
    const p = await page('?routine=echauffer-squat&lecture=1&version=courte');
    p.startPlayer();
    for (let i = 0; i < 80 && !p.finished; i++) {
      vi.advanceTimersByTime(10_000);
      if (p.awaitingReps()) p.markDone();
    }
    await vi.runOnlyPendingTimersAsync();
    expect(p.doneTitle()).toMatch(/^Bravo, \d+ min$/);
    expect(p.approachAfter()).toBe(true);
  });
});

describe('page Mobilité : séance, tests d’amplitude, programmes', () => {
  const pushA = {
    id: 'tpl-push-a',
    name: 'Push A',
    createdAt: '2026-11-01T00:00:00.000Z',
    exercises: [
      { exerciseId: 'bp', sets: 4, targetReps: 6, targetRpe: 8 },
      { exerciseId: 'ohp', sets: 3, targetReps: 8, targetRpe: 8 },
    ],
  };
  const session = new Map<string, string>();
  const stubSession = () =>
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => session.get(k) ?? null,
      setItem: (k: string, v: string) => void session.set(k, v),
      removeItem: (k: string) => void session.delete(k),
    });
  const active = (templateId: string | undefined, exerciseIds: string[]) => ({
    v: 1,
    session: {
      id: 's-1',
      name: 'Ma séance',
      startedAt: new Date(2026, 11, 3, 17, 30).toISOString(),
      ...(templateId ? { templateId } : {}),
      entries: exerciseIds.map((exerciseId) => ({ exerciseId, sets: [] })),
    },
    restEndsAtMs: 0,
    restTotalSec: 90,
    restPresetSec: 90,
    activeExerciseId: null,
    savedAtMs: Date.now(),
  });

  beforeEach(() => session.clear());

  it('?seance=<modèle> : échauffement suggéré du modèle, deux versions, séance à lancer', async () => {
    training.templates = [pushA];
    const p = await page('?seance=tpl-push-a');
    stubSession();
    expect(p.view).toBe('list');
    expect(p.goal).toBe('echauffer');
    expect(p.showWarmup()).toBe(true);
    expect(p.warmupMissing()).toBe(false);
    expect(p.warmupTitle()).toBe('Pour ta séance Push A : poussée horizontale, poussée verticale');
    expect(p.warmup!.courte.routineId).toBe('echauffer-poussee-h');
    expect(p.warmupReasons()[0]).toMatch(/^Développé couché en premier/);
    expect(p.warmupHasFull()).toBe(true);
    expect(p.warmupBtn('courte')).toMatch(/^Version courte \(~\d+ min\)$/);
    expect(p.warmupBtn('complete')).toMatch(/^Complète \(~\d+ min\)$/);
    expect(p.warmupApproach()).toBe(true);
    expect(p.canStartSeance()).toBe(true);
    p.startSeance();
    expect(session.get(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE)).toBe('tpl-push-a');
    expect(nav.navigate).toHaveBeenCalledWith('/seances');
    p.launchWarmup('complete');
    expect(audio.unlockAudio).toHaveBeenCalled();
    expect(nav.navigate).toHaveBeenLastCalledWith(
      '/mobilite?seance=tpl-push-a&lecture=1&version=complete',
    );
  });

  it('lecteur de l’échauffement : étapes de la suggestion, journal lié au modèle, tâche du jour', async () => {
    training.templates = [pushA];
    const list = await page('?seance=tpl-push-a');
    list.launchWarmup('courte');
    const p = await page('?seance=tpl-push-a&lecture=1&version=courte');
    expect(screenKey('?seance=tpl-push-a&lecture=1')).toBe('lecture-seance:tpl-push-a');
    expect(p.view).toBe('player');
    expect(p.started).toBe(true); // « Lancer » : démarrage sans 2e toucher
    expect(p.playerTitle()).toBe('Échauffement · Push A');
    expect(p.routine!.steps).toEqual(p.warmup!.courte.steps);
    expect(p.backHref()).toBe('/mobilite?seance=tpl-push-a');
    for (let i = 0; i < 120 && !p.finished; i++) {
      vi.advanceTimersByTime(10_000);
      if (p.awaitingReps()) p.markDone();
    }
    await vi.runOnlyPendingTimersAsync();
    expect(p.saved).toBe(true);
    expect(p.approachAfter()).toBe(true);
    expect(p.canStartSeance()).toBe(true);
    const log = store.get(STORAGE_KEYS.MOBILITY_LOG) as Array<Record<string, unknown>>;
    expect(log[0]).toMatchObject({
      routineId: 'echauffer-poussee-h',
      seanceTemplateId: 'tpl-push-a',
    });
    // Moins de 8 min dans la journée : la tâche reste à cocher.
    expect(p.durationSec).toBeLessThan(8 * 60);
    expect(recup.complete).not.toHaveBeenCalled();
  });

  it('séance en cours : exercices réels, « Commencer » revient à la séance sans en lancer une autre', async () => {
    training.templates = [pushA];
    store.set(STORAGE_KEYS.TRAINING_ACTIVE_SESSION, active('tpl-push-a', ['sq', 'fsq']));
    const p = await page('?seance=tpl-push-a');
    stubSession();
    expect(p.hasActiveSession).toBe(true);
    expect(p.warmup!.courte.routineId).toBe('echauffer-squat');
    expect(p.warmupTitle()).toBe('Pour ta séance Ma séance : squat');
    p.startSeance();
    expect(session.has(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE)).toBe(false);
    expect(nav.navigate).toHaveBeenCalledWith('/seances');
    // Séance libre (sans modèle) : « en-cours », exercice perso classé par ses muscles.
    store.set(STORAGE_KEYS.TRAINING_ACTIVE_SESSION, active(undefined, ['perso-1']));
    const free = await page('?seance=en-cours');
    expect(free.warmup!.courte.routineId).toBe('echauffer-poussee-h');
  });

  it('sans ?seance : séance du jour sous « Échauffer » seulement ; séance introuvable signalée', async () => {
    training.templates = [pushA];
    const p = await page('?objectif=echauffer');
    expect(p.showWarmup()).toBe(true);
    expect(p.canStartSeance()).toBe(false); // pas de « Commencer » sur la séance du jour
    p.setGoal('souplesse');
    expect(p.showWarmup()).toBe(false);
    const gone = await page('?seance=tpl-supprime');
    expect(gone.warmupMissing()).toBe(true);
    expect(gone.showWarmup()).toBe(false);
    const player = await page('?seance=tpl-supprime&lecture=1');
    expect(player.view).toBe('list');
  });

  it('?seance= : pas de « séance introuvable » pendant le chargement', async () => {
    training.templates = [pushA];
    stubWindow('?seance=tpl-push-a');
    const p = mobilityPage();
    const loading = p.init();
    expect(p.seanceId).toBe('tpl-push-a');
    expect(p.warmupMissing()).toBe(false);
    await loading;
    expect(p.warmupMissing()).toBe(false);
    expect(p.showWarmup()).toBe(true);
    // Introuvable : signalé seulement une fois la séance cherchée.
    stubWindow('?seance=tpl-supprime');
    const gone = mobilityPage();
    const reading = gone.init();
    expect(gone.warmupMissing()).toBe(false);
    await reading;
    expect(gone.warmupMissing()).toBe(true);
  });

  it('init() appelé deux fois (Alpine + x-init) : le lecteur démarré n’est pas remis à zéro', async () => {
    training.templates = [pushA];
    const list = await page('?seance=tpl-push-a');
    list.launchWarmup('courte');
    stubWindow('?seance=tpl-push-a&lecture=1&version=courte');
    const p = mobilityPage();
    const first = p.init();
    const second = p.init();
    await first;
    expect(p.started).toBe(true);
    p.next(); // Démarrer
    vi.advanceTimersByTime(p.steps[0]!.sec! * 1000 + 200);
    expect(p.pi).toBe(1);
    await second;
    expect(p.pi).toBe(1);
    expect(p.doneFlags[0]).toBe(true);
    p.destroy();
  });

  it('lecteur d’une séance introuvable : le son débloqué par « Lancer » est rendu', async () => {
    training.templates = [pushA];
    const list = await page('?seance=tpl-push-a');
    list.launchWarmup('courte');
    training.templates = [];
    const p = await page('?seance=tpl-push-a&lecture=1&version=courte');
    expect(p.view).toBe('list');
    expect(p.started).toBe(false);
    expect(audio.closeAudio).toHaveBeenCalled();
  });

  it('historique : échauffement d’une séance nommé d’après elle et relancé pour elle', async () => {
    training.templates = [pushA];
    const entry = {
      id: 'w1',
      routineId: 'echauffer-poussee-h',
      version: 'courte',
      doneAt: new Date(2026, 11, 3, 17).toISOString(),
      durationSec: 360,
      stepsDone: 8,
      stepsTotal: 8,
      seanceTemplateId: 'tpl-push-a',
      updatedAt: 'x',
    };
    store.set(STORAGE_KEYS.MOBILITY_LOG, [entry]);
    const p = await page('?objectif=souplesse');
    expect(p.history()[0]).toMatchObject({
      name: 'Échauffement · Push A',
      href: '/mobilite?seance=tpl-push-a&lecture=1&version=courte',
      removeLabel: 'Retirer « Échauffement · Push A » de l’historique',
    });
    // Modèle supprimé depuis : la routine de base, comme avant.
    training.templates = [];
    const q = await page('?objectif=souplesse');
    expect(q.history()[0]).toMatchObject({
      name: getMobilityRoutine('echauffer-poussee-h')!.name,
      href: '/mobilite?routine=echauffer-poussee-h&version=courte',
    });
  });

  it('liste hors « Échauffer » : l’historique des séances n’est lu qu’à l’ouverture du filtre', async () => {
    training.templates = [pushA];
    const p = await page('?objectif=souplesse');
    expect(training.sessionReads).toBe(0);
    expect(p.showWarmup()).toBe(false);
    p.setGoal('echauffer');
    await vi.waitFor(() => expect(p.showWarmup()).toBe(true));
    expect(training.sessionReads).toBe(1);
    p.setGoal('calme');
    p.setGoal('echauffer');
    await vi.runOnlyPendingTimersAsync();
    expect(training.sessionReads).toBe(1); // déjà calculé : pas de nouvelle lecture
  });

  it('cheville « à travailler » (genou au mur) + squat : un statique court ajouté', async () => {
    training.templates = [
      { ...pushA, id: 'tpl-legs', name: 'Jambes', exercises: [{ exerciseId: 'sq', sets: 4 }] },
    ];
    store.set(STORAGE_KEYS.MOBILITY_ROM_TESTS, [
      { id: 'r1', testId: 'knee-to-wall', date: '2026-11-25', left: 7, right: 9, updatedAt: 'x' },
    ]);
    const p = await page('?seance=tpl-legs');
    expect(p.warmupReasons().some((r) => /ta cheville limite/.test(r))).toBe(true);
  });

  it('tests : liste (dernière valeur, écart, « à refaire »), protocole, saisie validée, tendance, retrait', async () => {
    store.set(STORAGE_KEYS.MOBILITY_ROM_TESTS, [
      { id: 'r1', testId: 'knee-to-wall', date: '2026-10-20', left: 7, right: 9.5, updatedAt: 'x' },
    ]);
    const list = await page('');
    const k2w = list.romRows().find((r) => r.id === 'knee-to-wall')!;
    expect(k2w).toMatchObject({ due: true, work: true, href: '/mobilite?test=knee-to-wall' });
    expect(k2w.meta).toBe('G 7 cm · D 9,5 cm · écart 2,5 cm (à surveiller) · 20 oct.');
    expect(list.romRows()).toHaveLength(8);
    expect(list.romRows().find((r) => r.id === 'toe-touch')!.meta).toBe('Pas encore fait');

    // Trois d'abord, ce qui demande une action en tête ; tous à la demande, gardé au retour.
    expect(list.romShown()).toHaveLength(3);
    expect(list.romShown()[0]!.id).toBe('knee-to-wall');
    expect(list.romHidden()).toBe(5);
    expect(list.romMoreLabel()).toBe('Voir les 8 tests');
    list.showAllRom();
    expect(list.romShown()).toHaveLength(8);
    expect(list.romHidden()).toBe(0);
    expect((await page('')).romShown()).toHaveLength(8);

    const p = await page('?test=knee-to-wall');
    expect(screenKey('?test=knee-to-wall')).toBe('test:knee-to-wall');
    expect(p.view).toBe('test');
    expect(p.title()).toBe('Genou au mur');
    expect(p.testProtocol()[0]).toMatchObject({ n: 1 });
    expect(p.testDue()).toBe(true);
    expect(p.retestLabel()).toBe('Dernier test il y a 44 jours : à refaire.');
    expect(p.testInterpret().some((i) => i.badge === 'Repère indicatif')).toBe(true);
    expect(p.correctiveHref()).toBe('/mobilite?routine=amplitude-squat');
    expect(p.hasSources()).toBe(true);
    expect(p.form.date).toBe('2026-12-03');

    p.form.left = '42';
    await p.saveTest();
    expect(p.formError).toMatch(/entre 0 et 20 cm/);
    p.form.left = '9,5';
    p.form.right = '11';
    await p.saveTest();
    expect(p.formError).toBe('');
    const saved = store.get(STORAGE_KEYS.MOBILITY_ROM_TESTS) as Array<Record<string, unknown>>;
    expect(saved[0]).toMatchObject({
      testId: 'knee-to-wall',
      date: '2026-12-03',
      left: 9.5,
      right: 11,
    });
    expect(saved).toHaveLength(2);
    expect(p.form.left).toBe('');
    expect(p.testDue()).toBe(false);
    expect(p.trendRows().map((r) => r.text)).toEqual([
      'G 9,5 cm · D 11 cm · écart 1,5 cm',
      'G 7 cm · D 9,5 cm · écart 2,5 cm (à surveiller)',
    ]);
    expect(p.trendLabel()).toBe('Depuis ton premier test : +2,5 cm (mieux).');

    await p.deleteTest('r1');
    expect(p.romEntries).toHaveLength(1);
    expect(store.get(itemTombstoneKey(STORAGE_KEYS.MOBILITY_ROM_TESTS))).toHaveProperty('r1');
  });

  it('test à notes : choix obligatoire, date future refusée', async () => {
    const p = await page('?test=squat-profond');
    expect(p.testIsNumeric()).toBe(false);
    expect(p.testPerSide()).toBe(false);
    expect(p.testGrades()).toHaveLength(3);
    await p.saveTest();
    expect(p.formError).toBe('Choisis un résultat.');
    p.form.value = '2';
    p.form.date = '2026-12-09';
    await p.saveTest();
    expect(p.formError).toMatch(/futur/);
    p.form.date = '2026-12-01';
    await p.saveTest();
    expect(store.get(STORAGE_KEYS.MOBILITY_ROM_TESTS)).toEqual([
      expect.objectContaining({ testId: 'squat-profond', value: 2, date: '2026-12-01' }),
    ]);
    // Résultat affiché avec le libellé choisi, pas « 2/2 ».
    expect(p.trendRows()[0]!.text).toBe('Talons au sol, cuisses sous l’horizontale');
  });

  it('tests à notes : libellé choisi dans la liste et la tendance, par côté', async () => {
    store.set(STORAGE_KEYS.MOBILITY_ROM_TESTS, [
      { id: 'g1', testId: 'squat-profond', date: '2026-11-20', value: 1, updatedAt: 'x' },
      { id: 'g2', testId: 'squat-profond', date: '2026-11-01', value: 0, updatedAt: 'x' },
      {
        id: 'f1',
        testId: 'flexion-epaule-mur',
        date: '2026-11-20',
        left: 1,
        right: 2,
        updatedAt: 'x',
      },
    ]);
    const list = await page('');
    const rows = list.romRows();
    expect(rows.find((r) => r.id === 'squat-profond')!.meta).toBe(
      'Seulement avec des cales sous les talons · 20 nov.',
    );
    expect(rows.find((r) => r.id === 'flexion-epaule-mur')!.meta).toBe(
      'G partiel · D touche sans cambrer · 20 nov.',
    );
    const t = await page('?test=squat-profond');
    expect(t.trendLabel()).toBe('Depuis ton premier test : +1 niveau (mieux).');
  });

  it('minutes par muscle : décimales à la française', async () => {
    store.set(STORAGE_KEYS.MOBILITY_LOG, [
      {
        id: 'a',
        routineId: 'souplesse-bas',
        version: 'complete',
        doneAt: new Date(2026, 11, 3, 9).toISOString(),
        durationSec: 600,
        stepsDone: 8,
        stepsTotal: 8,
        updatedAt: 'x',
      },
    ]);
    const p = await page('?objectif=souplesse');
    const rows = p.stretchRows();
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.minutes).toMatch(/^\d+(,\d)? min$/);
  });

  it('programmes : proposés sous leur objectif, semaine en cours, séances, arrêt', async () => {
    const p = await page('?objectif=souplesse');
    expect(p.hasProgram()).toBe(false);
    expect(p.programOffers().map((o) => o.id)).toEqual(['souplesse-8-semaines']);
    p.setGoal('amplitude');
    expect(p.programOffers().map((o) => o.id)).toEqual(['squat-profond-6-semaines']);
    await p.startProgram('squat-profond-6-semaines');
    expect(store.get(STORAGE_KEYS.MOBILITY_PROGRAM)).toMatchObject({
      programId: 'squat-profond-6-semaines',
      startedAt: '2026-12-03',
    });
    expect(p.programOffers()).toEqual([]);
    expect(p.programCard()).toMatchObject({
      name: 'Squat profond 6 semaines',
      week: 'Semaine 1 sur 6',
      sessions: 'Cette semaine : 0 séance sur 3 à 5',
      retest: '',
    });
    await p.stopProgram();
    expect(p.hasProgram()).toBe(false);
    expect(store.get(STORAGE_KEYS.MOBILITY_PROGRAM)).toMatchObject({ programId: '' });

    // Semaine 3 (fin de phase marquée) : rappel des tests.
    store.set(STORAGE_KEYS.MOBILITY_PROGRAM, {
      programId: 'squat-profond-6-semaines',
      startedAt: '2026-11-17',
      updatedAt: 'x',
    });
    const w3 = await page('?objectif=amplitude');
    expect(w3.programCard()).toMatchObject({ week: 'Semaine 3 sur 6' });
    expect(w3.programCard()!.retest).toMatch(/^Refais tes tests : Genou au mur/);
  });

  it('minutes par muscle : sous Amplitude et Souplesse, repère puis plateau', async () => {
    const at = new Date(2026, 11, 2, 18).toISOString();
    store.set(
      STORAGE_KEYS.MOBILITY_LOG,
      Array.from({ length: 5 }, (_, i) => ({
        id: `s${i}`,
        routineId: 'souplesse-bas',
        version: 'complete',
        doneAt: at,
        durationSec: 900,
        stepsDone: 1,
        stepsTotal: 1,
        updatedAt: at,
      })),
    );
    const p = await page('?objectif=souplesse');
    expect(p.showStretch()).toBe(true);
    expect(p.stretchEmpty()).toBe(false);
    const top = p.stretchRows()[0]!;
    expect(top.state).toBe('au-delà de 10');
    expect(p.stretchHint()).toMatch(/bénéfice supplémentaire faible/);
    p.setGoal('echauffer');
    expect(p.showStretch()).toBe(false);
    store.clear();
    const empty = await page('?objectif=amplitude');
    expect(empty.stretchEmpty()).toBe(true);
    expect(empty.stretchHint()).toBe('Repère : 5 à 10 min par muscle et par semaine.');
  });
});

describe('page Mobilité : gabarit', () => {
  it('fiche routine : badge de preuve lisible par un lecteur d’écran, légende visible', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const html = readFileSync(resolve(__dirname, '../../apps/web/src/pages/mobility.html'), 'utf8');
    expect(html).toMatch(
      /<span aria-hidden="true" x-text="s\.evidence"><\/span>\s*<span class="sr-only" x-text="s\.evidenceTitle"><\/span>/,
    );
    expect(html).toContain('x-text="evidenceLegend()"');
    const p = await page('?routine=echauffer-squat');
    expect(p.evidenceLegend()).toBe(
      'Lettre = niveau de preuve. A : méta-analyses ou revues systématiques. B : revues, essais isolés ou études de fiabilité. C : consensus de praticiens.',
    );
  });
});

describe('page Mobilité : noms usuels et schémas', () => {
  const svg = '<svg viewBox="0 0 160 160"><g class="k-fa"></g><g class="k-fb"></g></svg>';
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  let fetcher: ReturnType<typeof vi.fn>;
  beforeEach(async () => {
    const { clearIllustrationCache } =
      await import('../../apps/web/src/lib/exercise-illustrations.js');
    clearIllustrationCache();
    fetcher = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'image/svg+xml' },
      text: async () => svg,
    }));
  });

  it('fiche : nom usuel, schéma vide puis arrivé, un seul téléchargement', async () => {
    const p = await page('?exo=st-couch');
    vi.stubGlobal('fetch', fetcher);
    expect(p.drillAlias()).toBe('aussi appelé : Couch stretch');
    expect(p.drillSvg()).toBe('');
    expect(p.drillSvg()).toBe('');
    await flush();
    expect(p.drillSvg()).toBe(svg);
    expect(p.drillSvg()).toBe(svg);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/exercises/mob-st-couch.svg');
  });

  it('fiche sans nom usuel ni schéma : rien à afficher, aucun téléchargement', async () => {
    const p = await page('?exo=calme-marche-respiration');
    vi.stubGlobal('fetch', fetcher);
    expect(p.drillAlias()).toBe('');
    expect(p.drillSvg()).toBe('');
    await flush();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('schéma d’exercice réutilisé (squat gobelet tenu)', async () => {
    const p = await page('?exo=ch-gobelet-tenu');
    vi.stubGlobal('fetch', fetcher);
    p.drillSvg();
    await flush();
    expect(fetcher).toHaveBeenCalledWith('/exercises/goblet-squat.svg');
  });

  it('hors ligne : rien, puis nouvel essai au prochain affichage', async () => {
    const p = await page('?exo=dyn-chat-vache');
    const failing = vi.fn(async () => {
      throw new Error('hors ligne');
    });
    vi.stubGlobal('fetch', failing);
    expect(p.drillSvg()).toBe('');
    await flush();
    expect(p.drillSvg()).toBe('');
    vi.stubGlobal('fetch', fetcher);
    await flush();
    expect(p.drillSvg()).toBe('');
    await flush();
    expect(p.drillSvg()).toBe(svg);
  });

  it('tous les mouvements : le nom usuel accompagne le nom', async () => {
    const p = await page('?tous=1');
    const rows = p.allGroups().flatMap((g) => g.drills);
    expect(rows.find((d) => d.id === 'dyn-chat-vache')?.alias).toBe('Cat-cow');
    expect(rows.find((d) => d.id === 'calme-marche-respiration')?.alias).toBe('');
  });

  it('lecteur : schéma de l’étape, figé en pause, retourné côté droit', async () => {
    const p = await page('?routine=echauffer-squat&lecture=1&version=courte');
    vi.stubGlobal('fetch', fetcher);
    p.startPlayer();
    // Première étape : vélo ou rameur, sans schéma.
    expect(p.stepSvg()).toBe('');
    expect(p.stepSvgClass()).toBe('');
    const i = p.steps.findIndex((s) => s.drillId === 'dyn-squat-lent');
    expect(i).toBeGreaterThan(0);
    p.pi = i;
    expect(p.stepSvg()).toBe('');
    await flush();
    expect(p.stepSvg()).toBe(svg);
    expect(fetcher).toHaveBeenCalledWith('/exercises/mob-dyn-squat-lent.svg');
    p.togglePause();
    expect(p.stepSvgClass()).toBe('k-ill-paused');
    const right = p.steps.findIndex((s) => s.side === 'D');
    p.pi = right;
    expect(p.stepSvgClass()).toBe('k-ill-paused k-mirror');
    p.togglePause();
    expect(p.stepSvgClass()).toBe('k-mirror');
  });

  it('gabarit : schéma en tête de fiche et dans le lecteur, nom usuel', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const html = readFileSync(resolve(__dirname, '../../apps/web/src/pages/mobility.html'), 'utf8');
    expect(html).toContain('x-svg="drillSvg()"');
    expect(html).toContain('x-svg="stepSvg()"');
    expect(html).toContain(':class="stepSvgClass()"');
    expect(html).toContain('x-text="drillAlias()"');
    expect(html).toContain('x-text="d.alias"');
  });

  it('schémas décoratifs pour les lecteurs d’écran : le nom est déjà écrit juste au-dessus', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const html = readFileSync(resolve(__dirname, '../../apps/web/src/pages/mobility.html'), 'utf8');
    const boxes = [...html.matchAll(/<div[^>]*x-svg="(?:drill|step)Svg\(\)"[^>]*>/g)].map(
      (m) => m[0],
    );
    expect(boxes).toHaveLength(2);
    for (const b of boxes) expect(b).toContain('aria-hidden="true"');
    // Fiche : même cadre que « Comment exécuter » dans Séances.
    expect(html).toMatch(/<div class="k-ill-frame">\s*<div[^>]*x-svg="drillSvg\(\)"/);
  });

  it('CSS : la pause fige vraiment les poses, l’anneau rétrécit sous le schéma', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(
      resolve(__dirname, '../../apps/web/src/lib/exercise-illustrations.css'),
      'utf8',
    );
    // Le raccourci « animation » remet play-state à running : la règle de pause doit
    // être au moins aussi spécifique et placée après.
    const anim = css.indexOf('.k-ill-anim .k-fa ~ .k-fb {\n  animation: k-pose');
    const pause = css.indexOf(
      '.k-ill-anim.k-ill-paused .k-fa ~ .k-fb {\n  animation-play-state: paused',
    );
    expect(anim).toBeGreaterThan(-1);
    expect(pause).toBeGreaterThan(anim);
    expect(css).toContain('.k-ill-anim.k-ill-paused .k-fa,');
    expect(css).not.toContain('.k-ill-paused * {');
    // Schéma w-24 + mt-2 = 6.5rem retirés à l'anneau : la scène garde sa hauteur.
    const html = readFileSync(resolve(__dirname, '../../apps/web/src/pages/mobility.html'), 'utf8');
    expect(html).toMatch(/class="k-ill k-ill-anim mt-2 aspect-square w-24"/);
    expect(html).toContain('w-[min(82vw,22rem)]');
    expect(css).toContain(
      '.k-ill:has(> svg) ~ .k-ring-box {\n  width: calc(min(82vw, 22rem) - 6.5rem);',
    );
    expect(css).toContain('.k-ill:has(> svg) ~ .k-stage-digits {');
  });
});

describe('page Mobilité : mesure d’angle au téléphone', () => {
  const G = 9.81;
  const rad = (d: number) => (d * Math.PI) / 180;
  /** Téléphone incliné de `deg` par rapport à la verticale (axe y, signe iOS négatif). */
  const tilt = (deg: number, sign = -1) => ({
    x: 0,
    y: sign * G * Math.cos(rad(deg)),
    z: G * Math.sin(rad(deg)),
  });
  /** Envoie la même mesure toutes les 100 ms pendant `ms`. */
  function feed(g: { x: number; y: number; z: number }, ms: number) {
    for (let t = 0; t < ms; t += 100) {
      vi.advanceTimersByTime(100);
      motion.cb?.(g, Date.now());
    }
  }
  beforeEach(() => {
    motion.granted = true;
    motion.cb = null;
    motion.stop.mockClear();
  });

  it('tibia : 3 s pour se placer, angle stable copié dans le côté mesuré, repère publié', async () => {
    const p = await page('?test=fente-angle-tibia');
    expect(p.testHasSensor()).toBe(true);
    expect(p.testIsNumeric()).toBe(true);
    expect(p.testUnit()).toBe('°');
    expect(p.measureLabel('left')).toBe('Mesurer à gauche avec le téléphone');
    await p.startMeasure('left');
    expect(p.meas.phase).toBe('wait');
    expect(p.measuring()).toBe(true);
    // Pendant la mise en place, l'angle s'affiche mais n'est pas retenu.
    feed(tilt(10), 2500);
    expect(p.meas.phase).toBe('wait');
    expect(p.measLive()).toBe('10°');
    feed(tilt(33), 2000);
    expect(p.meas.phase).toBe('done');
    expect(p.form.left).toBe('33');
    expect(p.measText()).toBe(
      'Mesuré : 33°. Dans la moyenne des jeunes adultes en bonne santé (≈ 30°).',
    );
    expect(motion.stop).toHaveBeenCalled();
    // Le même téléphone, signes d'axes d'Android : même angle.
    await p.startMeasure('right');
    feed(tilt(22, 1), 5000);
    expect(p.form.right).toBe('22');
    expect(p.measText()).toMatch(/^Mesuré : 22°\. 8° sous la moyenne/);
    await p.saveTest();
    expect(store.get(STORAGE_KEYS.MOBILITY_ROM_TESTS)).toEqual([
      expect.objectContaining({ testId: 'fente-angle-tibia', left: 33, right: 22 }),
    ]);
    expect(p.trendRows()[0]!.text).toBe('G 33° · D 22° · écart 11° (à surveiller)');
  });

  it('bras : départ bras le long du corps, puis angle retenu bras levé', async () => {
    const p = await page('?test=flexion-epaule-angle');
    await p.startMeasure('right');
    expect(p.meas.phase).toBe('ref');
    expect(p.measText()).toMatch(/^Bras droit tendu le long du corps/);
    feed(tilt(0), 1200);
    expect(p.meas.phase).toBe('go');
    // Passage par l'horizontale : pas retenu tant que ça bouge.
    for (const d of [30, 60, 90, 120, 150]) feed(tilt(d), 200);
    expect(p.meas.phase).toBe('go');
    feed(tilt(155), 2500);
    expect(p.meas.phase).toBe('done');
    expect(p.form.right).toBe('155');
    expect(p.measText()).toBe('Mesuré : 155°. Dans la moyenne des adultes (≈ 160°).');
  });

  it('sans capteur ou accès refusé : message, saisie à la main', async () => {
    const p = await page('?test=fente-angle-tibia');
    await p.startMeasure('left');
    vi.advanceTimersByTime(3000);
    expect(p.meas.phase).toBe('error');
    expect(p.measText()).toMatch(/Pas de capteur de mouvement/);
    expect(motion.stop).toHaveBeenCalled();
    motion.granted = false;
    await p.startMeasure('left');
    expect(p.measText()).toMatch(/refusé/);
    // Annuler efface la consigne.
    p.cancelMeasure();
    expect(p.meas.phase).toBe('');
    // Tests sans capteur : pas de bouton.
    const q = await page('?test=knee-to-wall');
    expect(q.testHasSensor()).toBe(false);
    expect(q.testUnit()).toBe('cm');
    await q.startMeasure('left');
    expect(q.meas.phase).toBe('');
  });

  it('saisie à la main en degrés : bornes et arrondi au degré', async () => {
    const p = await page('?test=flexion-epaule-angle');
    p.form.left = '190';
    await p.saveTest();
    expect(p.formError).toBe('Indique une valeur entre 0 et 180°.');
    p.form.left = '150,4';
    p.form.right = '';
    await p.saveTest();
    expect(p.formError).toBe('');
    expect(store.get(STORAGE_KEYS.MOBILITY_ROM_TESTS)).toEqual([
      expect.objectContaining({ testId: 'flexion-epaule-angle', left: 150 }),
    ]);
  });
});

describe('page Mobilité : historique (?historique=1)', () => {
  /** Routine du journal faite il y a `daysAgo` jours (aujourd'hui : jeudi 3 déc. 2026). */
  const done = (id: string, daysAgo: number, durationSec = 600, routineId = 'calme-general') => ({
    id,
    routineId,
    version: 'courte',
    doneAt: new Date(2026, 11, 3 - daysAgo, 8).toISOString(),
    durationSec,
    stepsDone: 4,
    stepsTotal: 4,
    updatedAt: 'x',
  });

  it('écran porté par la requête, titre, retour vers la liste', async () => {
    expect(screenKey('?historique=1')).toBe('historique');
    const p = await page('?historique=1');
    expect(p.view).toBe('history');
    expect(p.isList()).toBe(false);
    expect(p.title()).toBe('Historique');
    expect(p.backHref()).toMatch(/^\/mobilite\?objectif=/);
  });

  it('journal vide : bilan à zéro, aucun test, graphique des 12 semaines vide', async () => {
    const p = await page('?historique=1');
    expect(p.histTotals()).toEqual({
      headline: 'Aucune routine enregistrée pour l’instant',
      since: '',
      best: '',
    });
    expect(p.romProgress()).toEqual([]);
    expect(p.hasHistory()).toBe(false);
    expect(p.weeksCaption()).toBe('Moyenne : 0 min par semaine · cette semaine : 0 min');
    expect(p.weeksSvg().match(/<rect /g)).toHaveLength(12);
  });

  it('bilan, semaines, journal complet par pages de 30', async () => {
    const log = Array.from({ length: 35 }, (_, i) => done(`e${i}`, i, 600));
    store.set(STORAGE_KEYS.MOBILITY_LOG, log);
    const p = await page('?historique=1');
    expect(p.histTotals()).toEqual({
      headline: '35 routines au total · 5 h 50',
      since: 'Depuis le 30 oct.',
      best: 'Plus longue série : 35 jours d’affilée',
    });
    // Semaine en cours (lundi 30 nov. → jeudi 3) : 4 routines de 10 min.
    expect(p.weeksCaption()).toBe('Moyenne : 29 min par semaine · cette semaine : 40 min');
    expect(p.historyAll()).toHaveLength(30);
    expect(p.historyHasMore()).toBe(true);
    p.showMoreHistory();
    expect(p.historyAll()).toHaveLength(35);
    expect(p.historyHasMore()).toBe(false);
    // L'écran liste garde les 10 dernières.
    expect(p.history()).toHaveLength(10);
  });

  it('progrès des tests : premier et dernier résultat, évolution ; tests jamais faits absents', async () => {
    store.set(STORAGE_KEYS.MOBILITY_ROM_TESTS, [
      { id: 'r1', testId: 'knee-to-wall', date: '2026-10-20', left: 7, right: 9, updatedAt: 'a' },
      { id: 'r2', testId: 'knee-to-wall', date: '2026-11-20', left: 9, right: 10, updatedAt: 'b' },
      { id: 'r3', testId: 'toe-touch', date: '2026-11-25', value: 5, updatedAt: 'c' },
    ]);
    const p = await page('?historique=1');
    const rows = p.romProgress();
    expect(rows.map((r) => r.id)).toEqual(['knee-to-wall', 'toe-touch']);
    expect(rows[0]).toMatchObject({
      href: '/mobilite?test=knee-to-wall',
      count: '2 résultats',
      trend: 'mieux',
    });
    expect(rows[0]!.meta).toMatch(/^20 oct\. : .+ → 20 nov\. : /);
    expect(rows[1]).toMatchObject({ count: '1 résultat', trend: '' });
  });

  it('courbe d’un test : dès deux résultats, côté le plus limité ; jamais pour un test noté', async () => {
    store.set(STORAGE_KEYS.MOBILITY_ROM_TESTS, [
      { id: 'r1', testId: 'knee-to-wall', date: '2026-10-20', left: 7, right: 9, updatedAt: 'a' },
    ]);
    const one = await page('?test=knee-to-wall');
    expect(one.testChartSvg()).toBe('');
    expect(one.testChartScrub()).toBeNull();

    store.set(STORAGE_KEYS.MOBILITY_ROM_TESTS, [
      { id: 'r1', testId: 'knee-to-wall', date: '2026-10-20', left: 7, right: 9, updatedAt: 'a' },
      {
        id: 'r2',
        testId: 'knee-to-wall',
        date: '2026-11-20',
        left: 9.5,
        right: 10,
        updatedAt: 'b',
      },
    ]);
    const p = await page('?test=knee-to-wall');
    expect(p.testChartSvg()).toContain('<svg');
    const scrub = p.testChartScrub()!;
    expect(scrub.points.map((pt) => [pt.label, pt.value])).toEqual([
      ['20 oct.', '7 cm'],
      ['20 nov.', '9,5 cm'],
    ]);
    expect(p.testChartNote()).toBe('Courbe : ton côté le plus limité à chaque test.');

    store.set(STORAGE_KEYS.MOBILITY_ROM_TESTS, [
      { id: 'g1', testId: 'squat-profond', date: '2026-10-20', value: 1, updatedAt: 'a' },
      { id: 'g2', testId: 'squat-profond', date: '2026-11-20', value: 2, updatedAt: 'b' },
    ]);
    const graded = await page('?test=squat-profond');
    expect(graded.testChartSvg()).toBe('');
  });
});

describe('historique de mobilité : formats', () => {
  it('totalDuration : minutes sous l’heure, puis heures et minutes', () => {
    expect(totalDuration(0)).toBe('0 min');
    expect(totalDuration(59)).toBe('59 min');
    expect(totalDuration(60)).toBe('1 h 00');
    expect(totalDuration(185)).toBe('3 h 05');
  });

  it('historyDay : relatif sur 7 jours, l’année seulement hors de l’année en cours', () => {
    const now = new Date(2026, 11, 3, 18);
    expect(historyDay(new Date(2026, 11, 3, 8).toISOString(), now)).toBe('Aujourd’hui');
    expect(historyDay(new Date(2026, 10, 2, 8).toISOString(), now)).toBe(
      relativeDay(new Date(2026, 10, 2, 8).toISOString(), now),
    );
    expect(historyDay(new Date(2025, 10, 2, 8).toISOString(), now)).toMatch(/2025/);
  });

  it('weekBarsSvg : une barre par semaine, semaine en cours pleine, semaine vide estompée', () => {
    const svg = weekBarsSvg([
      { start: '2026-11-23', minutes: 0 },
      { start: '2026-11-30', minutes: 20 },
      { start: '2026-12-07', minutes: 40 },
    ]);
    expect(svg.match(/<rect /g)).toHaveLength(3);
    expect(svg).toContain('fill-opacity="0.2"');
    expect(svg).toContain('fill-opacity="1"');
    expect(svg).toContain('40 min');
    expect(svg).toContain('aria-hidden="true"');
    expect(weekBarsSvg([])).toBe('');
  });
});
