/**
 * Bilan en histoire — la barre olympique (disques en perspective, manchons, colliers,
 * moletage) et l'athlète qui l'arrache du sol à la dernière page.
 *
 * Tout est calculé : `poseAt(t)` donne les hauteurs du corps et de la barre, `frame(pose)`
 * en déduit chaque tracé. Le dessin de départ et chaque image du mouvement passent par la
 * même fonction, donc ne peuvent pas diverger. Repère : y vers le haut, sol à 0, axe à x = 0.
 */

export type Tone = 'coral' | 'teal' | 'violet' | 'amber';

const COLLAR = 86;
const PITCH = 9.2;
/** Diamètre du plus grand disque : c'est lui qui touche le sol. */
const PLATE = 80;
/** Prise des mains, de part et d'autre de l'axe. */
const GRIP = 58;

const n1 = (v: number): string => String(Math.round(v * 10) / 10);

const STEEL = [0, '#8d949e', 0.25, '#f4f6f8', 0.55, '#9aa1ab', 1, '#3d424a'];
const gradient = (id: string, stops: readonly (number | string)[], axis: string): string => {
  let out = `<linearGradient id="${id}" ${axis}>`;
  for (let i = 0; i < stops.length; i += 2)
    out += `<stop offset="${stops[i]}" stop-color="${stops[i + 1]}"/>`;
  return `${out}</linearGradient>`;
};
const DOWN = 'x1="0" y1="0" x2="0" y2="1"';
const DEFS =
  '<defs>' +
  gradient('ks-steel', STEEL, DOWN) +
  gradient('ks-shaft', STEEL, 'gradientUnits="userSpaceOnUse" x1="0" y1="-3" x2="0" y2="3"') +
  gradient('ks-skin', [0, '#f0b48c', 1, '#c07c58'], 'x1="0" y1="0" x2="1" y2="1"') +
  gradient('ks-shade', [0, '#0000', 0.45, '#0000', 1, '#0006'], 'x1="0" y1="0" x2="1" y2="1"') +
  // Lumière d'en haut sur la tranche ronde du disque : bord sombre, reflet, puis ombre.
  `<linearGradient id="ks-round" ${DOWN}><stop offset="0" stop-opacity=".55"/><stop offset=".1" stop-color="#fff" stop-opacity=".1"/><stop offset=".22" stop-color="#fff" stop-opacity=".5"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-opacity=".05"/><stop offset="1" stop-opacity=".7"/></linearGradient>` +
  '</defs>';

/** Un disque du côté droit : tranche bombée, face intérieure en ellipse, moyeu. */
function plate(tone: Tone, i: number, fresh: boolean): string {
  const x = Number(n1(COLLAR + 5 + i * PITCH));
  const h = PLATE / 2 - i * 1.8;
  const edge = `M${x} ${-h}h8a5 ${h} 0 0 1 0 ${2 * h}h-8z`;
  const face = (k: number, fill: string): string =>
    `<ellipse cx="${x}" cy="0" rx="${n1(5 * k)}" ry="${n1(h * k)}" ${fill}/>`;
  return (
    `<g class="k-recap-${tone} ks-plate${fresh ? ' is-new' : ''}">` +
    `<path d="${edge}"/><path d="${edge}" fill="url(#ks-round)"/>` +
    // Rainure de la tranche
    `<path d="M${x + 6} ${-h}a5 ${h} 0 0 1 0 ${2 * h}" fill="none" stroke="#000" stroke-opacity=".35"/>` +
    face(1, '') +
    face(1, 'fill="#000" fill-opacity=".25" stroke="#fff" stroke-opacity=".45" stroke-width=".7"') +
    face(0.72, 'fill="#000" fill-opacity=".3"') +
    face(0.24, 'fill="url(#ks-steel)"') +
    '</g>'
  );
}

/** Un côté de la barre (le gauche est son miroir) : manchon, disques, bague, collier. */
function side(tones: readonly Tone[], fresh: boolean, locked: boolean): string {
  let out =
    `<rect x="${COLLAR}" y="-4.5" width="108" height="9" fill="url(#ks-steel)"/>` +
    '<ellipse cx="194" cy="0" rx="1.8" ry="4.5" fill="#5b616b"/>';
  if (locked) {
    // Collier de serrage, posé quand la barre est complète
    const x = Number(n1(COLLAR + 6 + tones.length * PITCH));
    out += `<rect x="${x}" y="-8" width="6" height="16" rx="1.5" fill="#23262e" stroke="#7d8591" stroke-width=".8"/><rect x="${x + 1.5}" y="-12" width="3" height="6" rx="1" fill="#c9ced6"/>`;
  }
  // Du bout vers le collier : le disque intérieur cache les suivants, comme de face.
  for (let i = tones.length - 1; i >= 0; i--)
    out += plate(tones[i]!, i, fresh && i === tones.length - 1);
  return `${out}<rect x="${COLLAR - 4}" y="-8" width="8" height="16" rx="2" fill="url(#ks-steel)"/>`;
}

function barbell(tones: readonly Tone[], fresh: boolean, locked: boolean, bend = 0): string {
  const f = barFrame(bend);
  const s = side(tones, fresh, locked);
  const shaft = (more: string): string => `<path class="ks-shaft" d="${f['ks-shaft']}" ${more}/>`;
  return (
    `<g class="ks-left" transform="${f['ks-left']}">${s}</g>` +
    `<g class="ks-right" transform="${f['ks-right']}">${s}</g>` +
    shaft('fill="none" stroke="url(#ks-shaft)" stroke-width="5.5"') +
    // Moletage de la prise
    shaft(
      'fill="none" stroke="#1b1e24" stroke-opacity=".4" stroke-width="5" stroke-dasharray=".8 1.1"',
    )
  );
}

/** Barre qui plie de `bend` degrés : les bouts retombent sous la charge. */
function barFrame(bend: number): Record<string, string> {
  const drop = n1(COLLAR * Math.tan((bend * Math.PI) / 180));
  const right = `translate(0 ${drop}) rotate(${n1(bend)} ${COLLAR} 0)`;
  return {
    'ks-shaft': `M-${COLLAR} ${drop}Q0 ${n1(-Number(drop))} ${COLLAR} ${drop}`,
    'ks-right': right,
    'ks-left': `scale(-1 1) ${right}`,
  };
}

/** La barre seule, au sol, chargée des disques déjà gagnés. */
export function barbellSvg(tones: readonly Tone[], fresh: boolean): string {
  return `<svg viewBox="-197 -43 394 86" width="100%" height="100%">${DEFS}${barbell(tones, fresh, false)}</svg>`;
}

// ─── L'athlète ─────────────────────────────────────────────────────────────

export interface Pose {
  /** Hauteurs : bassin, épaules, barre. */
  hip: number;
  sh: number;
  bar: number;
  /** Coudes : 1 vers l'extérieur (bras pendants), -1 sous la barre. */
  elbow: number;
  /** Flexion de la barre, en degrés. */
  bend: number;
  /** 0 effort, 1 sourire. */
  joy: number;
}

/** Un épaulé-jeté : [instant en s, bassin, épaules, barre, coudes, flexion, sourire]. */
const LIFT: readonly (readonly [number, ...number[]])[] = [
  [0, 60, 112, 40, 1, 0, 0],
  [0.9, 60, 112, 40, 1, 0, 0],
  [1.2, 64, 118, 47, 1, 3, 0], // la barre plie, les disques touchent encore le sol
  [1.8, 104, 168, 92, 1, 2, 0],
  [2.1, 106, 174, 132, 0.8, -2, 0], // tirage
  [2.35, 78, 144, 138, -1, 3, 0], // passage dessous, réception
  [2.95, 104, 168, 162, -1, 0, 0],
  [3.45, 104, 168, 162, -1, 0, 0], // respiration
  [3.7, 92, 156, 150, -1, 2.5, 0],
  [4.05, 105, 173.5, 246, -1, -3, 0], // jeté
  [4.25, 103, 172, 243.5, -1, 2, 0],
  [4.45, 104, 173.5, 246, -1, -1, 0.6],
  [4.7, 104, 173.5, 246, -1, 0, 1],
];
/** Bras verrouillés : fin du mouvement, instant du retour haptique. */
export const LOCKOUT_S = 4.05;
export const LIFT_S = 4.7;

export function poseAt(t: number): Pose {
  let i = 1;
  while (i < LIFT.length - 1 && LIFT[i]![0] < t) i++;
  const a = LIFT[i - 1]!;
  const b = LIFT[i]!;
  const k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
  const e = k * k * (3 - 2 * k);
  const v = (j: number): number => a[j]! + (b[j]! - a[j]!) * e;
  return { hip: v(1), sh: v(2), bar: v(3), elbow: v(4), bend: v(5), joy: v(6) };
}

type Pt = readonly [number, number];

/** Articulation entre `a` et `b` pour deux segments de longueur `len`, pliée côté `dir`. */
export function joint(a: Pt, b: Pt, len: number, dir: number): Pt {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.hypot(dx, dy) || 1;
  const off = Math.sqrt(Math.max(0, len * len - (d * d) / 4)) * dir;
  return [(a[0] + b[0]) / 2 - (dy / d) * off, (a[1] + b[1]) / 2 + (dx / d) * off];
}

/** Segment de membre : deux bouts ronds de rayons `ra` et `rb`, galbé de `belly` au milieu. */
function limb(a: Pt, ra: number, b: Pt, rb: number, belly = 0): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  const p = (c: Pt, r: number): string => `${n1(c[0] + nx * r)} ${n1(-(c[1] + ny * r))}`;
  const m: Pt = [a[0] + dx * 0.4, a[1] + dy * 0.4];
  const r = (ra + rb) / 2 + belly;
  return `M${p(a, ra)}Q${p(m, r)} ${p(b, rb)}A${rb} ${rb} 0 0 1 ${p(b, -rb)}Q${p(m, -r)} ${p(a, -ra)}A${ra} ${ra} 0 0 1 ${p(a, ra)}z`;
}

const SKIN = 'fill="url(#ks-skin)"';
const SHORTS = 'fill="#39426b"';
const TOP = 'class="ks-top"';
/** Tracés du corps, du fond vers l'avant ; ceux des membres existent à gauche et à droite. */
const LIMBS: readonly (readonly [string, string])[] = [
  ['shin', SKIN],
  ['shoe', 'fill="#eef0f6"'],
  ['thigh', SKIN],
  ['short', SHORTS],
];
const ARMS: readonly (readonly [string, string])[] = [
  ['upper', SKIN],
  ['fore', SKIN],
  ['band', 'fill="#eef0f6"'],
];

/** Tracés de l'athlète et de la barre pour une pose : nom de classe → `d` ou `transform`. */
export function frame(p: Pose): Record<string, string> {
  const out = barFrame(p.bend);
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'l' : 'r';
    const hip: Pt = [s * 11, p.hip];
    const foot: Pt = [s * 27, 9];
    const knee = joint(hip, foot, 51, s * 0.8);
    const mid: Pt = [hip[0] + (knee[0] - hip[0]) * 0.62, hip[1] + (knee[1] - hip[1]) * 0.62];
    out[`ks-thigh-${k}`] = limb(hip, 13, knee, 8.5, 2);
    out[`ks-short-${k}`] = limb(hip, 14, mid, 13.5, 1);
    out[`ks-shin-${k}`] = limb(knee, 8.5, foot, 5.5, 3);
    out[`ks-shoe-${k}`] = limb([s * 25, 6], 6, [s * 36, 5], 5);

    const sh: Pt = [s * 29, p.sh - 4];
    const hand: Pt = [s * GRIP, p.bar];
    const elbow = joint(sh, hand, 41, s * p.elbow);
    const wrist: Pt = [
      hand[0] + (elbow[0] - hand[0]) * 0.22,
      hand[1] + (elbow[1] - hand[1]) * 0.22,
    ];
    out[`ks-upper-${k}`] = limb(sh, 11.5, elbow, 7, 2.5);
    out[`ks-fore-${k}`] = limb(elbow, 7.5, hand, 5, 2);
    out[`ks-band-${k}`] = limb(wrist, 6, hand, 5.5);
  }
  const top = -p.sh;
  const hip = -p.hip;
  const waist = n1(hip + (top - hip) * 0.35);
  out['ks-torso'] =
    `M-13 ${n1(top - 6)}Q0 ${n1(top + 8)} 13 ${n1(top - 6)}L27 ${n1(top - 1)}Q37 ${n1(top + 24)} 20 ${waist}L21 ${n1(hip)}H-21L-20 ${waist}Q-37 ${n1(top + 24)} -27 ${n1(top - 1)}z`;
  out['ks-pelvis'] =
    `M-21 ${n1(hip - 9)}H21L24 ${n1(hip + 5)}Q0 ${n1(hip + 17)} -24 ${n1(hip + 5)}z`;
  out['ks-neck'] = limb([0, p.sh - 4], 11, [0, p.sh + 16], 8);
  out['ks-head'] = `translate(0 ${n1(top - 29)})`;
  out['ks-bar'] = `translate(0 ${n1(-p.bar)})`;
  // Bouche : serrée dans l'effort, puis sourire.
  const j = n1(p.joy * 5);
  const w = n1(4 + p.joy * 2.5);
  out['ks-mouth'] =
    `M-${w} 8Q0 ${n1(8 + p.joy * 1)} ${w} 8Q0 ${n1(9.5 + Number(j) * 1.6)} -${w} 8z`;
  const b = n1(-6 + (1 - p.joy) * 2.2);
  out['ks-brow'] = `M-10 -6L-4 ${b}M10 -6L4 ${b}`;
  return out;
}

const HEAD =
  `<ellipse cx="-14.5" cy="1" rx="3" ry="4.5" ${SKIN}/><ellipse cx="14.5" cy="1" rx="3" ry="4.5" ${SKIN}/>` +
  `<path d="M-14 -4Q-15 14 0 18Q15 14 14 -4Q12 -18 0 -18Q-12 -18 -14 -4z" ${SKIN}/>` +
  '<path d="M-15 -3Q-17 -21 0 -22Q17 -21 15 -3L12.5 -9Q0 -14 -12.5 -9z" fill="#2b1f22"/>' +
  `<path d="M-14.6 -6Q0 -14 14.6 -6L14.3 -11Q0 -18.5 -14.3 -11z" ${TOP}/>` +
  '<circle cx="-6" cy="0" r="1.8" fill="#20161a"/><circle cx="6" cy="0" r="1.8" fill="#20161a"/>';

const HAND = `<path d="M-6 -6.5h12a2.5 2.5 0 0 1 2.5 2.5v7a3 3 0 0 1 -3 3h-11a3 3 0 0 1 -3 -3v-7a2.5 2.5 0 0 1 2.5 -2.5z" ${SKIN}/><path d="M-3.5 -2v7M.5 -2v7M4.5 -2v7" stroke="#7d472f" stroke-opacity=".6" stroke-width=".9"/>`;

/** L'athlète et sa barre chargée, dans la pose donnée. */
export function lifterSvg(tones: readonly Tone[], pose: Pose): string {
  const f = frame(pose);
  const path = (k: string, look: string): string => `<path class="${k}" d="${f[k]}" ${look}/>`;
  const both = (parts: readonly (readonly [string, string])[]): string =>
    parts.map(([k, look]) => path(`ks-${k}-l`, look) + path(`ks-${k}-r`, look)).join('');
  return (
    `<svg viewBox="-197 -291 394 296" width="100%" height="100%">${DEFS}` +
    '<ellipse cx="0" cy="0" rx="190" ry="4.5" fill="#fff" fill-opacity=".09"/>' +
    path('ks-neck', SKIN) +
    `<g ${TOP}>${path('ks-torso', '')}</g>` +
    path('ks-torso', 'fill="url(#ks-shade)"') +
    both(LIMBS) +
    path('ks-pelvis', SHORTS) +
    `<g class="ks-head" transform="${f['ks-head']}">${HEAD}${path('ks-brow', 'fill="none" stroke="#2b1f22" stroke-width="2" stroke-linecap="round"')}${path('ks-mouth', 'fill="#fff" stroke="#6b3527" stroke-width="1.1"')}</g>` +
    both(ARMS) +
    `<g class="ks-bar" transform="${f['ks-bar']}">${barbell(tones, false, true, pose.bend)}` +
    `<g transform="translate(-${GRIP} 0)">${HAND}</g><g transform="translate(${GRIP} 0)">${HAND}</g></g>` +
    '</svg>'
  );
}

/**
 * Joue le mouvement dans `root`. S'arrête seul si le dessin quitte la page ; `paused`
 * suspend l'horloge ; `onLockout` : la barre est au-dessus de la tête.
 */
export function playLift(root: Element, paused: () => boolean, onLockout: () => void): void {
  const parts = Object.keys(frame(poseAt(0))).map(
    (k) => [k, [...root.querySelectorAll(`.${k}`)]] as const,
  );
  const svg = root.firstElementChild;
  let t = 0;
  let last = 0;
  const step = (now: number): void => {
    if (!svg?.isConnected) return;
    // Un onglet revenu au premier plan reprend où il en était, sans saut.
    const dt = last && !paused() ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (t < LOCKOUT_S && t + dt >= LOCKOUT_S) onLockout();
    t += dt;
    const f = frame(poseAt(t));
    for (const [k, els] of parts)
      for (const el of els) el.setAttribute(el.localName === 'g' ? 'transform' : 'd', f[k]!);
    if (t < LIFT_S) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
