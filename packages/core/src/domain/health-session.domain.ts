/**
 * Mesures de la montre sur une séance (Apple Santé via Raccourcis, HEALTH_SESSION_METRICS) :
 * lecture bornée et libellés de l'historique des séances.
 *
 * Petit module rangé avec l'historique des séances (LAZY_CORE_COMPANIONS, vite.config.ts) :
 * Séances n'a pas à charger tout l'import Santé pour afficher une ligne. Les bornes sont
 * les mêmes que HEALTH_LIMITS.sessionKcal / sessionHr (health-import.domain, test d'égalité).
 */
import { frNumber } from './fr-format.domain.js';

/** Énergie active et FC moyenne acceptées pour une séance. */
export const HEALTH_SESSION_LIMITS = {
  kcal: { min: 0, max: 3000 },
  hr: { min: 30, max: 230 },
} as const;

/** Mesures affichables d'une séance (null : non mesuré). */
export interface WatchMetric {
  kcal: number | null;
  hrAvg: number | null;
}

/**
 * HEALTH_SESSION_METRICS[id] lu tel quel (donnée synchronisée : rien n'est fiable). Seuls
 * des nombres bornés sortent ; rien d'utilisable → null. Avec `startedAt` (début actuel de
 * la séance) : une mesure prise sur un autre créneau (séance déplacée depuis l'import, plus
 * d'une minute d'écart) n'est plus montrée ; une mesure sans `start` (d'avant) reste.
 */
export function healthSessionMetric(raw: unknown, startedAt?: string): WatchMetric | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as { kcal?: unknown; hrAvg?: unknown; start?: unknown };
  if (startedAt !== undefined && r.start !== undefined) {
    const diff =
      typeof r.start === 'string' ? Math.abs(Date.parse(r.start) - Date.parse(startedAt)) : NaN;
    if (!(diff <= 60_000)) return null;
  }
  const pick = (v: unknown, b: { min: number; max: number }): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v > b.min && v <= b.max ? Math.round(v) : null;
  const kcal = pick(r.kcal, HEALTH_SESSION_LIMITS.kcal);
  const hrAvg = pick(r.hrAvg, HEALTH_SESSION_LIMITS.hr);
  return kcal === null && hrAvg === null ? null : { kcal, hrAvg };
}

/** « Montre : 312 kcal · FC moy. 128 » (vide sans mesure). */
export function watchMetricLabel(m: WatchMetric | null): string {
  if (!m) return '';
  const parts = [
    m.kcal !== null ? `${frNumber(m.kcal)} kcal` : '',
    m.hrAvg !== null ? `FC moy. ${m.hrAvg}` : '',
  ];
  return `Montre : ${parts.filter((p) => p !== '').join(' · ')}`;
}

/** Calories de la ligne résumé : mesure de la montre, sinon l'estimation « ~280 kcal ». */
export function sessionKcalLabel(
  estimate: number | null | undefined,
  m: WatchMetric | null,
): string {
  if (m && m.kcal !== null) return `${frNumber(m.kcal)} kcal`;
  return estimate ? `~${frNumber(estimate)} kcal` : '';
}
