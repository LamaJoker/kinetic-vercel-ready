/**
 * Inclinometer — angles d'un segment du corps lus avec l'accéléromètre du téléphone
 * (Récup › Mobilité › tests « angle du tibia » et « bras levé »).
 *
 * Le téléphone est posé à plat sur le segment, son bord long (axe y de l'appareil) dans
 * l'axe du segment. Au repos, l'accéléromètre ne mesure que la gravité : l'angle entre
 * l'axe y et la verticale en découle. On ne garde une valeur que lorsqu'elle est stable
 * (téléphone immobile), comme on lit un inclinomètre.
 *
 * Indépendant du signe des axes, qui diffère entre Android et iOS : « tibia » prend la
 * valeur absolue (0° à 90°), « bras » prend le sens de l'axe y relevé bras le long du
 * corps (0° à 180°).
 *
 * Pur — aucune dépendance, aucun I/O.
 */

export interface GravityVector {
  x: number;
  y: number;
  z: number;
}

/** Mesure horodatée (ms) d'un angle en degrés. */
export interface AngleSample {
  t: number;
  deg: number;
}

const G = 9.80665;
const DEG = 180 / Math.PI;

const finite = (g: GravityVector | null | undefined): g is GravityVector =>
  !!g && Number.isFinite(g.x) && Number.isFinite(g.y) && Number.isFinite(g.z);

/**
 * Norme du vecteur si le téléphone est à peu près immobile (entre 0,75 g et 1,25 g),
 * sinon null : un mouvement brusque fausserait l'angle.
 */
function restingNorm(g: GravityVector): number | null {
  const n = Math.hypot(g.x, g.y, g.z);
  return n >= 0.75 * G && n <= 1.25 * G ? n : null;
}

const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));

/** Angle (°) entre le bord long du téléphone et la verticale, de 0° (vertical) à 90° (à plat). */
export function tiltFromVerticalDeg(g: GravityVector | null | undefined): number | null {
  if (!finite(g)) return null;
  const n = restingNorm(g);
  if (n === null) return null;
  return Math.acos(clamp1(Math.abs(g.y) / n)) * DEG;
}

/**
 * Sens de l'axe y quand le segment pend à la verticale (bras le long du corps) : +1 ou −1,
 * ou null si le téléphone n'est pas assez vertical (moins de ~35° d'écart) ou bouge.
 */
export function hangingAxisSign(g: GravityVector | null | undefined): 1 | -1 | null {
  if (!finite(g)) return null;
  const n = restingNorm(g);
  if (n === null || Math.abs(g.y) / n < 0.82) return null;
  return g.y > 0 ? 1 : -1;
}

/** Élévation (°) du segment depuis la position pendante : 0° en bas, 90° à l'horizontale, 180° en haut. */
export function elevationDeg(g: GravityVector | null | undefined, sign: 1 | -1): number | null {
  if (!finite(g)) return null;
  const n = restingNorm(g);
  if (n === null) return null;
  return Math.acos(clamp1((sign * g.y) / n)) * DEG;
}

export interface SteadyOptions {
  /** Durée pendant laquelle l'angle doit rester stable (ms). */
  holdMs?: number;
  /** Variation maximale tolérée pendant cette durée (°). */
  tolDeg?: number;
  /** Angle minimal pour accepter la valeur (évite de lire la position de départ). */
  minDeg?: number;
}

/**
 * Angle retenu une fois stable : toutes les mesures des `holdMs` dernières ms restent dans
 * `tolDeg`, et couvrent bien cette durée. Renvoie la moyenne arrondi au degré, sinon null.
 */
export function steadyAngle(
  samples: readonly AngleSample[],
  now: number,
  { holdMs = 1500, tolDeg = 2, minDeg = 0 }: SteadyOptions = {},
): number | null {
  const from = now - holdMs;
  const win = samples.filter((s) => s.t >= from && s.t <= now && Number.isFinite(s.deg));
  if (win.length < 3) return null;
  // La fenêtre doit commencer près de son début (pas de trou au départ).
  if (win[0]!.t - from > holdMs * 0.25) return null;
  const degs = win.map((s) => s.deg);
  if (Math.max(...degs) - Math.min(...degs) > tolDeg) return null;
  const mean = degs.reduce((a, b) => a + b, 0) / degs.length;
  return mean >= minDeg ? Math.round(mean) : null;
}

/** Garde seulement les mesures récentes (fenêtre glissante). */
export function trimSamples(
  samples: readonly AngleSample[],
  now: number,
  keepMs = 3000,
): AngleSample[] {
  return samples.filter((s) => s.t >= now - keepMs);
}
