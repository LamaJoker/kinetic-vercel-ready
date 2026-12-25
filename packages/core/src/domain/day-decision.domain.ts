/**
 * Coach du jour : UNE décision pour la journée (normale / allégée / repos), puis tous les
 * exercices la suivent. Trois avis existaient chacun de leur côté et pouvaient se
 * contredire : la lecture croisée (coach.domain), la semaine allégée (deload.domain) et la
 * décision de chaque exercice (exercise-decision.domain).
 *
 * Ordre fixe, la première règle qui s'applique gagne :
 *   1. séance déjà faite aujourd'hui → c'est fait ;
 *   2. semaine allégée en cours → allégée ;
 *   3. 5 jours d'entraînement d'affilée (la veille comprise) → repos conseillé ;
 *   4. lecture croisée au niveau « adaptation » → allégée ;
 *   5. la moitié des exercices reculent ensemble → semaine allégée proposée ;
 *   6. sinon → normale : ce que fera chaque exercice est annoncé, rien d'autre.
 * Un conseil ne change jamais la séance sans l’accord de la personne.
 *
 * Pourquoi un allègement plutôt qu'un arrêt complet : une semaine sans entraînement au
 * milieu d'un cycle ne fait pas gagner de muscle et coûte un peu de force (Coleman et al.
 * 2024) ; pourquoi des signes plutôt qu'un calendrier : sans fatigue, rien à faire passer.
 *
 * Pur, déterministe (`now` en paramètre), aucune I/O.
 */
import { shiftLocalDay } from './coach.domain.js';
import { localDay } from './wellness.domain.js';
import { deloadReason, type DeloadState } from './deload.domain.js';
import type { ExerciseVerdict } from './exercise-decision.domain.js';
import type { AdaptationChoix } from './coach-text.domain.js';

export const DAY_RULES = {
  /** Jours d'entraînement d'affilée (hier compris) avant de conseiller un repos. */
  restAfterDays: 5,
} as const;

// ─── Décision du jour ────────────────────────────────────────────────────────

export type DayVerdict = 'faite' | 'repos' | 'allegee' | 'normale';

export interface DayInput {
  now: Date;
  /** Séances terminées. */
  sessions: ReadonlyArray<{ startedAt: string }>;
  deload: DeloadState;
  /** Lecture croisée (coach.domain), null si indisponible. */
  coach: {
    niveau: string;
    titre: string;
    options: ReadonlyArray<{ choix: AdaptationChoix; libelle: string }>;
  } | null;
  /** Décision de chaque exercice de la séance prévue. */
  exercises: ReadonlyArray<ExerciseVerdict>;
}

export interface DayDecision {
  verdict: DayVerdict;
  titre: string;
  texte: string;
  /** Adaptation à appliquer à toute la séance si la personne suit le conseil. */
  choix: AdaptationChoix;
  /** Un repos ou un allègement est conseillé : la séance normale reste proposée. */
  conseil: boolean;
  /** Suivre le conseil lance la semaine allégée (7 jours), pas une seule séance. */
  semaine: boolean;
}

/** Jours d'entraînement d'affilée qui finissent hier. */
export function trainingDaysInARow(
  sessions: ReadonlyArray<{ startedAt: string }>,
  now: Date,
): number {
  const days = new Set(sessions.map((s) => localDay(new Date(s.startedAt))));
  const today = localDay(now);
  let n = 0;
  while (days.has(shiftLocalDay(today, -(n + 1)))) n++;
  return n;
}

const PLAN_LABELS: ReadonlyArray<readonly [ExerciseVerdict, (n: number) => string]> = [
  ['monter', (n) => `${n} exercice${n > 1 ? 's' : ''} en progression`],
  ['garder', (n) => `${n} à consolider`],
  ['changer', (n) => `${n} à relancer autrement`],
  ['alleger', (n) => `${n} plus léger${n > 1 ? 's' : ''}`],
  ['reprendre', (n) => `${n} en reprise`],
  ['demarrer', (n) => `${n} à découvrir`],
];

/** « 3 exercices en progression, 1 à consolider » ; vide sans exercice. */
export function dayPlanSummary(exercises: ReadonlyArray<ExerciseVerdict>): string {
  const parts = PLAN_LABELS.flatMap(([v, label]) => {
    const n = exercises.filter((x) => x === v).length;
    // Le nombre ne finit jamais une ligne sans le mot qu'il compte.
    return n ? [label(n).replace(' ', '\u00a0')] : [];
  });
  return parts.join(', ');
}

export function decideDay(input: DayInput): DayDecision {
  return { semaine: false, ...decide(input) };
}

function decide(input: DayInput): Omit<DayDecision, 'semaine'> & { semaine?: boolean } {
  const { now, coach, deload } = input;
  const today = localDay(now);
  if (input.sessions.some((s) => localDay(new Date(s.startedAt)) === today))
    return {
      verdict: 'faite',
      titre: 'Séance faite aujourd’hui',
      texte: 'Place à la récupération : la suite est prête pour ta prochaine séance.',
      choix: 'normal',
      conseil: false,
    };
  if (deload.active)
    return {
      verdict: 'allegee',
      titre: 'Séance allégée',
      texte: `Semaine allégée : mêmes charges, un tiers à la moitié des séries en moins, encore ${deload.daysLeft} jour${deload.daysLeft > 1 ? 's' : ''}.`,
      choix: 'moins_de_series',
      conseil: false,
    };
  const row = trainingDaysInARow(input.sessions, now);
  if (row >= DAY_RULES.restAfterDays)
    return {
      verdict: 'repos',
      titre: 'Repos conseillé',
      texte: `${row} jours d’entraînement d’affilée : un jour de pause, et tu repars plus frais.`,
      choix: 'normal',
      conseil: true,
    };
  const option = coach?.options.find((o) => o.choix !== 'normal');
  if (coach?.niveau === 'adaptation' && option) {
    // Rien que des exercices jamais faits : aucune charge à garder ni à baisser.
    const allNew =
      input.exercises.length > 0 && input.exercises.every((verdict) => verdict === 'demarrer');
    const what = allNew
      ? 'des charges légères, le temps de trouver tes repères'
      : `${option.libelle.charAt(0).toLowerCase()}${option.libelle.slice(1)}`;
    return {
      verdict: 'allegee',
      titre: 'Séance allégée conseillée',
      texte: `${coach.titre}. Aujourd’hui : ${what}.`,
      choix: option.choix,
      conseil: true,
    };
  }
  if (deload.offer && deload.fatigue)
    return {
      verdict: 'allegee',
      titre: 'Semaine allégée conseillée',
      texte: `${deloadReason(deload)} : 7 jours avec moins de séries laissent passer la fatigue.`,
      choix: 'moins_de_series',
      conseil: true,
      semaine: true,
    };
  const plan = dayPlanSummary(input.exercises);
  return {
    verdict: 'normale',
    titre: 'Séance normale',
    texte: plan ? `Au programme : ${plan}.` : 'Suis ta séance comme prévu.',
    choix: 'normal',
    conseil: false,
  };
}
