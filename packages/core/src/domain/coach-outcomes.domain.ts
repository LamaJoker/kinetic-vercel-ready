/**
 * Bilan du coach : ses conseils ont-ils servi ? Lu uniquement à partir de ce qui est déjà
 * gardé (aucune nouvelle collecte) :
 *   - le niveau du coach par jour (COACH_HISTORY, synchronisé) ;
 *   - l'adaptation choisie, gardée dans chaque séance (`adapted`) ;
 *   - le check-in du lendemain (forme déclarée).
 *
 * Pour chaque jour où le coach a proposé d'adapter la séance (niveau `adaptation`) et où
 * une séance a été faite : conseil SUIVI (séance allégée, une série ou une rep de moins)
 * ou NON SUIVI (séance normale ou même charge). Puis :
 *   - performance : à la séance suivante de chaque exercice (≤ 14 jours), la charge
 *     estimée de la série de tête (e1RM, comme le coach) tient-elle la référence d'avant
 *     le conseil (médiane des 3 à 5 séances précédentes, 6 semaines) à 2 % près ?
 *     La séance « tient » si au moins la moitié de ses exercices évaluables tiennent ;
 *   - récupération : score de forme du check-in du lendemain (0 à 100).
 *
 * Et le bruit : part des jours où le coach a signalé quelque chose sans rien proposer
 * (« observation », « piste »), à faire baisser en ajustant les seuils.
 *
 * Limites, dites dans le texte : peu de cas, pas de groupe témoin, on suit ou non un
 * conseil pour de bonnes raisons. C'est un repère pour régler les seuils, pas une preuve.
 *
 * Le texte partagé (`coachOutcomeLines`) est anonyme : des nombres seulement, ni nom
 * d'exercice, ni date, ni valeur de santé.
 *
 * Pur, déterministe (`now` passé en paramètre).
 */
import { estimatedE1rmFromRpe } from './rpe-chart.domain.js';
import type { ProgressionSet } from './load-progression.domain.js';
import { formScore, localDay, normalizeCheckIn } from './wellness.domain.js';
import { headSetOf, shiftLocalDay } from './coach.domain.js';
import type { CoachNiveau } from './coach-text.domain.js';

export interface OutcomeSession {
  startedAt: string;
  /** Adaptation choisie (`AdaptationChoix`), absente si aucune. */
  adapted?: string | null | undefined;
  /** Séance ou semaine allégée : jamais prise comme référence. */
  lightened?: boolean | undefined;
  entries: ReadonlyArray<{ exerciseId: string; sets: ReadonlyArray<ProgressionSet> }>;
}

export interface CoachOutcomeInput {
  now: Date;
  /** COACH_HISTORY brut. */
  history: unknown;
  /** Séances terminées. */
  sessions: ReadonlyArray<OutcomeSession>;
  /** WELLNESS_CHECKINS brut (jour → check-in ; une liste est acceptée). */
  checkIns: unknown;
  /** Fenêtre lue (jours), 90 par défaut. */
  days?: number;
}

export interface OutcomeGroup {
  /** Jours de conseil avec séance. */
  conseils: number;
  /** Séances suivantes évaluables (assez de références). */
  evaluees: number;
  /** … dont la performance a tenu la référence. */
  tenues: number;
  /** Forme moyenne déclarée le lendemain (null : aucun check-in). */
  formeLendemain: number | null;
}

export interface CoachOutcomeReport {
  /** Jours de la fenêtre où le coach a gardé un niveau. */
  jours: number;
  niveaux: Record<CoachNiveau, number>;
  /** Jours signalés sans rien proposer (observation, piste) / jours lus. */
  bruit: number | null;
  /** Conseils d'adaptation sans séance ce jour-là. */
  sansSeance: number;
  suivis: OutcomeGroup;
  nonSuivis: OutcomeGroup;
}

export const COACH_OUTCOME_RULES = {
  windowDays: 90,
  /** Séance suivante de l'exercice : au plus 14 jours après le conseil. */
  nextMaxDays: 14,
  /** Référence : 3 à 5 séances, dans les 6 semaines avant le conseil. */
  refMin: 3,
  refMax: 5,
  refMaxAgeDays: 42,
  /** Tenue : charge estimée ≥ 98 % de la référence. */
  heldRatio: 0.98,
} as const;

/** Choix qui réduit la charge ou l'effort : la séance ne sert pas de référence. */
const LIGHT = new Set(['rpe_moins_1', 'alleger_10']);
const FOLLOWED = new Set(['moins_une_serie', 'moins_de_series', 'rpe_moins_1', 'alleger_10']);
const NIVEAUX: readonly CoachNiveau[] = [
  'stable',
  'observation',
  'piste',
  'adaptation',
  'contradiction',
  'insuffisant',
];
const DAY_MS = 86_400_000;

interface Point {
  ms: number;
  day: string;
  e1: number;
  /** Sans l'effort : sert dès qu'une RPE comparée n'est pas notée. */
  e1Raw: number;
  rpeKnown: boolean;
  light: boolean;
}

/** Check-ins gardés : un objet jour → check-in dans l'app. */
function checkInValues(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  return raw && typeof raw === 'object' ? Object.values(raw) : [];
}

function levels(history: unknown, from: string, to: string): Map<string, CoachNiveau> {
  const out = new Map<string, CoachNiveau>();
  for (const h of Array.isArray(history) ? history : []) {
    if (!h || typeof h !== 'object') continue;
    const { day, niveau } = h as { day?: unknown; niveau?: unknown };
    if (typeof day !== 'string' || day < from || day > to) continue;
    if (NIVEAUX.includes(niveau as CoachNiveau)) out.set(day, niveau as CoachNiveau);
  }
  return out;
}

/** Séries de tête par exercice, chronologiques (séances illisibles ignorées). */
function pointsByExercise(sessions: ReadonlyArray<OutcomeSession>): Map<string, Point[]> {
  const byEx = new Map<string, Point[]>();
  const list = (Array.isArray(sessions) ? sessions : [])
    .map((s) => ({ s, ms: Date.parse(String(s?.startedAt)) }))
    .filter(({ s, ms }) => Number.isFinite(ms) && Array.isArray(s.entries))
    .sort((a, b) => a.ms - b.ms);
  for (const { s, ms } of list) {
    const setsByEx = new Map<string, ProgressionSet[]>();
    for (const e of s.entries) {
      if (e && typeof e.exerciseId === 'string' && Array.isArray(e.sets))
        setsByEx.set(e.exerciseId, [...(setsByEx.get(e.exerciseId) ?? []), ...e.sets]);
    }
    for (const [ex, sets] of setsByEx) {
      const head = headSetOf(sets);
      if (!head) continue;
      const pts = byEx.get(ex) ?? [];
      byEx.set(ex, pts);
      pts.push({
        ms,
        day: localDay(new Date(ms)),
        e1: estimatedE1rmFromRpe(head.weightKg, head.reps, head.rpe),
        e1Raw: estimatedE1rmFromRpe(head.weightKg, head.reps, 8),
        rpeKnown: sets.some(
          (x) => x.weightKg === head.weightKg && x.reps === head.reps && Number(x.rpe) === head.rpe,
        ),
        light: s.lightened === true || LIGHT.has(String(s.adapted)),
      });
    }
  }
  return byEx;
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

/** La performance a-t-elle tenu après le conseil du jour `day` ? null : pas évaluable. */
function heldAfter(byEx: Map<string, Point[]>, exercises: string[], day: string): boolean | null {
  const R = COACH_OUTCOME_RULES;
  let evaluated = 0;
  let held = 0;
  for (const ex of exercises) {
    const pts = byEx.get(ex) ?? [];
    const dayIdx = pts.findIndex((p) => p.day === day);
    if (dayIdx < 0) continue;
    const dayMs = pts[dayIdx]!.ms;
    const ref = pts
      .slice(0, dayIdx)
      .filter((p) => !p.light && dayMs - p.ms <= R.refMaxAgeDays * DAY_MS)
      .slice(-R.refMax);
    const next = pts.slice(dayIdx + 1).find((p) => p.day > day && !p.light);
    if (ref.length < R.refMin || !next || next.ms - dayMs > R.nextMaxDays * DAY_MS) continue;
    evaluated++;
    const known = [...ref, next].every((p) => p.rpeKnown);
    const e1Of = (p: Point) => (known ? p.e1 : p.e1Raw);
    if (e1Of(next) >= R.heldRatio * median(ref.map(e1Of))) held++;
  }
  return evaluated === 0 ? null : held * 2 >= evaluated;
}

function emptyGroup(): OutcomeGroup {
  return { conseils: 0, evaluees: 0, tenues: 0, formeLendemain: null };
}

/** Bilan des conseils du coach sur la fenêtre (voir le module). */
export function coachOutcomes(input: CoachOutcomeInput): CoachOutcomeReport {
  const now = input.now instanceof Date && Number.isFinite(input.now.getTime()) ? input.now : null;
  const niveaux = Object.fromEntries(NIVEAUX.map((n) => [n, 0])) as Record<CoachNiveau, number>;
  const report: CoachOutcomeReport = {
    jours: 0,
    niveaux,
    bruit: null,
    sansSeance: 0,
    suivis: emptyGroup(),
    nonSuivis: emptyGroup(),
  };
  if (!now) return report;
  const today = localDay(now);
  const from = shiftLocalDay(today, -((input.days ?? COACH_OUTCOME_RULES.windowDays) - 1));
  const days = levels(input.history, from, today);
  for (const n of days.values()) niveaux[n]++;
  report.jours = days.size;
  if (days.size > 0) report.bruit = (niveaux.observation + niveaux.piste) / days.size;

  const sessions = Array.isArray(input.sessions) ? input.sessions : [];
  const byDay = new Map<string, OutcomeSession>();
  for (const s of sessions) {
    const ms = Date.parse(String(s?.startedAt));
    if (!Number.isFinite(ms)) continue;
    const d = localDay(new Date(ms));
    if (!byDay.has(d)) byDay.set(d, s);
  }
  const forms = new Map<string, number>();
  for (const raw of checkInValues(input.checkIns)) {
    const c = normalizeCheckIn(raw);
    if (c) forms.set(c.date, formScore(c));
  }
  const byEx = pointsByExercise(sessions);
  const formSums = { suivis: [] as number[], nonSuivis: [] as number[] };

  for (const [day, niveau] of [...days].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (niveau !== 'adaptation') continue;
    const s = byDay.get(day);
    if (!s) {
      report.sansSeance++;
      continue;
    }
    const key = FOLLOWED.has(String(s.adapted)) ? 'suivis' : 'nonSuivis';
    const g = report[key];
    g.conseils++;
    const held = heldAfter(
      byEx,
      s.entries.map((e) => e.exerciseId),
      day,
    );
    if (held !== null) {
      g.evaluees++;
      if (held) g.tenues++;
    }
    const f = forms.get(shiftLocalDay(day, 1));
    if (f !== undefined) formSums[key].push(f);
  }
  for (const key of ['suivis', 'nonSuivis'] as const) {
    const f = formSums[key];
    report[key].formeLendemain = f.length
      ? Math.round(f.reduce((a, b) => a + b, 0) / f.length)
      : null;
  }
  return report;
}

const pct = (n: number): string => `${Math.round(n * 100)} %`;

function groupLine(label: string, g: OutcomeGroup): string {
  const perf = g.evaluees
    ? `séance suivante tenue ${g.tenues}/${g.evaluees}`
    : 'pas encore évaluable';
  const forme = g.formeLendemain === null ? '' : `, forme du lendemain ${g.formeLendemain}/100`;
  return `${label} : ${g.conseils} (${perf}${forme})`;
}

/**
 * Bilan en quelques lignes (carte Récupération et retour anonyme). Vide s'il n'y a encore
 * aucun jour gardé.
 */
export function coachOutcomeLines(r: CoachOutcomeReport): string[] {
  if (r.jours === 0) return [];
  const lines = [
    `Coach : ${r.jours} jours lus, ${r.niveaux.adaptation} conseils d’adapter la séance, ` +
      `${r.niveaux.observation + r.niveaux.piste} signaux sans conseil (${pct(r.bruit ?? 0)}).`,
  ];
  const conseils = r.suivis.conseils + r.nonSuivis.conseils;
  if (conseils > 0) {
    lines.push(groupLine('Conseils suivis', r.suivis));
    lines.push(groupLine('Conseils non suivis', r.nonSuivis));
  }
  if (r.sansSeance > 0) lines.push(`Conseils sans séance ce jour-là : ${r.sansSeance}.`);
  return lines;
}

/** Repère prudent pour l'utilisateur (null : trop peu de cas pour dire quoi que ce soit). */
export function coachOutcomeVerdict(r: CoachOutcomeReport): string | null {
  const s = r.suivis;
  const n = r.nonSuivis;
  if (s.evaluees + n.evaluees < 4) return null;
  const rate = (g: OutcomeGroup) => (g.evaluees ? g.tenues / g.evaluees : null);
  const rs = rate(s);
  const rn = rate(n);
  if (rs !== null && rn !== null && s.evaluees >= 2 && n.evaluees >= 2) {
    if (rs > rn + 0.15)
      return 'Quand tu suis le conseil, ta séance suivante tient plus souvent ta référence. Peu de cas : c’est un repère, pas une preuve.';
    if (rn > rs + 0.15)
      return 'Même sans suivre le conseil, ta séance suivante tient souvent ta référence : écoute aussi tes sensations. Peu de cas : c’est un repère.';
  }
  return 'Pas de différence nette entre conseils suivis ou non pour l’instant.';
}
