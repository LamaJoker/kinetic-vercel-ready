/**
 * Coach transversal : propriétés sur des entrées générées (graine fixe, générateur
 * mulberry32 comme tests/unit/sync-merge-properties.test.ts). Séances, VFC, FC au repos,
 * sommeil, Body Battery, check-ins, nutrition et pesées aléatoires, parfois corrompus.
 */
import { describe, it, expect } from 'vitest';
import {
  COACH_RULES,
  adaptPlan,
  adaptSetCount,
  buildCoach,
  coachWhy,
  forbiddenIn,
  hrvSourceOf,
  type AdaptationChoix,
  type CoachInput,
  type LoadAction,
  type LoadPlan,
  type Synthese,
} from '@kinetic/core';
import { NOW, TODAY, day, session } from '../fixtures/coach/personas';

// ─── Générateur pseudo-aléatoire (mulberry32) ───────────────────────────────

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    bool: (p = 0.5) => next() < p,
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T,
  };
}
type R = ReturnType<typeof rng>;

const RUNS = 2000;
const SOURCES = ['garmin', 'hc', 'sante', undefined, 'bizarre'] as const;

function genHealth(r: R): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const span = r.pick([0, 5, 12, 20, 40, 63]);
  const switchAt = r.bool(0.3) ? r.int(35) : -1;
  const baseHrv = 30 + r.int(60);
  const dropHrv = r.bool(0.4) ? 0.75 + r.next() * 0.2 : 1;
  const baseRhr = 45 + r.int(20);
  const riseRhr = r.bool(0.3) ? 2 + r.int(6) : 0;
  const baseSleep = 360 + r.int(150);
  const cutSleep = r.bool(0.4) ? 60 + r.int(150) : 0;
  for (let i = 0; i <= span; i++) {
    if (r.bool(0.15)) continue;
    const by = switchAt >= 0 && i > switchAt ? 'sante' : r.pick(SOURCES.slice(0, 2));
    const rec: Record<string, unknown> = { at: 'x' };
    if (by) rec.by = by;
    if (r.bool(0.85)) {
      const v = Math.round(baseHrv * (i < 7 ? dropHrv : 1) * (0.9 + r.next() * 0.2));
      rec.hrv = v;
      if (r.bool(0.7)) rec.hrvBy = `${by ?? 'sante'}:${r.bool(0.9) ? v : v + 1}`;
    }
    if (r.bool(0.8)) rec.rhr = baseRhr + (i < 7 ? riseRhr : 0) + r.int(3);
    if (r.bool(0.8)) rec.sleepMin = baseSleep - (i < 3 ? cutSleep : 0) + r.int(40);
    if (r.bool(0.3)) rec.bb = r.int(101);
    if (r.bool(0.3)) rec.stress = r.int(101);
    if (r.bool(0.02)) rec.hrv = r.pick([-5, 1e6, Number.NaN, '50', null]);
    if (r.bool(0.02)) rec.demo = true;
    out[day(i)] = rec;
  }
  if (r.bool(0.05)) out['pas-une-date'] = { hrv: 50 };
  return out;
}

function genSessions(r: R) {
  const n = r.int(14);
  const exos = ['squat', 'bench', 'row'];
  const base: Record<string, number> = { squat: 100, bench: 70, row: 60 };
  const drop = r.bool(0.4) ? 0.85 + r.next() * 0.12 : r.bool(0.3) ? 1.03 + r.next() * 0.05 : 1;
  const sessions = [];
  for (let k = 0; k < n; k++) {
    const daysAgo = (n - 1 - k) * (1 + r.int(4));
    const recent = k >= n - 2;
    const ex: Record<string, [number, number, number][]> = {};
    for (const e of exos) {
      if (!r.bool(0.7)) continue;
      const w = Math.round(base[e]! * (recent ? drop : 1) * 2) / 2;
      const sets = 1 + r.int(4);
      ex[e] = Array.from({ length: sets }, () => [
        w,
        3 + r.int(8),
        r.bool(0.5) ? 8 : 6 + r.int(9) / 2,
      ]);
    }
    sessions.push(
      session(daysAgo, ex, {
        sessionId: `g${k}`,
        ...(r.bool(0.1) ? { lightened: true } : {}),
        ...(r.bool(0.3) ? { typeKey: r.pick(['A', 'B']) } : {}),
      }),
    );
  }
  if (r.bool(0.03)) sessions.push({ sessionId: 'bad', startedAt: 'x', entries: 'y' } as never);
  return sessions;
}

function genCheckIns(r: R): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < 6; i++) {
    if (!r.bool(0.6)) continue;
    out[day(i)] = {
      date: day(i),
      sleep: r.pick(['bad', 'ok', 'good']),
      energy: 1 + r.int(5),
      soreness: r.pick(['none', 'light', 'heavy']),
      ...(r.bool(0.4) ? { sleepHours: 4 + r.int(17) / 2 } : {}),
      ...(r.bool(0.3) ? { sleepFrom: 'montre' } : {}),
    };
  }
  if (r.bool(0.05)) out.x = { date: TODAY, energy: 9 };
  return out;
}

function genInput(r: R): CoachInput {
  const intakes = Array.from({ length: r.int(16) }, (_, i) => ({
    date: day(i + 1),
    logged: r.bool(0.9),
    kcal: 1200 + r.int(2000),
    proteinG: 40 + r.int(160),
  }));
  const weights = Array.from({ length: r.int(8) }, (_, i) => ({
    date: day(i * 2),
    weight: 70 - (r.bool(0.3) ? i * -0.3 : 0) + r.next(),
    ...(r.bool(0.5) ? { source: 'garmin' } : {}),
  }));
  const history = Array.from({ length: r.int(14) }, (_, i) => ({
    day: day(i + 1),
    niveau: r.pick(['stable', 'piste', 'adaptation', 'observation', 'n’importe']),
  }));
  return {
    now: NOW,
    sessions: genSessions(r),
    checkIns: r.bool(0.05) ? 'corrompu' : genCheckIns(r),
    healthDays: r.bool(0.03) ? [1, 2] : genHealth(r),
    intakes,
    maintenanceKcal: r.bool(0.5) ? 2000 + r.int(1000) : null,
    weights,
    history,
  };
}

function allTexts(s: Synthese): string[] {
  return [
    s.titre,
    s.texte,
    ...s.manque,
    ...(s.professionnel ? [s.professionnel] : []),
    ...s.options.flatMap((o) => [o.libelle, o.detail]),
    ...s.constats.flatMap((c) => [c.texte, ...c.donnees.flatMap((d) => [d.libelle, d.valeur])]),
  ];
}

const RANK: Record<Synthese['niveau'], number> = {
  insuffisant: 0,
  stable: 0,
  contradiction: 0,
  observation: 1,
  piste: 2,
  adaptation: 3,
};

/** Toutes les synthèses générées (calculées une fois). */
const CASES: Array<{ input: CoachInput; s: Synthese }> = [];
const r0 = rng(0xc0ac4);
for (let i = 0; i < RUNS; i++) {
  const inp = genInput(r0);
  CASES.push({ input: inp, s: buildCoach(inp) });
}

describe('coach : propriétés (2 000 entrées générées)', () => {
  it('les cas couvrent tous les niveaux', () => {
    const seen = new Set(CASES.map((c) => c.s.niveau));
    expect([...seen].sort()).toEqual(
      ['adaptation', 'contradiction', 'insuffisant', 'observation', 'piste', 'stable'].sort(),
    );
    expect(CASES.some((c) => c.s.motif === 'declaration')).toBe(true);
    expect(CASES.some((c) => c.s.motif === 'convergence')).toBe(true);
  });

  it('1. jamais d’adaptation sans convergence (hors forme basse déclarée)', () => {
    for (const { s } of CASES) {
      if (s.options.length === 0) continue;
      expect(s.niveau).toBe('adaptation');
      expect(s.options.at(-1)!.choix).toBe('normal');
      if (s.motif === 'declaration') {
        expect(s.constats.some((c) => c.id === 'forme_basse_declaree')).toBe(true);
        continue;
      }
      expect(s.familles.length).toBeGreaterThanOrEqual(2);
      const total = s.familles.reduce((a, f) => a + s.poids[f as keyof typeof s.poids], 0);
      const threeFamilies = ['physiologie', 'sommeil', 'ressenti'].every((f) =>
        s.familles.includes(f as never),
      );
      if (s.poids.performance < 2) expect(threeFamilies).toBe(true);
      else expect(total).toBeGreaterThanOrEqual(COACH_RULES.adaptTotalMin);
    }
  });

  it('2. aucun texte ne contient un mot interdit', () => {
    for (const { s } of CASES) for (const t of allTexts(s)) expect(forbiddenIn(t), t).toEqual([]);
  });

  it('2 bis. feuille « Pourquoi ? » : aucun mot interdit, chaque constat étiqueté', () => {
    for (const { s } of CASES) {
      const why = coachWhy(s);
      expect(why.items).toHaveLength(s.constats.length);
      const texts = [
        why.titre,
        why.texte,
        why.footer,
        ...why.items.flatMap((i) => [i.titre, i.texte, i.tags, ...i.lignes]),
        ...why.sections.flatMap((x) => [x.titre, ...x.lignes]),
      ];
      for (const t of texts) {
        expect(t, t).toBeTruthy();
        expect(t).not.toMatch(/undefined|NaN/);
        expect(forbiddenIn(t), t).toEqual([]);
      }
    }
  });

  it('3. chaque constat a nature, source, fiabilité, fenêtre ; montre = mesure jamais « haute »', () => {
    for (const { s } of CASES) {
      for (const c of s.constats) {
        expect(['mesure', 'declaration', 'interpretation']).toContain(c.nature);
        expect(c.source).toBeTruthy();
        expect(['haute', 'moyenne', 'basse', 'non_evaluable']).toContain(c.fiabilite);
        expect(c.fenetre.n).toBeGreaterThanOrEqual(1);
        expect(c.texte.length).toBeGreaterThan(0);
        if (c.source.startsWith('montre:')) {
          expect(c.nature).toBe('mesure');
          expect(c.fiabilite).not.toBe('haute');
        }
        if (c.famille === 'contexte') expect(c.poids).toBe(0);
        for (const d of c.donnees)
          expect(['mesure', 'declaration', 'interpretation']).toContain(d.nature);
      }
    }
  });

  it('4. Body Battery et stress : poids 0, les retirer ne change jamais le niveau', () => {
    for (const { input, s } of CASES.slice(0, 600)) {
      for (const c of s.constats)
        if (c.id === 'bb_bas' || c.id === 'stress_haut') expect(c.poids).toBe(0);
      if (
        !input.healthDays ||
        typeof input.healthDays !== 'object' ||
        Array.isArray(input.healthDays)
      )
        continue;
      const without = Object.fromEntries(
        Object.entries(input.healthDays as Record<string, Record<string, unknown>>).map(
          ([d, rec]) => {
            const { bb: _bb, stress: _st, ...rest } = rec;
            return [d, rest];
          },
        ),
      );
      expect(buildCoach({ ...input, healthDays: without }).niveau).toBe(s.niveau);
    }
  });

  it('5. monotonie : un signal favorable (check-in en forme) ne fait jamais monter le niveau', () => {
    for (const { input, s } of CASES.slice(0, 600)) {
      const good = {
        ...(typeof input.checkIns === 'object' ? (input.checkIns as object) : {}),
        [TODAY]: { date: TODAY, sleep: 'good', sleepHours: 9, energy: 5, soreness: 'none' },
      };
      const after = buildCoach({ ...input, checkIns: good });
      expect(RANK[after.niveau]).toBeLessThanOrEqual(Math.max(RANK[s.niveau], 0));
      expect(after.options.length).toBeLessThanOrEqual(s.options.length);
    }
  });

  it('6. VFC : jamais de constat si la fenêtre et la référence ne sont pas de la même source', () => {
    for (const { input, s } of CASES) {
      const c = s.constats.find((x) => x.id === 'vfc_basse' || x.id === 'vfc_haute');
      if (!c) continue;
      const src = c.source.slice('montre:'.length);
      const days = input.healthDays as Record<string, unknown>;
      const same = (from: number, to: number) => {
        let n = 0;
        for (let i = from; i <= to; i++) {
          const rec = days[day(i)] as Record<string, unknown> | undefined;
          const v = rec?.hrv;
          if (
            rec?.demo !== true &&
            typeof v === 'number' &&
            v >= 5 &&
            v <= 300 &&
            hrvSourceOf(rec) === src
          )
            n++;
        }
        return n;
      };
      expect(same(0, 6)).toBe(c.fenetre.n);
      expect(same(7, 34)).toBe(c.reference!.n);
      // La valeur la plus récente sur 7 jours est bien de cette source.
      const latest = [0, 1, 2, 3, 4, 5, 6]
        .map((i) => days[day(i)] as Record<string, unknown> | undefined)
        .find(
          (rec) =>
            rec?.demo !== true && typeof rec?.hrv === 'number' && rec.hrv >= 5 && rec.hrv <= 300,
        );
      expect(hrvSourceOf(latest)).toBe(src);
    }
  });

  it('7. adaptPlan : jamais plus lourd ni plus de séries ; RPE jamais plus haute ; normal = identité', () => {
    const r = rng(0xadab7);
    const actions: LoadAction[] = [
      'first',
      'planned',
      'add_reps',
      'add_load',
      'jump_load',
      'hold',
      'deload',
    ];
    const choices: AdaptationChoix[] = [
      'normal',
      'garder',
      'moins_une_serie',
      'rpe_moins_1',
      'alleger_10',
    ];
    for (let i = 0; i < RUNS; i++) {
      const minReps = 1 + r.int(10);
      const weightKg = r.bool(0.1) ? 0 : Math.round(r.next() * 200 * 4) / 4;
      const plan: LoadPlan = {
        weightKg,
        reps: minReps + r.int(6),
        rpe: 5 + r.int(11) / 2,
        action: r.pick(actions),
        reason: 'r',
        details: [],
        referenceLabel: '',
        referenceWeightKg: r.bool(0.2) ? null : Math.max(0, weightKg - r.int(3) * 2.5),
        minReps,
        maxReps: minReps + 4,
      };
      const choix = r.pick(choices);
      const out = adaptPlan(plan, choix, {
        incrementKg: r.pick([undefined, 1, 2.5, 5]),
        referenceReps: r.bool(0.5) ? 1 + r.int(15) : undefined,
      });
      expect(out.weightKg).toBeLessThanOrEqual(plan.weightKg);
      expect(out.weightKg).toBeGreaterThanOrEqual(0);
      expect(out.rpe).toBeLessThanOrEqual(plan.rpe);
      expect(out.reps).toBeGreaterThanOrEqual(1);
      if (out.weightKg === plan.weightKg) expect(out.reps).toBeLessThanOrEqual(plan.reps);
      if (choix === 'normal') expect(out).toBe(plan);
      const planned = r.int(8);
      expect(adaptSetCount(planned, choix)).toBeLessThanOrEqual(planned);
    }
  });

  it('8. déterministe ; entrées corrompues : pas d’exception', () => {
    for (const { input, s } of CASES.slice(0, 200)) expect(buildCoach(input)).toEqual(s);
    const bad: unknown[] = [null, 42, 'x', [], {}, { hrv: 'x' }, [{ day: 1 }]];
    for (const v of bad) {
      expect(() =>
        buildCoach({
          now: NOW,
          sessions: v as never,
          checkIns: v,
          healthDays: v,
          intakes: v as never,
          weights: v as never,
          history: v,
          maintenanceKcal: v as never,
        }),
      ).not.toThrow();
    }
  });

  it('données insuffisantes → « insuffisant » ; contradiction → aucune option', () => {
    for (const { s } of CASES) {
      if (s.niveau === 'insuffisant') {
        expect(s.manque.length).toBe(4);
        expect(s.options).toEqual([]);
        expect(s.familles).toEqual([]);
      }
      if (s.niveau === 'contradiction') expect(s.options).toEqual([]);
      if (s.manque.length === 4 && s.motif !== 'declaration') expect(s.niveau).toBe('insuffisant');
      if (s.niveau === 'observation') expect(s.familles).toHaveLength(1);
      if (s.niveau === 'stable') expect(s.familles).toEqual([]);
      // Phrase de persistance : seulement avec au moins 2 familles aujourd'hui.
      if (s.professionnel) expect(s.familles.length).toBeGreaterThanOrEqual(2);
    }
  });
});
