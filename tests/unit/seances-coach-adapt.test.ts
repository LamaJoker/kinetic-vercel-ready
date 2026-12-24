/**
 * Coach transversal, lot 2 : carte « Adapter la séance ? » de la page Séances (remplace
 * « Forme basse »). Choix mémorisé (et migration de l'ancien format), plan adapté
 * PAR-DESSUS planNextLoad (cibles, pré-remplissage, « Même chose », séries prévues),
 * champ `adapted` de la séance enregistrée, feuille « Pourquoi ? » sans terme interdit,
 * carte absente hors du niveau `adaptation`, visible sans niveau de récompense.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));
const store = new Map<string, unknown>();
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({
    storage: {
      set: vi.fn(async (k: string, v: unknown) => void store.set(k, v)),
      get: vi.fn(async (k: string) => store.get(k) ?? null),
      remove: vi.fn(async (k: string) => void store.delete(k)),
      keys: vi.fn(async () => [...store.keys()]),
    },
  })),
}));

import {
  STORAGE_KEYS,
  buildCoach,
  forbiddenIn,
  localDay,
  type AdaptationChoix,
  type Synthese,
} from '../../packages/core/src/index.js';
import { lea, marc, nora, sam, tom } from '../fixtures/coach/personas';
import * as coachLib from '../../apps/web/src/lib/coach.js';
import {
  parseAdaptChoice,
  readAdaptChoice,
  seances,
} from '../../apps/web/src/pages/seances.page.js';
import type { Exercise, WorkoutSession } from '../../apps/web/src/lib/training/types.js';
import { pageHtml } from '../helpers/page-html';

// « Aujourd'hui » figé peu après l'historique de test : sinon la règle de reprise
// après une pause (planNextLoad, 10 jours et plus) allégerait toutes les charges.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-14T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

const BENCH: Exercise = {
  id: 'bench',
  name: 'Développé couché',
  muscles: ['chest'],
  equipment: 'barbell',
  incrementKg: 2.5,
};

const set = (weightKg: number, reps: number, rpe = 8) => ({
  setIndex: 0,
  weightKg,
  reps,
  rpe,
  performedAt: '2026-11-10T10:00:00Z',
});

/** Dernière séance : 3 × 60 kg × 12 à RPE 6 (trop facile : le plan propose plus lourd). */
function pageWith(sets = [set(60, 12, 6), set(60, 12, 6), set(60, 12, 6)]) {
  const page = seances();
  page.exercises = [BENCH];
  page.coachGoal = 'hypertrophie';
  page.sessions = [
    {
      id: 'old',
      name: 'Haut',
      startedAt: '2026-11-10T10:00:00Z',
      endedAt: '2026-11-10T11:00:00Z',
      entries: [{ exerciseId: 'bench', sets }],
    } as WorkoutSession,
  ];
  page.currentSession = {
    id: 'now',
    name: 'Haut',
    startedAt: new Date().toISOString(),
    entries: [{ exerciseId: 'bench', sets: [] }],
  };
  page._coachLib = coachLib;
  return page;
}

const ADAPTATION: Synthese = buildCoach(lea());
const local = new Map<string, string>();

beforeEach(() => {
  store.clear();
  local.clear();
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, v),
    removeItem: (k: string) => void local.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('choix mémorisé (STORAGE_KEYS.FORM_LIGHTEN)', () => {
  it('nouveau format relu tel quel', () => {
    expect(
      parseAdaptChoice({ sessionId: 's1', choice: 'rpe_moins_1', from: 'convergence' }),
    ).toEqual({ sessionId: 's1', choice: 'rpe_moins_1', from: 'convergence' });
  });

  it('migration : « apply » → alleger_10, « keep » → normal (forme basse déclarée)', () => {
    expect(parseAdaptChoice({ sessionId: 's1', choice: 'apply' })).toEqual({
      sessionId: 's1',
      choice: 'alleger_10',
      from: 'declaration',
    });
    expect(parseAdaptChoice({ sessionId: 's1', choice: 'keep' })).toEqual({
      sessionId: 's1',
      choice: 'normal',
      from: 'declaration',
    });
  });

  it('valeurs illisibles : null, sans planter', () => {
    for (const v of [
      null,
      'apply',
      42,
      [],
      {},
      { sessionId: 1, choice: 'apply' },
      { sessionId: 's', choice: 'x' },
    ])
      expect(parseAdaptChoice(v)).toBeNull();
    expect(parseAdaptChoice({ sessionId: 's', choice: 'normal', from: 'autre' })?.from).toBe(
      'declaration',
    );
  });

  it('ancien choix relu sur l’appareil : la séance reste allégée', () => {
    local.set(STORAGE_KEYS.FORM_LIGHTEN, JSON.stringify({ sessionId: 'now', choice: 'apply' }));
    const page = pageWith([set(100, 8), set(100, 8)]);
    page._adapt = readAdaptChoice();
    expect(page.adaptChoice()).toBe('alleger_10');
    expect(page.isLightened()).toBe(true);
    expect(page._planNow('bench')?.weightKg).toBe(90);
  });

  it('JSON corrompu ou localStorage indisponible : aucun choix', () => {
    local.set(STORAGE_KEYS.FORM_LIGHTEN, '{pas du json');
    expect(readAdaptChoice()).toBeNull();
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('mode privé');
      },
    });
    expect(readAdaptChoice()).toBeNull();
  });

  it('chooseAdapt : { sessionId, choice, from } enregistré, la carte se ferme', () => {
    const page = pageWith();
    page.coach = ADAPTATION;
    expect(page.showAdaptOffer()).toBe(true);
    page.chooseAdapt('garder');
    expect(JSON.parse(local.get(STORAGE_KEYS.FORM_LIGHTEN)!)).toEqual({
      sessionId: 'now',
      choice: 'garder',
      from: 'convergence',
    });
    expect(page.showAdaptOffer()).toBe(false);
    page.coach = buildCoach(nora());
    page.currentSession = { ...page.currentSession!, id: 'next' };
    page.chooseAdapt('normal');
    expect(JSON.parse(local.get(STORAGE_KEYS.FORM_LIGHTEN)!).from).toBe('declaration');
  });

  it('un choix d’une autre séance ne s’applique pas à la séance en cours', () => {
    const page = pageWith();
    page._adapt = { sessionId: 'hier', choice: 'alleger_10', from: 'declaration' };
    expect(page.adaptChoice()).toBe('normal');
    expect(page.isLightened()).toBe(false);
  });
});

describe('carte « Adapter la séance ? »', () => {
  it('affichée seulement au niveau adaptation (convergence ou déclaration)', () => {
    const page = pageWith();
    const cases: Array<[Synthese, boolean]> = [
      [ADAPTATION, true],
      [buildCoach(nora()), true],
      [buildCoach(marc()), false],
      [buildCoach(sam()), false],
      [buildCoach(tom()), false],
    ];
    expect(cases.map(([s]) => s.niveau)).toEqual([
      'adaptation',
      'adaptation',
      'observation',
      'contradiction',
      'insuffisant',
    ]);
    for (const [s, shown] of cases) {
      page.coach = s;
      expect(page.showAdaptOffer(), s.niveau).toBe(shown);
    }
    for (const niveau of ['stable', 'piste'] as const) {
      page.coach = { ...ADAPTATION, niveau, options: [] };
      expect(page.showAdaptOffer(), niveau).toBe(false);
    }
  });

  it('sans séance en cours ni lecture du coach : rien', () => {
    const page = pageWith();
    expect(page.showAdaptOffer()).toBe(false);
    page.coach = ADAPTATION;
    page.currentSession = null;
    expect(page.showAdaptOffer()).toBe(false);
  });

  it('options de la synthèse, « Séance normale » toujours présente', () => {
    expect(ADAPTATION.options.map((o) => o.choix)).toContain('normal');
    expect(buildCoach(nora()).options.map((o) => o.choix)).toContain('normal');
  });

  it('visible sans niveau de récompense : ni $store.rewards ni Coach Avancé dans le gabarit', () => {
    const html = pageHtml('seances.html');
    const start = html.indexOf('x-if="showAdaptOffer()"');
    const card = html.slice(start, html.indexOf('</section>', start));
    expect(start).toBeGreaterThan(0);
    expect(card).toContain('chooseAdapt(o.choix)');
    expect(card).toContain('openWhy()');
    expect(card).not.toMatch(/\$store\.rewards|hasAdvancedCoach/);
    expect(html).not.toMatch(/hasAdvancedCoach|periodizationNote|exerciseNeedsDeload/);
    const page = pageWith();
    page.coach = ADAPTATION;
    // Aucun store Alpine dans ce test : la carte ne dépend que de la séance et du coach.
    expect(page.showAdaptOffer()).toBe(true);
  });
});

describe('plan adapté par-dessus planNextLoad', () => {
  it('normal : plan inchangé (cible, pré-remplissage, « Même chose »)', () => {
    const page = pageWith();
    const plan = page._planFor('bench')!;
    expect(plan.weightKg).toBeGreaterThan(60);
    page._adapt = { sessionId: 'now', choice: 'normal', from: 'convergence' };
    expect(page._planNow('bench')?.weightKg).toBe(plan.weightKg);
    expect(page.sameAsLastLabel(page.currentEntries[0]!)).toBe('60×12');
    expect(page.adaptedSetsLabel(page.currentEntries[0]!)).toBe('');
  });

  it('garder : pas de charge ajoutée (charge et reps de la dernière fois)', () => {
    const page = pageWith();
    page._adapt = { sessionId: 'now', choice: 'garder', from: 'convergence' };
    expect(page.planLabel('bench')).toBe('60 kg × 12');
    page._syncDraft();
    expect([page.draft.weightKg, page.draft.reps]).toEqual([60, 12]);
    expect(page.coachAdvice('bench')?.weightKg).toBe(60);
    expect(page.planDetails('bench').at(-1)).toBe(
      'Séance adaptée à ta demande : même charge que la dernière fois.',
    );
    expect(page.sameAsLastLabel(page.currentEntries[0]!)).toBe('60×12');
  });

  it('rpe_moins_1 : RPE visée −1 et une rep de moins, « Même chose » aussi', () => {
    const page = pageWith([set(60, 10), set(60, 10)]);
    const base = page._planFor('bench')!;
    page._adapt = { sessionId: 'now', choice: 'rpe_moins_1', from: 'declaration' };
    const now = page._planNow('bench')!;
    expect(now.rpe).toBe(base.rpe - 1);
    expect(now.reps).toBe(base.reps - 1);
    expect(now.weightKg).toBe(base.weightKg);
    expect(page.planTarget('bench')).toBe(
      `Cible : ${now.weightKg} kg × ${now.reps} @ RPE ${base.rpe - 1}`,
    );
    expect(page.sameAsLastLabel(page.currentEntries[0]!)).toBe('60×9');
  });

  it('alleger_10 : −10 % sur la cible, la saisie et « Même chose »', () => {
    const page = pageWith([set(100, 8), set(100, 8)]);
    page._adapt = { sessionId: 'now', choice: 'alleger_10', from: 'declaration' };
    expect(page._planNow('bench')?.weightKg).toBe(90);
    page._syncDraft();
    expect(page.draft.weightKg).toBe(90);
    expect(page.sameAsLastLabel(page.currentEntries[0]!)).toBe('90×8');
  });

  it('raison affichée : celle de la charge adaptée, pas « on ajoute du poids »', () => {
    const page = pageWith();
    expect(page.planReason('bench')).toMatch(/on ajoute/);
    page._adapt = { sessionId: 'now', choice: 'garder', from: 'convergence' };
    expect(page.planReason('bench')).toMatch(/^Séance adaptée : 60 kg × 12 au lieu de /);
    const message = page.coachAdvice('bench')!.message;
    expect(message).not.toMatch(/on ajoute/);
    expect(message).toMatch(/^Séance adaptée : .* Vise 60 kg × 12 @ RPE /);
  });

  it('alleger_10 sur une petite charge : même charge, une série de moins, étiquette juste', () => {
    const page = pageWith([set(5, 8), set(5, 8)]);
    page.currentSession!.entries[0]!.target = { sets: 3, reps: 10, rpe: 8 };
    page._adapt = { sessionId: 'now', choice: 'alleger_10', from: 'declaration' };
    expect(page._planNow('bench')?.weightKg).toBe(5);
    expect(page.sameAsLastLabel(page.currentEntries[0]!)).toBe('5×8');
    expect(page.adaptedSetsLabel(page.currentEntries[0]!)).toBe('0/2 séries · une série de moins');
  });

  it('nombre de séries prévues : une de moins pour moins_une_serie et alleger_10', () => {
    const page = pageWith();
    page.currentSession!.entries[0]!.target = { sets: 3, reps: 10, rpe: 8 };
    const entry = page.currentEntries[0]!;
    page._adapt = { sessionId: 'now', choice: 'moins_une_serie', from: 'convergence' };
    expect(page.adaptedSetsLabel(entry)).toBe('0/2 séries · une série de moins');
    // Même plan de charge : seule la série en moins change.
    expect(page._planNow('bench')?.weightKg).toBe(page._planFor('bench')!.weightKg);
    page._adapt = { sessionId: 'now', choice: 'alleger_10', from: 'convergence' };
    expect(page.adaptedSetsLabel(entry)).toBe('0/2 séries · −10 %');
    page._adapt = { sessionId: 'now', choice: 'rpe_moins_1', from: 'convergence' };
    expect(page.adaptedSetsLabel(entry)).toBe('0/3 séries · RPE −1');
  });

  it('exercice jamais fait : « commence léger », pas « même charge » ni « −10 % »', () => {
    const page = pageWith([]);
    page.sessions = [];
    page.currentSession!.entries[0]!.target = { sets: 4, reps: 8, rpe: 8 };
    const label = (choice: AdaptationChoix) => {
      page._adapt = { sessionId: 'now', choice, from: 'declaration' };
      return page.adaptedSetsLabel(page.currentEntries[0]!);
    };
    expect(label('garder')).toBe('0/4 séries · commence léger');
    expect(label('alleger_10')).toBe('0/3 séries · commence léger');
    expect(label('moins_une_serie')).toBe('0/3 séries · une série de moins');
    expect(label('rpe_moins_1')).toBe('0/4 séries · RPE −1');
  });

  it('lot du coach pas encore chargé : plan d’origine, puis plan adapté au chargement', async () => {
    const page = pageWith([set(100, 8), set(100, 8)]);
    page._coachLib = null;
    page._adapt = { sessionId: 'now', choice: 'alleger_10', from: 'declaration' };
    page._syncDraft();
    await page._loadCoach();
    expect(page._coachLib).not.toBeNull();
    expect(page.draft.weightKg).toBe(90);
  });
});

describe('séance enregistrée : champ `adapted`', () => {
  const saved = () => store.get(STORAGE_KEYS.TRAINING_SESSION('now')) as WorkoutSession | undefined;

  it('choix enregistré avec la séance ; alleger_10 garde `lightened`', async () => {
    const page = pageWith();
    page._adapt = { sessionId: 'now', choice: 'alleger_10', from: 'declaration' };
    await page.saveCurrentSession();
    expect(saved()).toMatchObject({ adapted: 'alleger_10', lightened: true });
  });

  it('autre choix : `adapted` sans `lightened` (la séance reste une référence)', async () => {
    const page = pageWith();
    page._adapt = { sessionId: 'now', choice: 'rpe_moins_1', from: 'convergence' };
    await page.saveCurrentSession();
    expect(saved()!.adapted).toBe('rpe_moins_1');
    expect(saved()!.lightened).toBeUndefined();
  });

  it('« Séance normale » choisie : adapted normal ; sans proposition : aucun champ', async () => {
    const page = pageWith();
    page._adapt = { sessionId: 'now', choice: 'normal', from: 'convergence' };
    await page.saveCurrentSession();
    expect(saved()!.adapted).toBe('normal');
    store.clear();
    const other = pageWith();
    await other.saveCurrentSession();
    expect(saved()).not.toHaveProperty('adapted');
    expect(saved()).not.toHaveProperty('lightened');
  });

  it('séances d’avant sans le champ : lues et comptées comme avant', () => {
    const page = pageWith();
    expect(page.sessions[0]).not.toHaveProperty('adapted');
    expect(page._coachSessions()).toEqual([
      expect.objectContaining({ sessionId: 'old', typeKey: expect.any(String) }),
    ]);
    expect(page._planFor('bench')?.referenceWeightKg).toBe(60);
  });
});

describe('lecture du coach (lib/coach.ts)', () => {
  // v9.36.0 (lot 3) : le niveau du jour est gardé dans le StoragePort (COACH_HISTORY
  // synchronisé, daté `at`) et non plus dans le localStorage de l'appareil.
  it('forme basse déclarée seule : adaptation « Tu as indiqué… », niveau gardé (synchronisé)', async () => {
    const now = new Date();
    const today = localDay(now);
    store.set(STORAGE_KEYS.WELLNESS_CHECKINS, {
      [today]: { date: today, sleep: 'bad', energy: 1, soreness: 'heavy' },
    });
    const page = pageWith();
    page._coachLib = null;
    await page._loadCoach();
    expect(page.coach?.niveau).toBe('adaptation');
    expect(page.coach?.motif).toBe('declaration');
    expect(page.coach?.texte).toContain('Tu as indiqué');
    expect(page.showAdaptOffer()).toBe(true);
    expect(store.get(STORAGE_KEYS.COACH_HISTORY)).toEqual([
      { day: today, niveau: 'adaptation', at: expect.any(String) },
    ]);
    expect(local.has(STORAGE_KEYS.COACH_HISTORY)).toBe(false);
    // Une seule lecture par jour et par historique.
    page.coach = null;
    await page._loadCoach();
    expect(page.coach).toBeNull();
  });

  it('données corrompues : lecture sans planter (pas assez de données)', async () => {
    store.set(STORAGE_KEYS.WELLNESS_CHECKINS, 'corrompu');
    store.set(STORAGE_KEYS.HEALTH_DAYS, [1, 2]);
    store.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, { x: 1 });
    local.set(STORAGE_KEYS.COACH_HISTORY, '{pas du json');
    const page = pageWith();
    await page._loadCoach();
    expect(page.coach?.niveau).toBe('insuffisant');
    expect(page.showAdaptOffer()).toBe(false);
  });
});

describe('feuille « Pourquoi ? »', () => {
  it('constats avec nature, source, fiabilité, période, référence, écart et confiance', () => {
    const page = pageWith();
    page.coach = ADAPTATION;
    expect(page.why).toBeNull();
    page.openWhy();
    const why = page.why!;
    expect(why.titre).toBe(ADAPTATION.titre);
    const vfc = why.items.find((i) => i.titre === 'Mesures de la montre')!;
    expect(vfc.tags).toMatch(/^Mesure · montre \(Garmin\) · fiabilité moyenne · /);
    expect(vfc.lignes[0]).toMatch(/^Période : du .+ au .+ \(\d+ relevés\)$/);
    expect(vfc.lignes[1]).toMatch(/^Comparé à : du .+ au .+ \(\d+ relevés\)$/);
    expect(vfc.lignes[2]).toMatch(/^Écart : −[\d,]+ % \(variation habituelle : [\d,]+ %\)$/);
    expect(why.items.find((i) => i.titre === 'Charges')!.tags).toMatch(/^Déclaré · tes séances/);
    expect(why.sections.map((s) => s.titre)).toContain('Limites');
    expect(why.footer).toBe('Ce sont des repères, pas un avis médical.');
    page.closeWhy();
    expect(page.why).toBeNull();
  });

  it('aucun texte affiché (carte et feuille) ne contient un terme interdit', () => {
    for (const s of [ADAPTATION, buildCoach(nora()), buildCoach(marc()), buildCoach(sam())]) {
      const why = coachLib.coachWhy(s);
      const texts = [
        why.titre,
        why.texte,
        why.footer,
        ...why.items.flatMap((i) => [i.titre, i.texte, i.tags, ...i.lignes]),
        ...why.sections.flatMap((x) => [x.titre, ...x.lignes]),
        ...s.options.flatMap((o) => [o.libelle, o.detail]),
      ];
      for (const t of texts) expect(forbiddenIn(t), t).toEqual([]);
    }
  });
});

describe('Semaine allégée (v9.61.0)', () => {
  it('active : chaque séance a moins de séries par défaut, marquée allégée ; autre choix respecté', () => {
    const page = pageWith();
    expect(page.adaptChoice()).toBe('normal');
    page.startDeload();
    expect(JSON.parse(local.get(STORAGE_KEYS.DELOAD_WEEK)!).startedAt).toBeTruthy();
    expect(page.deload().active).toBe(true);
    expect(page.adaptChoice()).toBe('moins_de_series');
    expect(page.isLightened()).toBe(true);
    page.chooseAdapt('normal');
    expect(page.adaptChoice()).toBe('normal');
  });

  it('« Arrêter » : séances normales, pas de nouvelle proposition tout de suite', () => {
    const page = pageWith();
    page.startDeload();
    page.stopDeload();
    expect(page.deload()).toMatchObject({ active: false, offer: false });
    expect(page.adaptChoice()).toBe('normal');
  });

  it('gabarit : proposition hors séance, bandeau « encore N jours » avec « Arrêter »', () => {
    const html = pageHtml('seances.html');
    expect(html).toContain('x-if="deload().offer && !currentSession"');
    expect(html).toContain('@click="startDeload()"');
    expect(html).toContain('@click="stopDeload()"');
  });
});
