/**
 * Coach transversal côté app : lit les données du jour (check-ins, santé, pesées, journaux
 * alimentaires) et calcule la synthèse (buildCoach, lot à la demande « core-coach »).
 * Chargé par import() depuis Séances (carte « Adapter la séance ? ») et par le composant
 * components/coach-card (ligne de l'accueil, carte « Lecture croisée » de Récupération) :
 * ni le moteur ni ses textes ne sont dans le JS de démarrage ni dans le lot d'une page.
 */
import {
  STORAGE_KEYS,
  buildCoach,
  coachDayLevel,
  decideDay,
  decideExercise,
  deloadState,
  fatigueSigns,
  isPlateauDismissed,
  parseDeloadStored,
  coachOutcomes,
  dayIntake,
  unloggableDates,
  withUnloggable,
  estimateMaintenance,
  exerciseMeasure,
  localDay,
  nutritionRange,
  recordCoachDay,
  sessionTypeMap,
  shiftLocalDay,
  weightPoints,
  type CoachNiveau,
  type CoachOutcomeReport,
  type CoachSession,
  type CoachWhy,
  type DayDecision,
  type PlateauDismissals,
  type StoragePort,
  type Synthese,
} from '@kinetic/core';
import { exerciseContexts, readCoachGoalKey, templateContexts } from './exercise-contexts';
import { buildTrainingSnapshot } from './training/next-session';
import { loadExercises, loadSessions, loadTemplates } from './training/storage';

export {
  adaptPlan,
  adaptSetCount,
  coachCourt,
  coachFamilles,
  coachOnHome,
  coachOutcomeLines,
  coachOutcomeVerdict,
  coachWhy,
  headSetOf,
} from '@kinetic/core';

/** Jours de journaux lus : 14 pour le déficit, 30 pour la maintenance estimée. */
const NUTRITION_DAYS = 30;

/** Historique d'avant la v9.36 (localStorage de cet appareil), relu une fois puis retiré. */
function legacyHistory(): unknown {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.COACH_HISTORY) ?? 'null');
  } catch {
    return null;
  }
}

function forgetLegacyHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.COACH_HISTORY);
  } catch {
    /* mode privé : rien à retirer */
  }
}

/**
 * Synthèse du jour. `sessions` : séances terminées (séance en cours exclue) avec leur type ;
 * `names` : noms affichés des exercices. Le niveau du jour est gardé dans COACH_HISTORY
 * (StoragePort, synchronisé : persistance sur 14 jours vue de tous les appareils), écrit
 * seulement s'il change. Démo active : ses jours santé sont lus, rien n'est gardé.
 */
export async function readCoach(
  storage: StoragePort,
  now: Date,
  sessions: CoachSession[],
  names: Record<string, string>,
): Promise<Synthese> {
  const K = STORAGE_KEYS;
  const today = localDay(now);
  const days = Array.from({ length: NUTRITION_DAYS }, (_, i) => shiftLocalDay(today, -(i + 1)));
  const [checkIns, healthDays, rawWeights, stored, demo, unloggable, ...logs] = await Promise.all([
    storage.get<unknown>(K.WELLNESS_CHECKINS),
    storage.get<unknown>(K.HEALTH_DAYS),
    storage.get<unknown>(K.BODYWEIGHT_ENTRIES),
    storage.get<unknown>(K.COACH_HISTORY),
    storage.get<unknown>(K.DEMO_MANIFEST),
    storage.get<unknown>(K.NUTRITION_UNLOGGABLE),
    ...days.map((d) => storage.get<unknown>(K.NUTRITION_LOG(d))),
  ]);
  // Jours « impossibles à noter » : hors déficit, protéines et maintenance.
  const intakes = withUnloggable(
    days.map((d, i) => dayIntake(d, logs[i])),
    unloggableDates(unloggable),
  );
  const points = weightPoints(rawWeights);
  // Source de la pesée (Santé, Health Connect, Garmin) : mesure ; sinon saisie (déclaration).
  const sources = new Map<string, string>();
  for (const w of Array.isArray(rawWeights) ? rawWeights : []) {
    const e = w as { date?: unknown; source?: unknown } | null;
    if (typeof e?.date === 'string' && typeof e.source === 'string')
      sources.set(e.date.slice(0, 10), e.source);
  }
  const m = estimateMaintenance({
    intakes,
    weights: points,
    range: nutritionRange(NUTRITION_DAYS, today, null),
    today,
  });
  const isDemo = Array.isArray(demo);
  const legacy = stored === null ? legacyHistory() : null;
  const history = stored ?? legacy;
  const synthese = buildCoach({
    now,
    sessions,
    checkIns,
    healthDays,
    weights: points.map((p) => ({ ...p, source: sources.get(p.date) })),
    intakes,
    maintenanceKcal: m.ok && m.plausible ? m.maintenanceKcal : null,
    history,
    exerciseNames: names,
    demo: isDemo,
  });
  if (!isDemo && (legacy !== null || coachDayLevel(history, today) !== synthese.niveau)) {
    try {
      const next = recordCoachDay(history, today, synthese.niveau, undefined, now.toISOString());
      await storage.set(K.COACH_HISTORY, next);
      if (legacy !== null) forgetLegacyHistory();
    } catch (err) {
      console.warn('[coach] niveau du jour non gardé :', err);
    }
  }
  return synthese;
}

/**
 * Synthèse du jour hors de Séances (accueil, Récupération) : séances terminées, types de
 * séance et noms d'exercices relus ici, exactement comme Séances les passe au coach.
 */
export async function readCoachToday(storage: StoragePort, now: Date): Promise<Synthese> {
  const [sessions, templates, exercises] = await Promise.all([
    loadSessions(storage),
    loadTemplates(storage),
    loadExercises(storage),
  ]);
  // Séances enregistrées (la séance en cours a sa propre clé, hors de cette liste).
  const past = [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const types = sessionTypeMap(past, templates);
  const names = Object.fromEntries(exercises.map((e) => [e.id, e.name]));
  return readCoach(
    storage,
    now,
    past.map((s) => ({
      sessionId: s.id,
      startedAt: s.startedAt,
      typeKey: types.get(s.id)?.key,
      lightened: s.lightened,
      entries: s.entries,
    })),
    names,
  );
}

/**
 * Coach du jour (day-decision.domain) : séance normale, allégée ou repos, et ce que feront
 * les exercices de la prochaine séance. Mêmes décisions par exercice que Séances. Null sans
 * séance prévue ou sans historique (première séance : rien à conseiller). `templateId` : la
 * séance affichée (modèle, ou nom d'une séance du programme qui n'en a pas encore) ; sinon la
 * prochaine de la rotation.
 */
export async function readDay(
  storage: StoragePort,
  now: Date,
  coach: Synthese,
  templateId?: string,
): Promise<DayDecision | null> {
  const [sessions, templates, exercises, rawCaps, dismissed] = await Promise.all([
    loadSessions(storage),
    loadTemplates(storage),
    loadExercises(storage),
    storage.get<Record<string, number>>(STORAGE_KEYS.LOAD_CAPS),
    storage.get<PlateauDismissals>(STORAGE_KEYS.PLATEAU_DISMISSED),
  ]);
  const past = sessions
    .filter((s) => !!s.endedAt)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const id = templateId || buildTrainingSnapshot(past, templates, now).next?.templateId;
  if (!id || past.length === 0) return null;
  const template =
    templates.find((t) => t.id === id) ??
    (await (await import('./split-sessions')).composeSession(storage, id));
  if (!template) return null;
  const goal = readCoachGoalKey();
  const ms = now.getTime();
  const contexts = exerciseContexts(past, exercises, templates, goal);
  const byId = new Map(exercises.map((e) => [e.id, e]));
  return decideDay({
    now,
    sessions: past,
    deload: deloadState({
      sessions: past,
      stored: readStoredDeload(),
      now: ms,
      signs: fatigueSigns(
        [...contexts.values()].map((c) => c.lastSessions),
        ms,
      ),
    }),
    coach,
    exercises: templateContexts(template, past, exercises, templates, goal)
      .filter((x) => exerciseMeasure(byId.get(x.exerciseId) ?? { id: x.exerciseId }) === 'reps')
      .map(
        ({ exerciseId, ctx }) =>
          decideExercise(
            { ...ctx, now: ms, maxKg: Number(rawCaps?.[exerciseId]) || undefined },
            { plateauMuted: isPlateauDismissed(dismissed ?? {}, exerciseId, ms) },
          ).verdict,
      ),
  });
}

function readStoredDeload() {
  try {
    return parseDeloadStored(JSON.parse(localStorage.getItem(STORAGE_KEYS.DELOAD_WEEK) ?? 'null'));
  } catch {
    return {};
  }
}

/**
 * Bilan des conseils du coach (90 jours) : niveaux gardés par jour, adaptation choisie dans
 * chaque séance, check-in du lendemain. Rien de nouveau n'est collecté.
 */
export async function readCoachOutcomes(
  storage: StoragePort,
  now: Date,
): Promise<CoachOutcomeReport> {
  const [sessions, history, checkIns] = await Promise.all([
    loadSessions(storage),
    storage.get<unknown>(STORAGE_KEYS.COACH_HISTORY),
    storage.get<unknown>(STORAGE_KEYS.WELLNESS_CHECKINS),
  ]);
  return coachOutcomes({
    now,
    history,
    checkIns,
    sessions: sessions
      .filter((s) => !!s.endedAt)
      .map((s) => ({ startedAt: s.startedAt, adapted: s.adapted ?? null, entries: s.entries })),
  });
}

/** Pastille discrète du niveau (jamais de rouge : rien d'alarmiste). */
export const LEVEL_DOT: Readonly<Record<CoachNiveau, string>> = {
  stable: 'bg-kinetic-teal',
  observation: 'bg-gray-400',
  piste: 'bg-kinetic-gold',
  adaptation: 'bg-kinetic-gold',
  contradiction: 'bg-gray-400',
  insuffisant: 'bg-gray-500',
};

export interface WhyRow {
  k: string;
  /** Classe complète (Tailwind ne voit pas les classes composées). */
  c: string;
  t: string;
}

const BOX = 'bg-kinetic-elevated px-3.5';
/** Titre visible de la feuille (son nom accessible : aria-label du dialogue). */
const WHY_TITLE = 'Pourquoi ?';

/**
 * Feuille « Pourquoi ? » en lignes (gabarit commun à Séances, l'accueil et Récupération :
 * une seule boucle x-for, pour garder les gabarits légers). Chaque constat est un bloc.
 */
export function whyRows(w: CoachWhy): WhyRow[] {
  const rows: WhyRow[] = [
    { k: 'h', c: 'text-center font-display text-xl font-bold text-white', t: WHY_TITLE },
    { k: 't', c: 'mt-3 text-sm font-semibold text-white', t: w.titre },
  ];
  for (const it of w.items) {
    const lines = [
      { c: `${BOX} mt-2 rounded-t-xl pt-3 text-xs font-semibold text-kinetic-gold`, t: it.titre },
      { c: `${BOX} py-1 text-sm text-white`, t: it.texte },
      { c: `${BOX} pb-1 text-xs font-semibold text-gray-400`, t: it.tags },
      ...it.lignes.map((t) => ({ c: `${BOX} text-xs text-gray-400`, t })),
    ];
    lines[lines.length - 1]!.c += ' rounded-b-xl pb-3';
    lines.forEach((l, i) => rows.push({ k: `${it.key}:${i}`, ...l }));
  }
  for (const g of w.sections) {
    rows.push({ k: `s:${g.titre}`, c: 'mt-4 text-xs font-semibold text-white', t: g.titre });
    g.lignes.forEach((t, i) =>
      rows.push({ k: `s:${g.titre}:${i}`, c: 'mt-1 text-xs text-gray-400', t }),
    );
  }
  rows.push({ k: 'f', c: 'mt-4 text-xs text-gray-500', t: w.footer });
  return rows;
}
