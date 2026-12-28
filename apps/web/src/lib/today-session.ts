/**
 * Séance à proposer, la même partout (accueil, Séances, raccourcis, rappel, échauffement) :
 *  - programme suivi : celle prévue aujourd'hui, sinon (repos, déjà faite) la prochaine ;
 *  - pas de programme : la suivante de la rotation des modèles.
 * Programme publié : ses exercices et ses charges (program-sessions). Jour d'un découpage sans
 * modèle : la séance que l'app composerait (split-sessions). Rien n'est écrit avant qu'elle
 * démarre. À la demande.
 */
import type { ProgramStamp, StoragePort } from '@kinetic/core';
import { programSessions } from './program-sessions';
import { loadProgramWeek, mondayOf, nextPlanned, templateFor } from './program-week';
import { buildTrainingSnapshot } from './training/next-session';
import { loadSessions, loadTemplates } from './training/storage';
import type { SessionPlan } from './training/types';

export interface DaySession {
  session: SessionPlan;
  /** Vide : aujourd'hui ; sinon « demain », « vendredi ». */
  when: string;
}

const compose = async (storage: StoragePort, name: string): Promise<SessionPlan | null> =>
  (await import('./split-sessions')).composeSession(storage, name);

/** Midi, le lundi de la semaine prochaine. */
function nextMonday(now: Date): Date {
  const m = mondayOf(now);
  return new Date(m.getFullYear(), m.getMonth(), m.getDate() + 7, 12);
}

/** Séance du programme suivi ; null : pas de programme. */
export async function programSession(
  storage: StoragePort,
  now: Date = new Date(),
): Promise<DaySession | null> {
  const week = await loadProgramWeek(storage, now);
  const next = week && nextPlanned(week);
  if (!next) return null;
  const session =
    week.href === '/programs'
      ? (await programSessions(storage, next.nextWeek ? nextMonday(now) : now))[next.index]
      : (templateFor(next.name, await loadTemplates(storage)) ??
        (await compose(storage, next.name)));
  return session ? { session, when: next.when } : null;
}

/**
 * Séance du programme refaite (« Reprendre la dernière séance », « Refaire ») : la même, à ses
 * charges d'aujourd'hui. Null : programme arrêté, ou changé depuis.
 */
export async function programSessionAgain(
  storage: StoragePort,
  { id, session }: ProgramStamp,
  now: Date = new Date(),
): Promise<SessionPlan | null> {
  if ((await loadProgramWeek(storage, now))?.href !== '/programs') return null;
  const again = (await programSessions(storage, now))[session];
  return again?.program?.id === id ? again : null;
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

/**
 * Séance choisie sur une autre page (accueil, Programmes, raccourci, « S'échauffer ») : celle
 * qu'elle montrait, avec les charges du programme si elle en vient.
 */
export async function sessionById(
  storage: StoragePort,
  id: string,
  now: Date = new Date(),
): Promise<SessionPlan | null> {
  const next = (await programSession(storage, now).catch(() => null))?.session;
  // Même séance deux fois dans la semaine (Starting Strength) : la première faite, c'est l'autre.
  const week = next?.program ? (await programSessions(storage, now)).reverse() : [];
  const known = [...(next ? [next] : []), ...week, ...(await loadTemplates(storage))];
  return known.find((s) => s.id === id) ?? (await compose(storage, id));
}
