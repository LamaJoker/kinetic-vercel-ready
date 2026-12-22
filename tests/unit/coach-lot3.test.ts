/**
 * Coach transversal, lot 3 (v9.36.0) : accueil et Récupération.
 *  - accueil : coach du jour dans la carte de la séance (v9.99.6), jamais alarmiste ;
 *  - carte « Lecture croisée » de Récupération (familles : état, nature, source, fiabilité ;
 *    synthèse étiquetée « Interprétation de Kinetic ») ;
 *  - références sur 4 semaines des cartes santé (même source pour la VFC) ;
 *  - libellé « Estimation Kinetic » du score de forme ;
 *  - aucun terme interdit dans ce qui est affiché ;
 *  - démo : cas « piste » (charge estimée en baisse une fois + énergie basse déclarée) ;
 *  - historique des niveaux (COACH_HISTORY) gardé dans le StoragePort synchronisé.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { InMemoryStorage } from '../helpers/stubs';

const h = vi.hoisted(() => ({ storage: null as unknown as InMemoryStorage }));
vi.mock('alpinejs', () => ({ default: { store: () => undefined, data: () => undefined } }));
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({ storage: h.storage })),
}));

import { DL } from '../../packages/core/src/domain/coach-text.domain.js';
import {
  STORAGE_KEYS,
  buildCoach,
  coachCourt,
  coachFamilles,
  coachWhy,
  forbiddenIn,
  healthReference,
  localDay,
  shiftLocalDay,
  type CoachNiveau,
  type Synthese,
} from '../../packages/core/src/index.js';
import {
  checkIn,
  healthDays,
  input,
  lea,
  marc,
  nora,
  NOW,
  refHrv,
  sam,
  squatHistory,
  tom,
} from '../fixtures/coach/personas';
import { LEVEL_DOT, readCoach, readCoachToday, whyRows } from '../../apps/web/src/lib/coach.js';
import { coachCard } from '../../apps/web/src/components/coach-card.js';
import { healthVitals, refLabel } from '../../apps/web/src/components/health-vitals.js';
import { loadTemplates } from '../../apps/web/src/lib/training/storage.js';
import { buildDemoData, loadDemoData } from '../../apps/web/src/lib/demo.js';

const WEB = resolve(__dirname, '../../apps/web/src');
const page = (name: string) => readFileSync(resolve(WEB, 'pages', name), 'utf8');

const listeners = new Map<string, Set<() => void>>();
const local = new Map<string, string>();

beforeEach(() => {
  h.storage = new InMemoryStorage();
  listeners.clear();
  local.clear();
  vi.stubGlobal('window', {
    addEventListener: (t: string, f: () => void) => {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(f);
    },
    removeEventListener: (t: string, f: () => void) => void listeners.get(t)?.delete(f),
    dispatchEvent: vi.fn(),
  });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, v),
    removeItem: (k: string) => void local.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

/** Une synthèse par niveau (cas fictifs du lot 1). */
const CALM = input({
  healthDays: healthDays(34, (i) => ({ hrv: refHrv(i), rhr: 55, sleepMin: 450, by: 'garmin' })),
  checkIns: checkIn(0, { energy: 3, soreness: 'light', sleep: 'ok' }),
});
const PISTE = input({
  healthDays: healthDays(34, (i) => ({
    hrv: i < 7 ? 47 : refHrv(i),
    sleepMin: i < 3 ? 330 : 450,
    by: 'garmin',
  })),
  sessions: squatHistory([[100, 5, 8]], [[[100, 5, 8]], [[100, 5, 8]]]),
});
const BY_LEVEL: ReadonlyArray<[CoachNiveau, Synthese]> = [
  ['stable', buildCoach(CALM)],
  ['observation', buildCoach(marc())],
  ['piste', buildCoach(PISTE)],
  ['adaptation', buildCoach(lea())],
  ['contradiction', buildCoach(sam())],
  ['insuffisant', buildCoach(tom())],
];

/** Tout ce que l'accueil, la carte et la feuille affichent pour une synthèse. */
function shownTexts(s: Synthese): string[] {
  return [
    s.titre,
    coachCourt(s),
    ...coachFamilles(s).flatMap((f) => [f.titre, f.etat, f.tags]),
    ...whyRows(coachWhy(s)).map((r) => r.t),
  ];
}

describe('accueil : coach du jour', () => {
  it.each(BY_LEVEL)('%s : titre, phrase courte, pastille discrète', (niveau, s) => {
    expect(s.niveau).toBe(niveau);
    const c = coachCard();
    c.s = s;
    expect(c.titre).toBe(s.titre);
    expect(c.court).toBe(coachCourt(s));
    expect(c.court.length).toBeLessThan(200);
    // Jamais de rouge : rien d'alarmiste, quel que soit le niveau.
    expect(c.dot).toContain(LEVEL_DOT[niveau]);
    expect(c.dot).not.toMatch(/coral|red/);
    // Séance normale : des signaux contradictoires sont dits aussi, le reste non.
    expect(!!c.dayNote).toBe(niveau === 'adaptation' || niveau === 'contradiction');
  });

  it('stable : phrase courte rassurante ; insuffisant : ce qui manque', () => {
    const [, stable] = BY_LEVEL[0]!;
    expect(coachCourt(stable)).toBe('Tes données sont dans ta zone habituelle.');
    const [, low] = BY_LEVEL[5]!;
    expect(coachCourt(low)).toMatch(
      /^Il manque : .+, et 3 autres données \(voir « Pourquoi \? »\)\.$/,
    );
    // Un check-in seul suffit à évaluer le ressenti : rien d'insuffisant, phrase rassurante.
    expect(coachCourt(buildCoach(input({ checkIns: checkIn(0, { energy: 3 }) })))).toBe(
      'Tes données sont dans ta zone habituelle.',
    );
  });

  it('adaptation : renvoie vers la séance, sans recommandation directe', () => {
    expect(coachCourt(buildCoach(lea()))).toBe('Ta séance pourra te proposer de l’adapter.');
    expect(coachCourt(buildCoach(nora()))).toBe('Ta séance pourra te proposer de l’adapter.');
  });

  it('lecture réelle : check-in bas déclaré → adaptation, relue après un nouveau check-in', async () => {
    const today = localDay(new Date());
    await h.storage.set(STORAGE_KEYS.WELLNESS_CHECKINS, {
      [today]: { date: today, sleep: 'bad', energy: 1, soreness: 'heavy' },
    });
    const c = coachCard();
    await c.init();
    expect(c.s?.niveau).toBe('adaptation');
    expect(c.titre).toBe('Tu as indiqué une forme basse');
    expect(c.why).toBeNull();
    c.openWhy();
    expect(c.why!.map((r) => r.t)).toContain(
      'Déclaré · ton check-in · fiabilité moyenne · confiance modérée',
    );
    c.closeWhy();
    // Nouveau check-in (événement de l'accueil) : la ligne est relue.
    await h.storage.set(STORAGE_KEYS.WELLNESS_CHECKINS, {
      [today]: { date: today, sleep: 'good', energy: 5, soreness: 'none', at: 'x' },
    });
    listeners.get(STORAGE_KEYS.EVENT_CHECKIN_SAVED)!.forEach((f) => f());
    await vi.waitFor(() => expect(c.s?.niveau).not.toBe('adaptation'));
    c.destroy();
    expect(listeners.get(STORAGE_KEYS.EVENT_CHECKIN_SAVED)?.size ?? 0).toBe(0);
    expect(listeners.get(STORAGE_KEYS.EVENT_HEALTH_IMPORTED)?.size ?? 0).toBe(0);
  });

  it('gabarit : dans la carte de la séance, avant le bouton ; feuille hors de la carte', () => {
    const html = page('dashboard.html');
    const coach = html.indexOf('<template x-if="coachReady">');
    expect(coach).toBeGreaterThan(html.indexOf('aria-label="Séance du jour"'));
    expect(coach).toBeLessThan(html.indexOf('@click="startToday()"'));
    expect(coach).toBeLessThan(html.indexOf('x-data="formCheckin"'));
    expect(html.slice(coach, coach + 90)).toContain('x-data="coachCard"');
    expect(html).toMatch(/x-teleport="body"[\s\S]{0,900}aria-label="Pourquoi \?"/);
  });

  it('décision du jour : normale, puis allégée après une forme basse déclarée', async () => {
    await loadDemoData(h.storage);
    const today = localDay(new Date());
    await h.storage.set(STORAGE_KEYS.WELLNESS_CHECKINS, {});
    const c = coachCard();
    c.setTemplate('inconnu');
    await c.init();
    expect(c.day).toBeNull(); // séance inconnue : rien à conseiller
    const next = (await loadTemplates(h.storage))[0]!;
    c.setTemplate(next.id);
    await vi.waitFor(() => expect(c.day).not.toBeNull());
    expect(c.day!.choix).toBe('normal');
    await h.storage.set(STORAGE_KEYS.WELLNESS_CHECKINS, {
      [today]: { date: today, sleep: 'bad', energy: 1, soreness: 'heavy' },
    });
    await c.load();
    expect(['allegee', 'repos', 'faite']).toContain(c.day!.verdict);
    expect(forbiddenIn(`${c.dayTitle} ${c.dayText}`)).toEqual([]);
  });
});

describe('Récupération : carte « Lecture croisée »', () => {
  it('une ligne par famille (état, nature, source, fiabilité), repliées sous la synthèse', () => {
    const c = coachCard();
    c.s = buildCoach(lea());
    const rows = c.familles;
    expect(rows.map((r) => r.titre)).toEqual([
      'Charges',
      'Mesures de la montre',
      'Sommeil',
      'Ressenti',
      'Contexte',
    ]);
    const [perf, montre, sommeil, ressenti, contexte] = rows;
    expect(perf!.etat).toContain('Ta charge estimée sur Squat');
    expect(perf!.tags).toBe('Déclaré · tes séances · fiabilité moyenne');
    // Montre : mesure, mais estimation (VFC, sommeil).
    expect(montre!.tags).toBe('Mesure (estimation) · montre (Garmin) · fiabilité moyenne');
    expect(sommeil!.tags).toMatch(/^Mesure \(estimation\) · montre \(Garmin\)/);
    // Pas de check-in récent : on dit ce qui manque.
    expect(ressenti!.etat).toBe(
      'Pas assez de données : il manque un check-in « Forme du jour » récent.',
    );
    expect(ressenti!.tags).toBe('Déclaré · ton check-in');
    expect(contexte!.etat).toBe('Rien à noter.');
    expect(contexte!.tags).toContain('non compté');
    // La conclusion d'abord, toujours visible ; ce qui l'explique est replié dessous.
    expect(c.titre).toBe('Plusieurs signaux vont dans le même sens');
    expect(c.court).toBe('Ta séance pourra te proposer de l’adapter.');
    const card = page('vitalite.html').split('aria-label="Lecture croisée"')[1]!;
    const at = (t: string) => card.indexOf(t);
    expect(at('Interprétation de Kinetic')).toBeGreaterThan(-1);
    expect(at('x-text="titre"')).toBeLessThan(at('<details'));
    expect(at('<details')).toBeLessThan(at('f in familles'));
  });

  it('famille évaluée sans signal : « Dans ta zone habituelle »', () => {
    const rows = coachFamilles(buildCoach(CALM));
    expect(rows.find((r) => r.key === 'sommeil')!.etat).toBe('Dans ta zone habituelle.');
    expect(rows.find((r) => r.key === 'physiologie')!.etat).toBe('Dans ta zone habituelle.');
    expect(rows.find((r) => r.key === 'physiologie')!.tags).toBe('Mesure (estimation) · ta montre');
  });

  it('données insuffisantes : chaque famille dit ce qui lui manque', () => {
    const rows = coachFamilles(buildCoach(input()));
    expect(rows.find((r) => r.key === 'performance')!.etat).toBe(
      'Pas assez de données : il manque 5 séances d’un même exercice sur 6 semaines.',
    );
    expect(rows.find((r) => r.key === 'physiologie')!.etat).toBe(
      'Pas assez de données : il manque 2 semaines de VFC avec la même montre.',
    );
    expect(rows.find((r) => r.key === 'sommeil')!.etat).toBe(
      'Pas assez de données : il manque 2 nuits mesurées sur les 3 dernières.',
    );
  });

  it('gabarit : composant à la demande, sans l’ancien conseil de récupération', () => {
    const html = page('vitalite.html');
    expect(html).toContain('<h2 class="k-card-title">Lecture croisée</h2>');
    // data-outcomes : la carte lit aussi le bilan des conseils (v9.52.0).
    expect(html).toMatch(/<template x-if="ready">\s*<div x-data="coachCard" data-outcomes>/);
    expect(html).toContain('data-coach-bilan');
    expect(html).toContain('<template x-for="f in familles" :key="f.key">');
    expect(html).toContain('<template x-for="r in why" :key="r.k">');
    expect(html).not.toMatch(/advice/);
  });
});

describe('cartes santé : référence sur 4 semaines', () => {
  /** 35 jours : VFC 60 sur la fenêtre, références 50 (Garmin) ou 80 (Apple Santé). */
  const days = (refSource: (i: number) => 'garmin' | 'sante') =>
    healthDays(34, (i) => {
      const src = i < 7 ? 'garmin' : refSource(i);
      const hrv = i < 7 ? 60 : src === 'garmin' ? 50 : 80;
      return {
        hrv,
        hrvBy: `${src}:${hrv}`,
        ...(src === 'garmin' ? { by: 'garmin' } : {}),
        rhr: i < 7 ? 58 : 55,
        bb: 70,
      };
    });

  it('moyenne des 28 jours d’avant la fenêtre de 7 jours, même source pour la VFC', () => {
    expect(
      healthReference(
        days(() => 'garmin'),
        'hrv',
        NOW,
      ),
    ).toEqual({ moyenne: 50, n: 28 });
    // Moitié Apple Santé (SDNN) : seules les 14 valeurs Garmin (rMSSD) comptent.
    const mixed = days((i) => (i % 2 ? 'sante' : 'garmin'));
    expect(healthReference(mixed, 'hrv', NOW)).toEqual({ moyenne: 50, n: 14 });
    // FC au repos : toutes les valeurs de la période.
    expect(healthReference(mixed, 'rhr', NOW)).toEqual({ moyenne: 55, n: 28 });
  });

  it('pas assez de données (moins de 14 valeurs) : pas de référence', () => {
    expect(
      healthReference(
        days((i) => (i < 22 ? 'sante' : 'garmin')),
        'hrv',
        NOW,
      ),
    ).toBeNull();
    expect(
      healthReference(
        healthDays(13, () => ({ rhr: 55 })),
        'rhr',
        NOW,
      ),
    ).toBeNull();
    expect(healthReference('corrompu', 'rhr', NOW)).toBeNull();
  });

  it('libellé « réf. 4 sem. » à côté de la valeur du jour, dans la carte', async () => {
    expect(refLabel({ moyenne: 54.6 }, 'bpm')).toBe('réf. 4 sem. : 55 bpm');
    expect(refLabel({ moyenne: 68.2 }, '/100')).toBe('réf. 4 sem. : 68/100');
    expect(refLabel(null, 'ms')).toBe('');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await h.storage.set(
        STORAGE_KEYS.HEALTH_DAYS,
        days(() => 'garmin'),
      );
      const c = healthVitals();
      await c.init();
      expect(c.vitals.map((v) => [v.key, v.ref])).toEqual([
        ['rhr', 'réf. 4 sem. : 55 bpm'],
        ['hrv', 'réf. 4 sem. : 50 ms'],
        ['bb', 'réf. 4 sem. : 70/100'],
      ]);
      c.destroy();
    } finally {
      vi.useRealTimers();
    }
    expect(page('vitalite.html')).toContain('x-text="v.ref"');
  });
});

describe('score de forme : « Estimation Kinetic »', () => {
  it('accueil et Récupération étiquettent le score calculé', () => {
    const dash = page('dashboard.html');
    const ring = dash.indexOf('x-text="levelLabel"');
    expect(dash.slice(ring, ring + 200)).toContain('Estimation Kinetic');
    const vit = page('vitalite.html');
    const form = vit.indexOf('Forme · 30 jours');
    expect(vit.slice(form, form + 300)).toContain('Estimation Kinetic');
  });

  it('« Pourquoi ? » : score de forme marqué estimation de Kinetic', () => {
    expect(DL.scoreForme).toBe('Score de forme (estimation Kinetic)');
    expect(DL.scoreSansSommeil).toContain('estimation Kinetic');
    const lines = whyRows(coachWhy(buildCoach(nora()))).map((r) => r.t);
    expect(lines.some((l) => l.startsWith('Score de forme (estimation Kinetic) : '))).toBe(true);
  });
});

describe('termes interdits', () => {
  it('rien d’affiché (ligne, carte, feuille) ne contient un terme interdit', () => {
    const cases = [...BY_LEVEL.map(([, s]) => s), buildCoach(nora()), buildCoach(input())];
    for (const s of cases)
      for (const t of shownTexts(s)) {
        expect(t, t).toBeTruthy();
        expect(forbiddenIn(t), t).toEqual([]);
      }
  });

  it('la feuille garde ses constats, ce qui manque, les limites et le pied', () => {
    const rows = whyRows(coachWhy(buildCoach(lea())));
    expect(rows[0]).toMatchObject({ t: 'Pourquoi ?' });
    expect(rows.map((r) => r.t)).toEqual(
      expect.arrayContaining(['Limites', 'Ce sont des repères, pas un avis médical.']),
    );
    expect(new Set(rows.map((r) => r.k)).size).toBe(rows.length);
  });
});

describe('démo : un cas de coach intéressant', () => {
  const DATES = Array.from({ length: 21 }, (_, i) => new Date(2026, 11, 1 + i, 8 + (i % 12), 0));

  it.each(DATES)(
    '%s : « piste » (charge estimée en baisse une fois + énergie basse)',
    async (now) => {
      await loadDemoData(h.storage, now);
      const s = await readCoachToday(h.storage, now);
      expect(s.niveau).toBe('piste');
      expect(s.options).toEqual([]);
      const counted = s.constats.filter((c) => c.poids > 0).map((c) => `${c.id}:${c.poids}`);
      expect(counted.sort()).toEqual(['energie_basse_declaree:1', 'perf_baisse:1']);
      // Données de la démo lues (démo active), mais le niveau n'est pas gardé.
      expect(s.evaluees.sommeil).toBe(true);
      expect(await h.storage.get(STORAGE_KEYS.COACH_HISTORY)).toBeNull();
      for (const t of shownTexts(s)) expect(forbiddenIn(t), t).toEqual([]);
    },
  );

  it('forme basse déclarée par-dessus la démo : « Tu as indiqué… » (pas une convergence)', async () => {
    const now = DATES[3]!;
    await loadDemoData(h.storage, now);
    const today = localDay(now);
    const log = (await h.storage.get<Record<string, unknown>>(STORAGE_KEYS.WELLNESS_CHECKINS))!;
    await h.storage.set(STORAGE_KEYS.WELLNESS_CHECKINS, {
      ...log,
      [today]: { date: today, sleep: 'bad', energy: 1, soreness: 'heavy' },
    });
    const s = await readCoachToday(h.storage, now);
    expect(s).toMatchObject({ niveau: 'adaptation', motif: 'declaration' });
  });

  it('jamais de charge en baisse ni de séance du jour (contraintes de la démo gardées)', () => {
    const { sessions } = buildDemoData(DATES[0]!);
    const hard = sessions
      .flatMap((x) => x.entries)
      .filter((e) => e.sets.every((x) => x.rpe === 10));
    expect(hard).toHaveLength(1);
    expect(['bp', 'sq', 'dl', 'row', 'ohp', 'calfraise']).not.toContain(hard[0]!.exerciseId);
  });
});

describe('historique des niveaux (COACH_HISTORY, synchronisé)', () => {
  const now = new Date();
  const today = localDay(now);

  it('gardé dans le StoragePort, réécrit seulement si le niveau du jour change', async () => {
    await readCoach(h.storage, now, [], {});
    const first = await h.storage.get<Array<{ day: string; niveau: string; at: string }>>(
      STORAGE_KEYS.COACH_HISTORY,
    );
    expect(first).toEqual([{ day: today, niveau: 'insuffisant', at: now.toISOString() }]);
    const set = vi.spyOn(h.storage, 'set');
    await readCoach(h.storage, new Date(now.getTime() + 60_000), [], {});
    expect(set).not.toHaveBeenCalledWith(STORAGE_KEYS.COACH_HISTORY, expect.anything());
  });

  it('ancien historique de l’appareil (localStorage) : relu une fois, repris, puis retiré', async () => {
    const yesterday = shiftLocalDay(today, -1);
    local.set(STORAGE_KEYS.COACH_HISTORY, JSON.stringify([{ day: yesterday, niveau: 'piste' }]));
    await readCoach(h.storage, now, [], {});
    expect(await h.storage.get(STORAGE_KEYS.COACH_HISTORY)).toEqual([
      { day: yesterday, niveau: 'piste' },
      { day: today, niveau: 'insuffisant', at: now.toISOString() },
    ]);
    expect(local.has(STORAGE_KEYS.COACH_HISTORY)).toBe(false);
  });

  it('valeur synchronisée corrompue : ignorée, sans planter', async () => {
    await h.storage.set(STORAGE_KEYS.COACH_HISTORY, { pas: 'un tableau' });
    const s = await readCoach(h.storage, now, [], {});
    expect(s.niveau).toBe('insuffisant');
    expect(await h.storage.get(STORAGE_KEYS.COACH_HISTORY)).toEqual([
      { day: today, niveau: 'insuffisant', at: now.toISOString() },
    ]);
  });
});
