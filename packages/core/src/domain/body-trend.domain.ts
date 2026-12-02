/**
 * Tendance du poids corporel — partagée par la page Poids (badge « kg/sem ») et
 * l'historique nutrition (courbe lissée, maintenance estimée).
 *
 * - `weightTrend` : moyenne mobile exponentielle pondérée par l'écart en jours entre
 *   deux pesées (façon « Hacker's Diet »).
 * - `weightSlopePerDay` : pente des moindres carrés (kg par jour).
 * - `recentWeeklyTrend` : pente × 7 sur les pesées des N derniers jours locaux, seulement
 *   si elles suffisent (au moins 3 pesées couvrant au moins 4 jours).
 *
 * Pur — aucune I/O. Dates : jours locaux « AAAA-MM-JJ ». Rangé avec la composition
 * corporelle (lot à la demande) ; nutrition-history le réexporte.
 */

export interface WeightPoint {
  date: string;
  weight: number;
}

export interface TrendPoint extends WeightPoint {
  /** Poids lissé à cette date. */
  trend: number;
}

const DAY_MS = 86_400_000;

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/**
 * Tendance lissée : moyenne mobile exponentielle (10 % par jour), le poids d'une pesée
 * croît avec le nombre de jours écoulés depuis la précédente (1 − 0,9^jours).
 */
export function weightTrend(points: readonly WeightPoint[], alphaPerDay = 0.1): TrendPoint[] {
  const out: TrendPoint[] = [];
  let prev: TrendPoint | null = null;
  for (const p of points) {
    let trend = p.weight;
    if (prev) {
      const gap = Math.max(1, dayNumber(p.date) - dayNumber(prev.date));
      const a = 1 - (1 - alphaPerDay) ** gap;
      trend = prev.trend + a * (p.weight - prev.trend);
    }
    prev = { ...p, trend: Math.round(trend * 100) / 100 };
    out.push(prev);
  }
  return out;
}

/** Pente (kg par jour) de la droite des moindres carrés, null sans deux dates distinctes. */
export function weightSlopePerDay(points: readonly WeightPoint[]): number | null {
  if (points.length < 2) return null;
  const x0 = dayNumber(points[0]!.date);
  const xs = points.map((p) => dayNumber(p.date) - x0);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = points.reduce((a, p) => a + p.weight, 0) / points.length;
  let num = 0;
  let den = 0;
  points.forEach((p, i) => {
    num += (xs[i]! - mx) * (p.weight - my);
    den += (xs[i]! - mx) ** 2;
  });
  return den > 0 ? num / den : null;
}

/** Seuils du badge de tendance : pesées minimum et jours couverts minimum. */
export const WEEKLY_TREND_RULES = { windowDays: 14, minWeighIns: 3, minSpanDays: 4 } as const;

/**
 * Variation de poids en kg par semaine sur les pesées des `windowDays` derniers jours
 * locaux (aujourd'hui compris) : pente des moindres carrés × 7. `null` s'il y a moins de
 * 3 pesées ou si elles couvrent moins de 4 jours (77 puis 78 le lendemain : pas de « +7 kg/sem »).
 */
export function recentWeeklyTrend(
  points: readonly WeightPoint[],
  today: string,
  windowDays: number = WEEKLY_TREND_RULES.windowDays,
): number | null {
  const end = dayNumber(today);
  const recent = points
    .filter((p) => {
      const n = dayNumber(p.date);
      return Number.isFinite(p.weight) && p.weight > 0 && n <= end && n > end - windowDays;
    })
    .sort((a, b) => dayNumber(a.date) - dayNumber(b.date));
  if (recent.length < WEEKLY_TREND_RULES.minWeighIns) return null;
  const span = dayNumber(recent.at(-1)!.date) - dayNumber(recent[0]!.date) + 1;
  if (span < WEEKLY_TREND_RULES.minSpanDays) return null;
  const slope = weightSlopePerDay(recent);
  return slope === null ? null : slope * 7;
}
