/**
 * Pesées et mensurations à une date choisie (pages bodyweight / mensurations) :
 * saisie passée insérée à sa place, confirmation avant de remplacer le même jour,
 * modification (y compris de la date), suppression annulable, poids actuel inchangé.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const stored = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => stored.get(k) ?? null),
  set: vi.fn(async (k: string, v: unknown) => void stored.set(k, v)),
  remove: vi.fn(async (k: string) => void stored.delete(k)),
  keys: vi.fn(async () => [...stored.keys()]),
  clear: vi.fn(),
};

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/health.js', () => ({ writeBodyweight: vi.fn() }));
vi.mock('../../apps/web/src/lib/haptics.js', () => ({
  hapticLight: vi.fn(),
  hapticSuccess: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));
vi.mock('@capacitor/camera', () => ({ Camera: {}, CameraResultType: {}, CameraSource: {} }));

import { STORAGE_KEYS } from '@kinetic/core';
import { bodyweight } from '../../apps/web/src/pages/bodyweight.page.js';
import { mensurations } from '../../apps/web/src/pages/mensurations.page.js';
import { localIsoDate } from '../../apps/web/src/lib/widget.js';
import { writeBodyweight } from '../../apps/web/src/lib/health.js';

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localIsoDate(d);
}

const events: Event[] = [];
const listeners = new Map<string, Set<() => void>>();

beforeEach(() => {
  stored.clear();
  events.length = 0;
  listeners.clear();
  vi.clearAllMocks();
  vi.stubGlobal('window', {
    dispatchEvent: (e: Event) => {
      events.push(e);
      for (const fn of listeners.get(e.type) ?? []) fn();
    },
    addEventListener: (type: string, fn: () => void) =>
      void listeners.set(type, (listeners.get(type) ?? new Set()).add(fn)),
    removeEventListener: (type: string, fn: () => void) => void listeners.get(type)?.delete(fn),
  });
  vi.stubGlobal('document', { getElementById: () => null });
});
afterEach(() => vi.unstubAllGlobals());

const bw = (date: string, weight: number) => ({ date, weight, bodyFatPct: null, note: null });

describe('pesée à une date choisie', () => {
  it('date par défaut = aujourd’hui (local), date future refusée', () => {
    const s = bodyweight();
    expect(s.newDate).toBe(localIsoDate());
    s.newWeight = 80;
    expect(s.canSave).toBe(true);
    s.newDate = '2999-01-01';
    expect(s.dateError).toMatch(/futur/);
    expect(s.canSave).toBe(false);
    s.newDate = '1999-12-31';
    expect(s.canSave).toBe(false);
  });

  it('une pesée passée s’insère à sa place sans toucher au poids actuel', async () => {
    const s = bodyweight();
    s.entriesRead = true;
    s.entries = [bw(daysAgo(30), 84), bw(daysAgo(1), 80)];
    s.newDate = daysAgo(10);
    s.newWeight = 82;
    await s.addEntry();
    expect(s.entries.map((e) => e.weight)).toEqual([84, 82, 80]);
    expect(s.latest?.weight).toBe(80);
    expect(stored.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual(s.entries);
    expect(writeBodyweight).toHaveBeenCalledWith(82, null, daysAgo(10));
    // Formulaire remis à zéro, date revenue à aujourd'hui.
    expect(s.newWeight).toBeNull();
    expect(s.newDate).toBe(localIsoDate());
  });

  it('demande confirmation avant de remplacer la pesée du même jour', async () => {
    const s = bodyweight();
    s.entriesRead = true;
    s.entries = [bw(daysAgo(5), 81), bw(daysAgo(1), 80)];
    s.newDate = daysAgo(5);
    s.newWeight = 81.6;
    await s.addEntry();
    expect(s.askReplace).toBe(true);
    expect(s.replaceMessage).toMatch(/existe déjà/);
    expect(storage.set).not.toHaveBeenCalled();
    s.cancelReplace();
    expect(s.askReplace).toBe(false);
    await s.addEntry(); // redemande
    await s.addEntry(); // confirmé
    expect(s.entries.map((e) => e.weight)).toEqual([81.6, 80]);
    expect(s.undoEntries).not.toBeNull();
  });

  it('modifie une pesée et sa date depuis l’historique', async () => {
    const s = bodyweight();
    s.entriesRead = true;
    s.entries = [bw(daysAgo(20), 85), bw(daysAgo(10), 83), bw(daysAgo(1), 80)];
    s.startEdit(s.entries[1]!);
    expect(s.formTitle).toBe('Modifier la pesée');
    expect(s.newWeight).toBe(83);
    s.newDate = daysAgo(12);
    s.newWeight = 83.4;
    expect(s.replaceTarget).toBeNull();
    await s.addEntry();
    expect(s.entries.map((e) => [e.date, e.weight])).toEqual([
      [daysAgo(20), 85],
      [daysAgo(12), 83.4],
      [daysAgo(1), 80],
    ]);
    expect(s.editingDate).toBeNull();
  });

  it('supprime une pesée avec annulation possible', async () => {
    const s = bodyweight();
    const before = [bw(daysAgo(3), 81), bw(daysAgo(1), 80)];
    s.entriesRead = true;
    s.entries = before;
    await s.removeEntry(daysAgo(1));
    expect(s.entries).toHaveLength(1);
    expect(s.undoLabel).toMatch(/supprimée/);
    await s.undoLast();
    expect(s.entries).toEqual(before);
    expect(stored.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual(before);
  });

  it('poids actuel = pesée la plus récente même si le tableau est désordonné', () => {
    const s = bodyweight();
    s.entriesRead = true;
    s.entries = [bw(daysAgo(1), 80), bw(daysAgo(40), 90)];
    expect(s.latest?.weight).toBe(80);
  });
});

describe('mensurations à une date choisie', () => {
  it('enregistre à la date choisie (locale) sans toucher aux autres dates', async () => {
    const s = mensurations();
    s.entriesRead = true;
    s.entries = [{ id: 'a', date: daysAgo(1), waist: 80 }];
    expect(s.fDate).toBe(localIsoDate());
    s.fDate = daysAgo(20);
    s.fWaist = 83;
    await s.addEntry();
    expect(s.entries.map((e) => [e.date, e.waist])).toEqual([
      [daysAgo(20), 83],
      [daysAgo(1), 80],
    ]);
    expect(s.currentValue('waist')).toBe(80);
  });

  it('refuse une date future', async () => {
    const s = mensurations();
    s.fDate = '2999-01-01';
    s.fWaist = 80;
    expect(s.canSave).toBe(false);
    await s.addEntry();
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('fusion avec les mesures du même jour seulement après confirmation', async () => {
    const s = mensurations();
    s.entriesRead = true;
    s.entries = [
      { id: 'a', date: daysAgo(10), waist: 82, neck: 38 },
      { id: 'b', date: daysAgo(1), waist: 80 },
    ];
    s.fDate = daysAgo(10);
    s.fWaist = 81;
    await s.addEntry();
    expect(s.askMerge).toBe(true);
    expect(storage.set).not.toHaveBeenCalled();
    await s.addEntry();
    expect(s.entries).toHaveLength(2);
    expect(s.entries[0]).toMatchObject({ id: 'a', waist: 81, neck: 38 });
    expect(s.entries[1]).toEqual({ id: 'b', date: daysAgo(1), waist: 80 });
  });

  it('modifie une entrée (valeurs et date) et supprime avec annulation', async () => {
    const s = mensurations();
    s.entriesRead = true;
    s.entries = [
      { id: 'a', date: daysAgo(10), waist: 82, chest: 100 },
      { id: 'b', date: daysAgo(1), waist: 80 },
    ];
    s.startEdit(s.entries[0]!);
    expect(s.fChest).toBe(100);
    s.fChest = null; // mesure retirée
    s.fDate = daysAgo(15);
    await s.addEntry();
    expect(s.entries[0]).toMatchObject({ id: 'a', date: daysAgo(15), waist: 82 });
    expect(s.entries[0]!.chest).toBeUndefined();
    expect(s.entrySummary(s.entries[0]!)).toBe('Taille 82');

    const before = s.entries;
    await s.removeEntry('b');
    expect(s.entries).toHaveLength(1);
    await s.undoLast();
    expect(s.entries).toEqual(before);
  });
});

describe('« Annuler » ne fait jamais perdre une saisie faite après', () => {
  it('pesées : un remplacement puis une nouvelle pesée — le bandeau d’annulation disparaît', async () => {
    const s = bodyweight();
    s.entriesRead = true;
    s.entries = [bw(daysAgo(5), 80), bw(daysAgo(1), 79)];
    s.newDate = daysAgo(5);
    s.newWeight = 81;
    await s.addEntry();
    await s.addEntry(); // confirmation « Remplacer »
    expect(s.undoEntries).not.toBeNull();
    // Nouvelle pesée d'aujourd'hui pendant que le bandeau est affiché.
    s.newWeight = 78;
    await s.addEntry();
    await s.undoLast();
    expect(s.entries.map((e) => e.weight)).toEqual([81, 79, 78]);
    expect(stored.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual(s.entries);
  });

  it('mensurations : une suppression puis une nouvelle mesure — l’annulation ne l’efface pas', async () => {
    const s = mensurations();
    s.entriesRead = true;
    s.entries = [
      { id: 'a', date: daysAgo(10), waist: 82 },
      { id: 'b', date: daysAgo(1), waist: 80 },
    ];
    await s.removeEntry('a');
    s.fWaist = 79;
    await s.addEntry();
    await s.undoLast();
    expect(s.entries.map((e) => e.waist)).toEqual([80, 79]);
  });
});

describe('objectif de poids peu plausible (garde-fou)', () => {
  const GOAL = STORAGE_KEYS.BODYWEIGHT_GOAL;
  const ISSUE_15 = 'Objectif peu plausible : 15 kg. Vérifie la valeur.';

  it('un objectif hors bornes déjà enregistré est signalé sans bloquer la pesée ni être réécrit', async () => {
    stored.set(GOAL, 15);
    const s = bodyweight();
    await s.init();
    expect(s.goalWeight).toBe(15);
    expect(s.goalIssue).toBe(ISSUE_15);
    expect(s.hasGoal).toBe(false);
    s.newWeight = 72.4;
    expect(s.canSave).toBe(true);
    await s.addEntry();
    expect(stored.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toHaveLength(1);
    expect(storage.set).not.toHaveBeenCalledWith(GOAL, expect.anything());
    // Toujours signalé à la visite suivante : l'utilisateur sait quoi corriger.
    expect(s.goalIssue).toBe(ISSUE_15);
  });

  it('corriger l’objectif enregistré (15 → 70) le remplace', async () => {
    stored.set(GOAL, 15);
    const s = bodyweight();
    await s.init();
    s.goalWeight = 70;
    s.onGoalInput();
    expect(s.goalIssue).toBe('');
    s.newWeight = 72.4;
    await s.addEntry();
    expect(stored.get(GOAL)).toBe(70);
  });

  it('pendant la frappe, aucune erreur ni blocage avant la fin de la saisie', () => {
    const s = bodyweight();
    s.newWeight = 72.4;
    for (const v of [7, 72, 72.5]) {
      s.goalWeight = v;
      s.onGoalInput();
      expect(s.goalIssue).toBe('');
      expect(s.canSave).toBe(true);
    }
    s.goalWeight = 1;
    s.onGoalInput();
    expect(s.goalIssue).toBe('');
    s.goalWeight = 15;
    s.onGoalInput();
    s.onGoalChange();
    expect(s.goalIssue).toBe(ISSUE_15);
    expect(s.canSave).toBe(false);
    s.goalWeight = 70;
    s.onGoalInput();
    expect(s.goalIssue).toBe('');
    expect(s.canSave).toBe(true);
  });

  it('un objectif modifié et peu plausible n’est jamais enregistré, même validé au clavier', async () => {
    const s = bodyweight();
    s.newWeight = 72.4;
    s.goalWeight = 15;
    s.onGoalInput(); // Entrée sans « change » : la pesée est refusée et l'erreur affichée
    await s.addEntry();
    expect(s.goalIssue).toBe(ISSUE_15);
    expect(stored.has(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toBe(false);
    expect(stored.has(GOAL)).toBe(false);
  });

  it('un objectif négatif est refusé et jamais enregistré', async () => {
    const s = bodyweight();
    s.newWeight = 72.4;
    s.goalWeight = -5;
    s.onGoalInput();
    s.onGoalChange();
    expect(s.goalIssue).toBe('Objectif peu plausible : -5 kg. Vérifie la valeur.');
    expect(s.canSave).toBe(false);
    await s.addEntry();
    expect(stored.has(GOAL)).toBe(false);
  });

  it('un objectif valide saisi est enregistré avec la pesée', async () => {
    const s = bodyweight();
    s.newWeight = 72.4;
    s.goalWeight = 70;
    s.onGoalInput();
    s.onGoalChange();
    await s.addEntry();
    expect(stored.get(GOAL)).toBe(70);
  });
});

describe('objectif de poids retiré', () => {
  const GOAL = STORAGE_KEYS.BODYWEIGHT_GOAL;

  it('champ « Objectif » vidé : retiré, il ne revient pas à la visite suivante', async () => {
    stored.set(GOAL, 70);
    const s = bodyweight();
    await s.init();
    expect(s.hasGoal).toBe(true);
    s.goalWeight = null; // champ vidé (x-model.number)
    s.onGoalInput();
    await s.onGoalChange();
    expect(stored.has(GOAL)).toBe(false);
    const next = bodyweight();
    await next.init();
    expect(next.goalWeight).toBeNull();
    // Rien n'était enregistré : rien à retirer.
    storage.remove.mockClear();
    await next.onGoalChange();
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('frappe illisible (« - » : rien n’arrive au champ) : l’objectif enregistré reste', async () => {
    stored.set(GOAL, 70);
    const s = bodyweight();
    await s.init();
    await s.onGoalChange(); // sortie du champ, voir lib/number-typing.ts
    expect(stored.get(GOAL)).toBe(70);
  });
});

describe('objectif de poids qui change de sens (sèche puis prise de masse)', () => {
  const GOAL = STORAGE_KEYS.BODYWEIGHT_GOAL;
  const change = async (s: ReturnType<typeof bodyweight>, goal: number) => {
    s.goalWeight = goal;
    s.onGoalInput();
    await s.onGoalChange();
  };

  it('80 → 75 kg puis objectif 78 kg : « Encore 3,0 kg », pas « dépassé »', async () => {
    stored.set(GOAL, 75);
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [bw(daysAgo(60), 80), bw(daysAgo(1), 75)]);
    const s = bodyweight();
    await s.init();
    expect(s.goalText).toBe('Objectif atteint');
    await change(s, 78);
    expect(s.goalText).toBe('Encore 3,0 kg');
    expect(s.goalProgress).toBe(0);
    expect(s.toneClass(0.5)).toBe('text-kinetic-teal'); // une prise est favorable
    // Retrouvé à la visite suivante, et l'avancée se compte depuis ce départ.
    s.newWeight = 76.5;
    await s.addEntry();
    const next = bodyweight();
    await next.init();
    expect(next.goalProgress).toBeCloseTo(50, 6);
    // De nouveau une sèche : nouveau départ.
    await change(next, 72);
    expect(next.goalText).toBe('Encore 4,5 kg');
    expect(next.goalProgress).toBe(0);
  });

  it('même sens, objectif précisé en route : le départ ne change pas', async () => {
    stored.set(GOAL, 80);
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [bw(daysAgo(60), 90), bw(daysAgo(1), 85)]);
    const s = bodyweight();
    await s.init();
    await change(s, 78);
    expect(s.goalProgress).toBeCloseTo((5 / 12) * 100, 6);
    // Dépassé à une visite suivante, sans changer l'objectif : toujours « dépassé ».
    const next = bodyweight();
    await next.init();
    next.newWeight = 77;
    await next.addEntry();
    expect(next.goalText).toBe('Objectif dépassé de 1,0 kg');
    expect(stored.has(STORAGE_KEYS.BODYWEIGHT_GOAL_SINCE)).toBe(false);
  });

  it('objectif saisi avec une pesée après des mois sans pesée : il part de cette pesée', async () => {
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [bw(daysAgo(200), 80)]);
    const s = bodyweight();
    await s.init();
    s.newWeight = 75;
    await change(s, 78);
    await s.addEntry();
    expect(s.goalText).toBe('Encore 3,0 kg');
  });
});

describe('pesées et Apple Santé (raccourci iPhone)', () => {
  it('supprimer une pesée écarte ce jour des prochains imports Santé', async () => {
    const s = bodyweight();
    s.entriesRead = true;
    s.entries = [bw(daysAgo(3), 81), bw(daysAgo(1), 80)];
    stored.set(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS, [daysAgo(20)]);
    await s.removeEntry(daysAgo(1));
    expect(stored.get(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS)).toEqual(
      [daysAgo(20), daysAgo(1)].sort(),
    );
    await s.removeEntry(daysAgo(3));
    await s.removeEntry(daysAgo(3)); // jour déjà écarté : pas de doublon
    expect(stored.get(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS)).toEqual(
      [daysAgo(20), daysAgo(3), daysAgo(1)].sort(),
    );
  });

  it('jours écartés : seuls les 35 derniers sont gardés (Santé ne renvoie rien d’avant)', async () => {
    const s = bodyweight();
    s.entriesRead = true;
    s.entries = [bw(daysAgo(1), 80)];
    stored.set(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS, ['2020-01-01', daysAgo(36), daysAgo(35)]);
    await s.removeEntry(daysAgo(1));
    expect(stored.get(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS)).toEqual([daysAgo(35), daysAgo(1)]);
  });

  it('déplacer une pesée à une autre date écarte l’ancien jour (pas de doublon recréé par Santé)', async () => {
    const s = bodyweight();
    const sante = { ...bw(daysAgo(3), 79.4), source: 'sante', healthAt: `${daysAgo(3)}T07:30` };
    s.entriesRead = true;
    s.entries = [sante];
    s.startEdit(sante);
    s.newDate = daysAgo(2);
    await s.addEntry();
    expect(
      (stored.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES) as Array<{ date: string }>).map((e) => e.date),
    ).toEqual([daysAgo(2)]);
    expect(stored.get(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS)).toEqual([daysAgo(3)]);
    // Même date gardée : rien d'écarté.
    stored.delete(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS);
    s.startEdit(s.entries[0]!);
    s.newWeight = 79;
    await s.addEntry();
    expect(stored.has(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS)).toBe(false);
  });

  it('import Santé pendant que la page est ouverte : pesées relues, jamais effacées par la saisie suivante', async () => {
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [bw(daysAgo(5), 81)]);
    const s = bodyweight();
    await s.init();
    expect(s.entries).toHaveLength(1);
    // L'import écrit une pesée Santé, puis prévient la page.
    const imported = { ...bw(daysAgo(1), 80.2), source: 'sante', healthAt: `${daysAgo(1)}T07:30` };
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [bw(daysAgo(5), 81), imported]);
    window.dispatchEvent(new Event(STORAGE_KEYS.EVENT_HEALTH_IMPORTED));
    await vi.waitFor(() => expect(s.entries).toHaveLength(2));
    s.newWeight = 79.8;
    await s.addEntry();
    expect(
      (stored.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES) as Array<{ date: string }>).map((e) => e.date),
    ).toEqual([daysAgo(5), daysAgo(1), daysAgo(0)]);
    // Page quittée : plus d'écoute ; init() rappelé : une seule écoute.
    await s.init();
    expect(listeners.get(STORAGE_KEYS.EVENT_HEALTH_IMPORTED)?.size).toBe(1);
    s.destroy();
    expect(listeners.get(STORAGE_KEYS.EVENT_HEALTH_IMPORTED)?.size).toBe(0);
  });

  it('masse grasse : « saisie » ou « (Santé) » selon l’origine de la pesée', () => {
    const s = bodyweight();
    s.entriesRead = true;
    s.entries = [{ ...bw(daysAgo(1), 80), bodyFatPct: 18 }];
    expect(s.bodyFatLabel).toBe('18,0 % de masse grasse saisie');
    s.entries = [{ ...bw(daysAgo(1), 80), bodyFatPct: 15.2, source: 'sante' }];
    expect(s.bodyFatLabel).toBe('15,2 % de masse grasse (Santé)');
    s.entries = [{ ...bw(daysAgo(1), 80), bodyFatPct: 15.2, source: 'garmin' }];
    expect(s.bodyFatLabel).toBe('15,2 % de masse grasse (Garmin)');
    s.entries = [{ ...bw(daysAgo(1), 80), bodyFatPct: 15.2, source: 'hc' }];
    expect(s.bodyFatLabel).toBe('15,2 % de masse grasse (Health Connect)');
    // Source inconnue (donnée synchronisée altérée) : comme une saisie, jamais de texte libre.
    s.entriesRead = true;
    s.entries = [{ ...bw(daysAgo(1), 80), bodyFatPct: 15.2, source: '<b>x</b>' }];
    expect(s.bodyFatLabel).toBe('15,2 % de masse grasse saisie');
    expect(s.sourceBadge({ ...bw(daysAgo(1), 80), source: 'toString' })).toBe('');
  });

  it('modifier une pesée venue de Santé en fait une saisie à soi (updatedAt, sans source)', async () => {
    const s = bodyweight();
    const sante = {
      ...bw(daysAgo(2), 79.4),
      source: 'sante',
      healthAt: `${daysAgo(2)}T07:30`,
    };
    s.entriesRead = true;
    s.entries = [sante];
    s.startEdit(sante);
    s.newWeight = 79.6;
    await s.addEntry();
    const saved = (
      stored.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES) as Array<Record<string, unknown>>
    )[0]!;
    expect(saved).toMatchObject({ date: daysAgo(2), weight: 79.6 });
    expect(saved.updatedAt).toEqual(expect.any(String));
    expect(saved).not.toHaveProperty('source');
    expect(saved).not.toHaveProperty('healthAt');
  });
});

describe('page laissée ouverte jusqu’au lendemain', () => {
  const EVENING = new Date(2026, 10, 21, 22, 0);
  const MORNING = new Date(2026, 10, 22, 7, 30);
  const nextDay = () => {
    vi.setSystemTime(MORNING);
    window.dispatchEvent(new Event(STORAGE_KEYS.EVENT_NEW_DAY));
  };
  beforeEach(() => void vi.useFakeTimers({ now: EVENING, toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  it('la pesée du matin part à la bonne date, sans proposer d’écraser celle de la veille', async () => {
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [bw('2026-11-21', 72.5)]);
    const s = bodyweight();
    await s.init();
    nextDay();
    expect(s.newDate).toBe('2026-11-22');
    s.newWeight = 72.1;
    await s.addEntry();
    expect(s.askReplace).toBe(false);
    expect(s.entries.map((e) => [e.date, e.weight])).toEqual([
      ['2026-11-21', 72.5],
      ['2026-11-22', 72.1],
    ]);
  });

  it('date choisie ou pesée en cours de modification : on n’y touche pas ; page fermée : rien', async () => {
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, [bw('2026-11-21', 72.5)]);
    const s = bodyweight();
    await s.init();
    s.newDate = '2026-11-15';
    nextDay();
    expect(s.newDate).toBe('2026-11-15');

    vi.setSystemTime(EVENING);
    const edit = bodyweight();
    await edit.init();
    edit.startEdit(edit.entries[0]!);
    nextDay();
    expect(edit.newDate).toBe('2026-11-21');

    edit.destroy();
    s.destroy();
    expect(listeners.get(STORAGE_KEYS.EVENT_NEW_DAY)?.size ?? 0).toBe(0);
  });

  it('mensurations : même chose', async () => {
    const s = mensurations();
    await s.init();
    await s.init(); // « Tirer pour rafraîchir »
    nextDay();
    expect(s.fDate).toBe('2026-11-22');
    s.destroy();
    expect(listeners.get(STORAGE_KEYS.EVENT_NEW_DAY)?.size ?? 0).toBe(0);
  });
});
