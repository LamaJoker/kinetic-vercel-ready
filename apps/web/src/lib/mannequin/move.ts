/** Mouvement : quelques poses clés, et la pose exacte à chaque instant entre elles. */
import type { Limb, Pose, Vec } from './pose';

/** Pose clé de moves.json. Un champ absent garde la valeur de la pose clé précédente. */
export interface Key {
  /** Bassin : x, y, z. */
  p?: number[];
  /** Bassin : tourné, penché en avant, penché sur le côté. */
  r?: number[];
  /** Buste : penché en avant, sur le côté, tourné. */
  c?: number[];
  /** Tête : penchée en avant, tournée. */
  h?: number[];
  /** Épaules haussées, avancées ; poignets fléchis ; objet tourné dans la main. */
  e?: number[];
  /** Bras et jambes gauches, puis droits s'ils diffèrent : 7 nombres appuyés, 6 libres (Limb). */
  a?: number[];
  A?: number[];
  l?: number[];
  L?: number[];
}

/** Mouvement tel qu'écrit dans moves.json : complet, ou « comme » un autre à quelques champs près. */
export type Entry = Move | (Partial<Move> & { like: string });
/** Tous les mouvements, complets. */
export function unfold(entries: Record<string, Entry>): Record<string, Move> {
  const out = entries as Record<string, Move>;
  for (const [id, e] of Object.entries(entries))
    if ('like' in e) out[id] = { ...out[e.like]!, ...e };
  return out;
}

export interface Move {
  k: Key[];
  /** Matériel : numéros dans la liste des pièces, commune à tous les mouvements. */
  g?: number[];
  /** Angle de vue (degrés autour du corps ; 0 de face, 90 de profil). */
  v?: number;
  /** Hauteur de vue, en degrés au-dessus de l'horizon. */
  u?: number;
  /** Durée de l'aller, du retour, et maintien à l'arrivée, en dixièmes de seconde. */
  s?: [number, number, number?];
  /** 1 : boucle ; 2 : boucle dont la seconde moitié est le reflet de la première. */
  c?: 1 | 2;
  /** Mains : 1 ouvertes, 2 posées à plat. */
  m?: 1 | 2;
  /** 1 : l'appui des mains est donné dans le repère du buste. */
  f?: 1;
  /** Muscles à colorer, par leur numéro : principaux, puis secondaires. */
  w: [number[], number[]];
  /** Un seul côté travaille, donc seul en couleur : 1 le gauche, 2 le droit. */
  o?: 1 | 2;
  /** Instant le plus parlant, pour une image fixe : 0 le départ, 1 l'arrivée (l'arrivée, ou le milieu
   *  d'une boucle, s'il est absent). */
  i?: number;
  /** Points à garder dans l'image, si ce n'est pas tout le corps. */
  z?: Vec[];
}

export interface Track {
  /** Poses clés dépliées, bout à bout. */
  keys: number[][];
  reach: boolean[];
  palms: boolean;
  open: boolean;
  onChest: boolean;
  loop: boolean;
  /** Boucle : tours complets faits par chaque nombre (corde à sauter, crawl), en degrés. */
  spin: number[];
  speed: [number, number, number?];
}

const LIMBS = ['a', 'A', 'l', 'L'] as const;
const FIELDS = [
  ['p', 3],
  ['r', 3],
  ['c', 3],
  ['h', 2],
  ['e', 4],
] as const;
/** Place du premier membre dans une pose dépliée ; chacun y prend 7 nombres. */
const LIMB_AT = 15;

/** Reflet d'une pose dépliée : ce que faisait la gauche, la droite le fait. */
export function mirror(k: readonly number[]): number[] {
  const out = [...k];
  // x du bassin, tourné et penché du bassin, penché et tourné du buste, tête tournée.
  for (const i of [0, 3, 5, 7, 8, 10]) out[i] = -k[i]!;
  for (let i = 0; i < 4; i++) {
    const from = LIMB_AT + (i ^ 1) * 7;
    for (let j = 0; j < 7; j++) out[LIMB_AT + i * 7 + j] = k[from + j]!;
  }
  return out;
}

export function buildTrack(move: Move): Track {
  let last: Key = {};
  let reach: boolean[] = [];
  const keys = move.k.map((key) => {
    // Un bras (ou une jambe) droit absent suit le gauche de la même pose clé.
    const k: Key = { ...last, ...key };
    last = k;
    const row: number[] = [];
    for (const [f, n] of FIELDS) row.push(...(k[f] ?? new Array<number>(n).fill(0)));
    const limbs = LIMBS.map((f, i) => k[f] ?? k[LIMBS[i & 2]!]!);
    reach = limbs.map((l) => l.length === 7);
    limbs.forEach((l, i) => {
      const own = LIMBS[i]! in k;
      // Point d'appui donné pour la gauche : la droite touche son reflet.
      const v = l.length === 7 ? [...l] : [...l.slice(0, 4), 0, ...l.slice(4)];
      if (!own && l.length === 7) v[0] = -v[0]!;
      row.push(...v);
    });
    return row;
  });
  if (move.c === 2) keys.push(...keys.map(mirrorReach(reach)));
  // Boucle : chaque angle prend le plus court chemin ; les places, elles, ne tournent pas.
  const place = (j: number) => {
    const limb = Math.floor((j - LIMB_AT) / 7);
    return j < 3 || j === 11 || j === 12 || (limb >= 0 && reach[limb]! && (j - LIMB_AT) % 7 < 3);
  };
  const jump = (from: number[], to: number[]) =>
    from.map((v, j) => (place(j) ? 0 : 360 * Math.round((v - to[j]!) / 360)));
  if (move.c)
    for (let i = 1; i < keys.length; i++) {
      const add = jump(keys[i - 1]!, keys[i]!);
      keys[i] = keys[i]!.map((v, j) => v + add[j]!);
    }
  return {
    keys,
    spin: jump(keys.at(-1)!, keys[0]!),
    reach,
    palms: move.m === 2,
    open: !!move.m,
    onChest: !!move.f,
    loop: !!move.c,
    speed: move.s ?? [11, 15],
  };
}

/** Reflet pour une boucle : les points d'appui changent aussi de côté. */
const mirrorReach = (reach: readonly boolean[]) => (k: readonly number[]) => {
  const out = mirror(k);
  reach.forEach((r, i) => {
    if (r) out[LIMB_AT + i * 7] = -out[LIMB_AT + i * 7]!;
  });
  return out;
};

/** Temps d'arrêt aux deux bouts, en dixièmes de seconde (Move.s peut allonger l'arrivée). */
const HOLD = 3.5;

/** Place dans la suite des poses clés à l'instant `t` (secondes) : 1,5 = entre la 2e et la 3e. */
export function progress({ keys, loop, speed }: Track, t: number): number {
  const [go, back, stay = HOLD] = speed;
  const last = keys.length - 1;
  if (last <= 0) return 0;
  if (loop) return ((t * 10) / go) % keys.length;
  const [a, b] = [go * last, back * last];
  const at = (t * 10) % (a + stay + b + HOLD);
  if (at < a) return (at / a) * last;
  return Math.min(1, Math.max(0, 1 - (at - a - stay) / b)) * last;
}

/**
 * Pose dépliée à la place `at`. La courbe passe par toutes les poses clés sans jamais les dépasser :
 * un pied posé ne glisse pas et ne traverse pas le sol, un aller-retour s'arrête en douceur.
 */
export function keyAt(
  { keys, loop, spin }: Pick<Track, 'keys' | 'loop' | 'spin'>,
  at: number,
): number[] {
  const n = keys.length;
  const i = Math.min(Math.floor(at), loop ? n - 1 : Math.max(0, n - 2));
  const u = at - i;
  const get = (j: number): number[] => {
    if (!loop) return keys[Math.min(n - 1, Math.max(0, j))]!;
    const laps = Math.floor(j / n);
    const row = keys[j - laps * n]!;
    return laps ? row.map((v, c) => v + spin[c]! * laps) : row;
  };
  const [k0, k1, k2, k3] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
  // Pente en une pose clé : nulle si le mouvement s'y arrête ou y repart en arrière.
  const slope = (d: number, e: number) => (d * e > 0 ? (2 * d * e) / (d + e) : 0);
  return k1.map((v, j) => {
    const w = k2[j]!;
    const d = w - v;
    const [m1, m2] = [slope(v - k0[j]!, d), slope(d, k3[j]! - w)];
    return v + u * (m1 + u * (3 * d - 2 * m1 - m2 + u * (m1 + m2 - 2 * d)));
  });
}

/** Courbe fermée par ces nombres : sa valeur à la place `at` (1,5 = entre le 2e et le 3e). */
export function through(values: readonly number[]): (at: number) => number {
  const loop = { keys: values.map((v) => [v]), loop: true, spin: [0] };
  return (at) => keyAt(loop, at % values.length)[0]!;
}
/** Tours que fait le mètre ruban (gear.ts) : son bout repasse sous son début. */
export const TAPE_TURNS = 1.1;

/** Pose dépliée → pose à résoudre, et rotation de l'objet tenu. */
export function toPose(
  k: readonly number[],
  { reach, palms, onChest }: Track,
): Pose & { turn: number } {
  const limb = (i: number): Limb => {
    const at = LIMB_AT + i * 7;
    return {
      reach: reach[i]!,
      v: k.slice(at, at + (reach[i] ? 5 : 4)),
      end: [k[at + 5]!, k[at + 6]!],
    };
  };
  return {
    at: [k[0]!, k[1]!, k[2]!],
    ...{ yaw: k[3]!, lean: k[4]!, roll: k[5]! },
    ...{ chestLean: k[6]!, chestRoll: k[7]!, twist: k[8]! },
    ...{ headLean: k[9]!, headYaw: k[10]! },
    ...{ shrug: k[11]!, reach: k[12]!, wrist: k[13]!, turn: k[14]! },
    arms: [limb(0), limb(1)],
    legs: [limb(2), limb(3)],
    palms,
    onChest,
  };
}
