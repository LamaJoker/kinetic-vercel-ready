/**
 * Séance à proposer, la même partout (accueil, Séances, raccourcis, rappel, échauffement) :
 *  - programme suivi : celle prévue aujourd'hui, sinon (repos, déjà faite) la prochaine ;
 *  - pas de programme : la suivante de la rotation des modèles.
 * Jour d'un découpage sans modèle : la séance que l'app composerait (split-sessions). Rien n'est
 * écrit avant qu'elle démarre. À la demande.
 */
import type { StoragePort } from '@kinetic/core';
import { loadProgramWeek, nextPlanned, templateFor } from './program-week';
import { buildTrainingSnapshot } from './training/next-session';
import { loadSessions, loadTemplates } from './training/storage';
import type { WorkoutTemplate } from './training/types';

export interface DaySession {
  /** Modèle, ou séance composée (son identifiant est alors son nom). */
  session: WorkoutTemplate;
  /** Vide : aujourd'hui ; sinon « demain », « vendredi ». */
  when: string;
}

/** Séance du programme suivi ; null : pas de programme, ou aucun modèle ne porte son nom. */
export async function programSession(
  storage: StoragePort,
  now: Date = new Date(),
): Promise<DaySession | null> {
  const week = await loadProgramWeek(storage, now);
  const next = week && nextPlanned(week);
  if (!next) return null;
  const session =
    templateFor(next.name, await loadTemplates(storage)) ??
    (week.href === '/program'
      ? await (await import('./split-sessions')).composeSession(storage, next.name)
      : null);
  return session && { session, when: next.when };
}

export async function todaySession(
  storage: StoragePort,
  now: Date = new Date(),
): Promise<DaySession | null> {
  const planned = await programSession(storage, now).catch(() => null); // programme illisible
  if (planned) return planned;
  const [sessions, templates] = await Promise.all([loadSessions(storage), loadTemplates(storage)]);
  const { next } = buildTrainingSnapshot(sessions, templates, now);
  const session = templates.find((t) => t.id === next?.templateId);
  return session ? { session, when: '' } : null;
}
