/**
 * Séances › Historique complet : filtre par modèle (mémorisé), sections par mois
 * ou par modèle, rendu progressif ; relancer une séance ramène sur la séance en cours.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';

vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/lazy-component.js', () => ({
  loadTrainingCalendar: vi.fn(async () => {}),
  loadMuscleMap: vi.fn(async () => {}),
}));
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({
    storage: {
      set: vi.fn(async () => {}),
      get: vi.fn(async () => null),
      remove: vi.fn(async () => {}),
      keys: vi.fn(async () => []),
    },
  })),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import {
  currentHistoryIdx,
  forgetScroll,
  rememberScroll,
} from '../../apps/web/src/lib/nav-motion.js';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import type { WorkoutSession, WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

const TEMPLATES: WorkoutTemplate[] = [
  {
    id: 'push',
    name: 'Push A',
    createdAt: '2026-01-01T00:00:00Z',
    exercises: [{ exerciseId: 'bench', sets: 3, targetReps: 8, targetRpe: 8 }],
  },
  {
    id: 'legs',
    name: 'Jambes B',
    createdAt: '2026-01-01T00:00:00Z',
    exercises: [{ exerciseId: 'squat', sets: 3, targetReps: 5, targetRpe: 8 }],
  },
];

/** n séances, une tous les 2 jours depuis le 1er juillet 2026 (ordre chronologique). */
function history(n: number): WorkoutSession[] {
  return Array.from({ length: n }, (_, i) => {
    const day = new Date(Date.UTC(2026, 6, 1 + i * 2, 10));
    const kind = i % 3;
    return {
      id: `s${i}`,
      name: kind === 0 ? 'Push A' : kind === 1 ? 'Jambes B' : 'Séance libre (x)',
      ...(kind === 0 ? { templateId: 'push' } : kind === 1 ? { templateId: 'legs' } : {}),
      startedAt: day.toISOString(),
      endedAt: new Date(day.getTime() + 3_600_000).toISOString(),
      durationMin: 60,
      entries: [{ exerciseId: kind === 1 ? 'squat' : 'bench', sets: [] }],
    } as WorkoutSession;
  });
}

function makePage(n = 70) {
  const p = seances();
  p.templates = TEMPLATES;
  p.sessions = history(n);
  return p;
}

let ls: Map<string, string>;
let rafs: Array<() => void>;
let title: { scrollIntoView: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
let reduced: boolean;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-29T10:00:00Z'));
  ls = new Map();
  rafs = [];
  reduced = false;
  title = { scrollIntoView: vi.fn(), focus: vi.fn() };
  vi.stubGlobal('window', {
    dispatchEvent: vi.fn(),
    matchMedia: () => ({ matches: reduced }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
  });
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => rafs.push(cb));
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'seances-current' ? title : null),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ids = (list: readonly { id: string }[]) => list.map((s) => s.id);

describe('historique complet', () => {
  it('toutes les séances, plus récentes d’abord, par mois ; rendu progressif', () => {
    const p = makePage(70);
    expect(p.historyFiltered()).toHaveLength(70); // plus de limite à 5
    expect(p.historyFiltered()[0]!.id).toBe('s69');
    const sections = p.historySections();
    expect(sections[0]).toMatchObject({ key: '2026-11', label: 'Novembre 2026' });
    expect(sections[0]!.meta).toMatch(/^· \d+ séances$/);
    // 8 séances rendues d'abord (un écran), la suite en approchant du bas.
    expect(sections.reduce((n, g) => n + g.sessions.length, 0)).toBe(8);
    expect(p.historyHasMore()).toBe(true);
    for (let i = 0; i < 3; i++) p.showMoreHistory();
    expect(p.historySections().reduce((n, g) => n + g.sessions.length, 0)).toBe(70);
    expect(p.historyHasMore()).toBe(false);
    // Mémoïsé : même tableau tant que rien ne change.
    expect(p.historySections()).toBe(p.historySections());
  });

  it('retour sur la page laissée plus bas : autant de séances d’emblée ; visite neuve : un écran', () => {
    makePage(70).showMoreHistory(); // 38 affichées
    rememberScroll(currentHistoryIdx(), 1800);
    expect(makePage(70).historyShown).toBe(38);
    forgetScroll(currentHistoryIdx());
    expect(makePage(70).historyShown).toBe(8);
  });

  it('filtres par modèle avec leur nombre ; filtre mémorisé, calendrier filtré', () => {
    const p = makePage(9);
    expect(p.historyFacets().map((f) => f.text)).toEqual([
      'Tous · 9',
      'Jambes B · 3', // à égalité : le plus récent d'abord
      'Push A · 3',
      'Libre · 3',
    ]);
    expect(p.historyFilterPressed('all')).toBe('true');
    p.setHistoryFilter('t:legs');
    expect(p.historyFilterPressed('t:legs')).toBe('true');
    expect(ids(p.historyFiltered())).toEqual(['s7', 's4', 's1']);
    expect(ids(p.historySections().flatMap((g) => g.sessions))).toEqual(['s7', 's4', 's1']);
    expect(JSON.parse(ls.get(STORAGE_KEYS.HISTORY_PREFS)!)).toEqual({
      filter: 't:legs',
      group: 'date',
    });
    p.setHistoryFilter('t:legs'); // déjà choisi : rien
    // Filtre disparu (modèle sans séance) → « Tous ».
    p.historyFilter = 'n:inconnu';
    expect(p.historyFilterKey()).toBe('all');
    expect(p.historyFiltered()).toHaveLength(9);
  });

  it('par modèle : sections par fréquence, nombre et dernière date', () => {
    const p = makePage(10);
    p.showHistoryBy('template');
    expect(p.historyByPressed('template')).toBe('true');
    expect(p.historyByPressed('date')).toBe('false');
    const sections = p.historySections();
    expect(sections.map((g) => g.label)).toEqual(['Push A', 'Jambes B', 'Libre']);
    expect(sections[0]!.meta).toBe('· 4 séances · 19 juil.');
    expect(ids(sections[0]!.sessions)).toEqual(['s9', 's6', 's3', 's0']);
    expect(JSON.parse(ls.get(STORAGE_KEYS.HISTORY_PREFS)!).group).toBe('template');
    // Pastille de modèle de chaque ligne.
    expect(p.sessionTypeLabel(p.sessions[0]!)).toBe('Push A');
    expect(p.sessionTypeLabel(p.sessions[2]!)).toBe('Libre');
    expect(p.sessionTypeLabel({ ...p.sessions[0]!, id: 'hors-liste' })).toBe('Push A');
  });

  it('page quittée avant la fin du chargement : ni minuteur ni $watch branchés après coup', async () => {
    const setInterval = vi.fn(() => 1);
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      setInterval,
      clearInterval: vi.fn(),
    });
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: vi.fn() });
    const p = seances();
    const watch = vi.fn();
    (p as unknown as { $watch: typeof watch }).$watch = watch;
    const loading = p.init();
    p.destroy(); // l'utilisateur change d'écran pendant le chargement
    await loading;
    expect(setInterval).not.toHaveBeenCalled();
    expect(watch).not.toHaveBeenCalled();
    expect(p.tickHandle).toBeNull();
  });

  it('choix relus à l’ouverture ; la suite se charge en approchant du bas', async () => {
    ls.set(STORAGE_KEYS.HISTORY_PREFS, JSON.stringify({ filter: 't:push', group: 'template' }));
    const on = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal('window', {
      ...on,
      dispatchEvent: vi.fn(),
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
    });
    const sentinel = { id: 'seances-history-more' };
    vi.stubGlobal('document', { ...on, getElementById: () => sentinel });
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: vi.fn() });
    let onSeen: (e: Array<{ isIntersecting: boolean }>) => void = () => {};
    const io = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    vi.stubGlobal(
      'IntersectionObserver',
      vi.fn(function (cb: typeof onSeen) {
        onSeen = cb;
        return io;
      }),
    );
    const p = seances();
    await p.init();
    expect(p.historyFilter).toBe('t:push');
    expect(p.historyGroup).toBe('template');
    expect(io.observe).toHaveBeenCalledWith(sentinel);

    p.templates = TEMPLATES;
    p.sessions = history(70);
    p.historyFilter = 'all';
    onSeen([{ isIntersecting: false }]);
    expect(p.historyShown).toBe(8);
    onSeen([{ isIntersecting: true }]);
    expect(p.historyShown).toBe(38);
    const twoFrames = (): void => {
      for (let i = 0; i < 2; i++) rafs.splice(0).forEach((cb) => cb());
    };
    twoFrames(); // nouvelle mesure (toujours visible ?)
    expect(io.unobserve).toHaveBeenCalledWith(sentinel);
    expect(io.observe).toHaveBeenCalledTimes(2);
    onSeen([{ isIntersecting: true }]);
    onSeen([{ isIntersecting: true }]); // tout est rendu : rien de plus
    expect(p.historyShown).toBe(98);
    // Autre tri : la liste raccourcit, son bas déjà à l'écran est mesuré de nouveau.
    twoFrames();
    io.observe.mockClear();
    p.showHistoryBy('date');
    expect(p.historyShown).toBe(8);
    twoFrames();
    expect(io.observe).toHaveBeenCalledTimes(1);
    p._observeHistoryEnd(); // déjà en place : pas de second observateur
    expect(IntersectionObserver).toHaveBeenCalledTimes(1);
    p.destroy();
    expect(io.disconnect).toHaveBeenCalled();
  });

  it('séance passée en saisie : section en tête', () => {
    const p = makePage(3);
    p.openPastSession();
    p.createPastSession();
    const [first] = p.historySections();
    expect(first).toMatchObject({ key: 'draft', meta: '· À enregistrer' });
    expect(first!.sessions[0]!.id).toBe(p.editingSession!.id);
  });

  it('séance passée à une date ancienne : enregistrée, rangée avec son modèle et montrée', async () => {
    const scrolled = { scrollIntoView: vi.fn() };
    vi.stubGlobal('document', {
      getElementById: (id: string) => (id.startsWith('history-') ? scrolled : null),
    });
    const p = makePage(70);
    p.setHistoryFilter('t:legs'); // le filtre cache les séances Push A
    p.openPastSession();
    p.pastSheet!.date = '2026-06-15'; // avant toute l'historique : 71e séance
    p.pastSheet!.time = '18:00';
    p.pastSheet!.templateId = 'push';
    p.createPastSession();
    const id = p.editingSession!.id;
    await p.saveEditedSession();
    expect(p.sessions.some((s) => s.id === id)).toBe(true);
    expect(p.sessionTypeLabel(p.sessions.find((s) => s.id === id)!)).toBe('Push A');
    // Filtre levé, rendu étendu jusqu'à elle, toujours ouverte, puis défilement.
    expect(p.historyFilterKey()).toBe('all');
    expect(p.historyShown).toBe(71);
    expect(p.historyFiltered().at(-1)!.id).toBe(id);
    expect(p.expandedSessionId).toBe(id);
    while (rafs.length) rafs.splice(0).forEach((cb) => cb());
    expect(scrolled.scrollIntoView).toHaveBeenCalled();
  });

  it('modèle renommé puis supprimé : la séance garde un type lisible', () => {
    const p = makePage(6);
    p.templates = [{ ...TEMPLATES[0]!, name: 'Poussée' }, TEMPLATES[1]!];
    expect(p.sessionTypeLabel(p.sessions[0]!)).toBe('Poussée'); // renommé : nouveau nom
    expect(p.historyFacets().map((f) => f.text)).toContain('Poussée · 2');
    p.templates = [TEMPLATES[1]!]; // supprimé : nom de la séance
    expect(p.sessionTypeLabel(p.sessions[0]!)).toBe('Push A');
    expect(p.historyFacets().map((f) => f.text)).toContain('Push A · 2');
  });

  it('depuis le calendrier : défilement après l’affichage de la liste (deux images)', () => {
    const row = { scrollIntoView: vi.fn() };
    vi.stubGlobal('document', {
      getElementById: (id: string) => (id === 'history-s3' ? row : null),
    });
    const p = makePage(5);
    p.setHistoryView('calendar');
    p.showSessionInList('s3');
    rafs.splice(0).forEach((cb) => cb()); // image où Alpine affiche la liste
    expect(row.scrollIntoView).not.toHaveBeenCalled();
    rafs.splice(0).forEach((cb) => cb());
    expect(row.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('depuis le calendrier : séance ancienne rendue dans la liste', () => {
    const p = makePage(70);
    p.setHistoryView('calendar');
    p.showSessionInList('s0'); // la plus ancienne : 70e
    expect(p.historyView).toBe('list');
    expect(p.historyShown).toBe(70);
    expect(p.expandedSessionId).toBe('s0');
  });
});

describe('relancer une séance : retour direct sur la séance en cours', () => {
  /** Exécute les images en attente (et celles qu'elles demandent). */
  const revealed = () => {
    while (rafs.length) rafs.splice(0).forEach((cb) => cb());
    return title;
  };

  it('attend que la section soit affichée (x-show : une image) avant de défiler', () => {
    const p = makePage(2);
    p.startFromTemplate('push');
    rafs.splice(0).forEach((cb) => cb()); // image où Alpine affiche la section
    expect(title.scrollIntoView).not.toHaveBeenCalled();
    expect(title.focus).not.toHaveBeenCalled();
    rafs.splice(0).forEach((cb) => cb());
    expect(title.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(title.focus).toHaveBeenCalledTimes(1);
  });

  it('depuis l’historique : feuilles fermées, défilement doux, titre focalisé', () => {
    const p = makePage(3);
    p.showTemplates = true;
    p.expandedSessionId = 's1';
    p.duplicateSession('s1');
    expect(p.currentSession?.templateId).toBe('legs');
    expect(p.showTemplates).toBe(false);
    expect(p.expandedSessionId).toBeNull();
    const t = revealed();
    expect(t.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(t.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('mouvement réduit : défilement immédiat', () => {
    reduced = true;
    const p = makePage(3);
    p.startFromTemplate('push');
    expect(revealed().scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
  });

  it('reprendre la dernière, séance libre, générée : même retour ; la reprise garde le modèle', () => {
    const p = makePage(4); // dernière : s3 (Push A)
    p.quickRestartLast();
    expect(p.currentSession).toMatchObject({ name: 'Poussée A (reprise)', templateId: 'push' });
    expect(revealed().focus).toHaveBeenCalledTimes(1);
    p.currentSession = null;
    p.startFreeSession();
    expect(revealed().focus).toHaveBeenCalledTimes(2);
    p.currentSession = null;
    p.exercises = [
      {
        id: 'bench',
        name: 'Développé couché',
        muscles: ['chest'],
        equipment: 'barbell',
        incrementKg: 2.5,
      },
    ];
    p.showAutoGen = true;
    p.startAutoWorkout('push');
    expect(p.showAutoGen).toBe(false);
    expect(revealed().focus).toHaveBeenCalledTimes(3);
  });

  it('sans le titre à l’écran : rien ne casse', () => {
    vi.stubGlobal('document', { getElementById: () => null });
    const p = makePage(1);
    p.startFreeSession();
    expect(() => revealed()).not.toThrow();
  });
});
