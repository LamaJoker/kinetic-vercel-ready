/**
 * Séance du jour hors de l'accueil (raccourcis, page Séances) : celle du programme suivi,
 * sinon la suivante de la rotation. Même choix que la carte de l'accueil. À la demande.
 */
import type { StoragePort } from '@kinetic/core';
import { loadProgramWeek, templateForToday } from './program-week';
import { buildTrainingSnapshot } from './training/next-session';
import { loadSessions, loadTemplates } from './training/storage';

export async function todayTemplateId(storage: StoragePort): Promise<string | null> {
  const [sessions, templates] = await Promise.all([loadSessions(storage), loadTemplates(storage)]);
  try {
    const week = await loadProgramWeek(storage);
    if (week?.plan.today) {
      const t = templateForToday(week, templates);
      if (t) return t.id;
    }
  } catch {
    /* programme illisible : séance de la rotation */
  }
  return buildTrainingSnapshot(sessions, templates).next?.templateId ?? null;
}
