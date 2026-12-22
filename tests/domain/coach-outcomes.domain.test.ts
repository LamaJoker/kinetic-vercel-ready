import { describe, expect, it } from 'vitest';
import {
  COACH_OUTCOME_RULES,
  coachOnHome,
  coachOutcomeLines,
  coachOutcomeVerdict,
  coachOutcomes,
  feedbackMessage,
  recordCoachDay,
  type OutcomeSession,
  type Synthese,
} from '@kinetic/core';

const NOW = new Date('2026-12-17T20:00:00');

/** Séance d'un exercice : une série de tête `kg` × 5 à RPE 8. */
function s(day: string, kg: number, adapted?: string, ex = 'squat'): OutcomeSession {
  return {
    startedAt: `${day}T10:00:00`,
    adapted,
    entries: [{ exerciseId: ex, sets: [{ weightKg: kg, reps: 5, rpe: 8 }] }],
  };
}

/** 4 séances de référence à 100 kg avant le conseil (tous les 3 jours). */
const REF = [
  s('2026-11-20', 100),
  s('2026-11-23', 100),
  s('2026-11-26', 100),
  s('2026-11-29', 100),
];

describe('coachOutcomes', () => {
  it('conseil suivi puis séance suivante tenue ; non suivi puis séance en baisse', () => {
    const history = [
      { day: '2026-12-02', niveau: 'adaptation' },
      { day: '2026-12-10', niveau: 'adaptation' },
      { day: '2026-12-12', niveau: 'piste' },
      { day: '2026-12-13', niveau: 'stable' },
    ];
    const sessions = [
      ...REF,
      s('2026-12-02', 90, 'alleger_10'), // conseil suivi
      s('2026-12-05', 100), // séance suivante : tient la référence
      s('2026-12-07', 100),
      s('2026-12-10', 100, 'normal'), // conseil non suivi
      s('2026-12-13', 92), // séance suivante : sous 98 % de la référence
    ];
    const checkIns = [
      { date: '2026-12-03', sleep: 'good', energy: 4, soreness: 'none' },
      { date: '2026-12-11', sleep: 'bad', energy: 2, soreness: 'heavy' },
    ];
    const r = coachOutcomes({ now: NOW, history, sessions, checkIns });
    expect(r.jours).toBe(4);
    expect(r.niveaux).toMatchObject({ adaptation: 2, piste: 1, stable: 1 });
    expect(r.bruit).toBe(0.25);
    expect(r.suivis).toMatchObject({ conseils: 1, evaluees: 1, tenues: 1 });
    expect(r.nonSuivis).toMatchObject({ conseils: 1, evaluees: 1, tenues: 0 });
    expect(r.suivis.formeLendemain!).toBeGreaterThan(r.nonSuivis.formeLendemain!);
    expect(r.sansSeance).toBe(0);
  });

  it('check-ins comme l’app les garde (jour → check-in) : forme du lendemain lue', () => {
    const base = {
      now: NOW,
      history: [{ day: '2026-12-02', niveau: 'adaptation' }],
      sessions: [...REF, s('2026-12-02', 90, 'alleger_10'), s('2026-12-05', 100)],
    };
    const c = { date: '2026-12-03', sleep: 'good', energy: 4, soreness: 'none' };
    const stored = coachOutcomes({ ...base, checkIns: { '2026-12-03': c } });
    expect(stored.suivis.formeLendemain).not.toBeNull();
    expect(stored.suivis.formeLendemain).toBe(
      coachOutcomes({ ...base, checkIns: [c] }).suivis.formeLendemain,
    );
  });

  it('une séance allégée n’est ni une référence ni la « séance suivante »', () => {
    const r = coachOutcomes({
      now: NOW,
      history: [{ day: '2026-12-02', niveau: 'adaptation' }],
      sessions: [
        ...REF,
        { ...s('2026-11-30', 80), lightened: true },
        { ...s('2026-12-01', 80), lightened: true },
        s('2026-12-02', 90, 'alleger_10'),
        { ...s('2026-12-04', 80), lightened: true },
        s('2026-12-06', 100),
      ],
      checkIns: [],
    });
    expect(r.suivis).toMatchObject({ evaluees: 1, tenues: 1 });
  });

  it('« même charge » compte comme non suivi ; conseil sans séance compté à part', () => {
    const history = [
      { day: '2026-12-02', niveau: 'adaptation' },
      { day: '2026-12-04', niveau: 'adaptation' },
    ];
    const r = coachOutcomes({
      now: NOW,
      history,
      sessions: [...REF, s('2026-12-02', 100, 'garder')],
      checkIns: null,
    });
    expect(r.nonSuivis.conseils).toBe(1);
    expect(r.suivis.conseils).toBe(0);
    expect(r.sansSeance).toBe(1);
    // Pas de séance suivante : pas évaluable.
    expect(r.nonSuivis.evaluees).toBe(0);
  });

  it('pas évaluable sans 3 séances de référence ni séance suivante sous 14 jours', () => {
    const history = [{ day: '2026-12-01', niveau: 'adaptation' }];
    const few = coachOutcomes({
      now: NOW,
      history,
      sessions: [s('2026-11-28', 100), s('2026-12-01', 90, 'alleger_10'), s('2026-12-03', 100)],
      checkIns: [],
    });
    expect(few.suivis).toMatchObject({ conseils: 1, evaluees: 0 });
    const late = coachOutcomes({
      now: NOW,
      history,
      sessions: [...REF, s('2026-12-01', 90, 'alleger_10'), s('2026-12-16', 100)],
      checkIns: [],
    });
    expect(late.suivis.evaluees).toBe(0);
    expect(COACH_OUTCOME_RULES.nextMaxDays).toBe(14);
  });

  it('fenêtre de 90 jours ; entrées illisibles ignorées', () => {
    const history = [
      { day: '2026-08-01', niveau: 'adaptation' },
      { day: '2026-12-01', niveau: 'observation' },
      { day: 'hier', niveau: 'adaptation' },
      { day: '2026-12-02', niveau: 'alarme' },
      null,
    ];
    const r = coachOutcomes({ now: NOW, history, sessions: [], checkIns: 'x' });
    expect(r.jours).toBe(1);
    expect(r.bruit).toBe(1);
    expect(
      coachOutcomes({ now: new Date(Number.NaN), history, sessions: [], checkIns: [] }).jours,
    ).toBe(0);
  });

  it('historique du coach gardé 120 jours (de quoi faire le bilan)', () => {
    let h: unknown = [];
    for (let i = 0; i < 150; i++) {
      const d = new Date(2026, 6, 1 + i);
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      h = recordCoachDay(h, day, 'stable');
    }
    expect((h as unknown[]).length).toBe(120);
  });
});

describe('bilan partagé et verdict', () => {
  const report = coachOutcomes({
    now: NOW,
    history: [
      { day: '2026-12-02', niveau: 'adaptation' },
      { day: '2026-12-12', niveau: 'piste' },
    ],
    sessions: [...REF, s('2026-12-02', 90, 'alleger_10'), s('2026-12-05', 100)],
    checkIns: [],
  });

  it('lignes anonymes : des nombres, ni date, ni exercice', () => {
    const lines = coachOutcomeLines(report);
    expect(lines[0]).toBe(
      'Coach : 2 jours lus, 1 conseils d’adapter la séance, 1 signaux sans conseil (50 %).',
    );
    expect(lines).toContain('Conseils suivis : 1 (séance suivante tenue 1/1)');
    const all = lines.join('\n');
    expect(all).not.toMatch(/\d{4}-\d{2}-\d{2}|squat/i);
    expect(
      coachOutcomeLines(coachOutcomes({ now: NOW, history: [], sessions: [], checkIns: [] })),
    ).toEqual([]);
  });

  it('verdict : rien sous 4 cas évalués, prudent au-delà', () => {
    expect(coachOutcomeVerdict(report)).toBeNull();
    const many = {
      ...report,
      suivis: { conseils: 4, evaluees: 4, tenues: 4, formeLendemain: null },
      nonSuivis: { conseils: 3, evaluees: 3, tenues: 1, formeLendemain: null },
    };
    expect(coachOutcomeVerdict(many)).toMatch(/plus souvent ta référence.*pas une preuve/);
    const same = {
      ...many,
      nonSuivis: { conseils: 4, evaluees: 4, tenues: 4, formeLendemain: null },
    };
    expect(coachOutcomeVerdict(same)).toMatch(/Pas de différence nette/);
  });

  it('joint au retour seulement si fourni', () => {
    const base = { kind: 'idea' as const, text: 'Super' };
    expect(feedbackMessage(base)).not.toContain('Bilan du coach');
    const msg = feedbackMessage({ ...base, coach: coachOutcomeLines(report) });
    expect(msg).toContain('Bilan du coach (anonyme) :');
    expect(msg).toContain('• Conseils suivis : 1');
  });
});

describe('coachOnHome : moins d’alertes sur l’accueil', () => {
  const base = { professionnel: null } as unknown as Synthese;
  it('seulement quand la ligne change quelque chose', () => {
    expect(coachOnHome({ ...base, niveau: 'adaptation' })).toBe(true);
    expect(coachOnHome({ ...base, niveau: 'contradiction' })).toBe(true);
    for (const niveau of ['stable', 'observation', 'piste', 'insuffisant'] as const)
      expect(coachOnHome({ ...base, niveau })).toBe(false);
    expect(coachOnHome({ ...base, niveau: 'piste', professionnel: 'Ça dure.' })).toBe(true);
  });
});
