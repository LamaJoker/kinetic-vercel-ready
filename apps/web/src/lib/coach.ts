/**
 * Coach transversal côté app : lit les données du jour (check-ins, santé, pesées, journaux
 * alimentaires) et calcule la synthèse (buildCoach, lot à la demande « core-coach »).
 * Chargé par import() depuis la page Séances (carte « Adapter la séance ? ») : ni le
 * moteur ni ses textes ne sont dans le JS de démarrage ni dans le lot de la page.
 */
import {
  STORAGE_KEYS,
  buildCoach,
  dayIntake,
  estimateMaintenance,
  localDay,
  nutritionRange,
  recordCoachDay,
  shiftLocalDay,
  weightPoints,
  type CoachSession,
  type StoragePort,
  type Synthese,
} from '@kinetic/core';

export { adaptPlan, adaptSetCount, coachWhy, headSetOf } from '@kinetic/core';

/** Jours de journaux lus : 14 pour le déficit, 30 pour la maintenance estimée. */
const NUTRITION_DAYS = 30;

function readHistory(): unknown {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.COACH_HISTORY) ?? 'null');
  } catch {
    return null;
  }
}

/**
 * Synthèse du jour. `sessions` : séances terminées (séance en cours exclue) avec leur type ;
 * `names` : noms affichés des exercices. Le niveau du jour est gardé sur l'appareil
 * (persistance sur 14 jours, jamais synchronisé).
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
  const [checkIns, healthDays, rawWeights, ...logs] = await Promise.all([
    storage.get<unknown>(K.WELLNESS_CHECKINS),
    storage.get<unknown>(K.HEALTH_DAYS),
    storage.get<unknown>(K.BODYWEIGHT_ENTRIES),
    ...days.map((d) => storage.get<unknown>(K.NUTRITION_LOG(d))),
  ]);
  const intakes = days.map((d, i) => dayIntake(d, logs[i]));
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
  const history = readHistory();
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
  });
  try {
    localStorage.setItem(
      K.COACH_HISTORY,
      JSON.stringify(recordCoachDay(history, today, synthese.niveau)),
    );
  } catch {
    /* mode privé : la persistance repart de zéro */
  }
  return synthese;
}
