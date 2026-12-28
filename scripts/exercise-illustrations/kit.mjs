/**
 * Boîte à outils des schémas d'exercices : silhouette articulée (profil et face), muscles en
 * accent, matériel. Utilisée par strength.mjs et generate-exercise-illustrations.mjs.
 *
 * Les poses sont décrites par des angles absolus (degrés) : 0 = vers le bas,
 * 90 = vers l'avant (+x), 180 = vers le haut, -90 = vers l'arrière.
 */
// ─── Proportions et épaisseurs ──────────────────────────────────────────────
export const L = { torso: 36, neck: 12, ua: 22, fa: 20, th: 28, sh: 27, foot: 9 };
export const W = { torso: 15.5, ua: 8.4, fa: 7, th: 10.5, sh: 8, foot: 6 };
export const HEAD_R = 8;
export const FLOOR = 146;

/*
 * Pas de couleur dans les fichiers : la feuille de style (apps/web/src/lib/
 * exercise-illustrations.css) les donne toutes d'après la classe, en clair comme en sombre.
 * Les écrire aussi sur chaque trait ajoutait 95 Ko à l'app sans jamais servir. Une exception,
 * le trait « muscle » : les versions déjà installées ne colorent que les formes pleines.
 */
const strokeOf = (cls) => (cls === 'm' ? ' stroke="#FF7A66"' : '');

export const r2 = (n) => Math.round(n * 10) / 10;
export const rad = (deg) => (deg * Math.PI) / 180;
export const dir = (deg) => [Math.sin(rad(deg)), Math.cos(rad(deg))];
export const add = (p, deg, len) => {
  const [dx, dy] = dir(deg);
  return [p[0] + dx * len, p[1] + dy * len];
};

/**
 * Pose → articulations. `hip` : position de la hanche. Angles : torso (hanche →
 * épaules), head (défaut : torse), ua/fa (bras proche), ua2/fa2 (bras éloigné),
 * th/sh/ft (jambe proche), th2/sh2/ft2 (jambe éloignée).
 */
export function joints(pose) {
  const j = rawJoints(pose);
  if (pose.ground === false) return j;
  // Pieds au sol : décale la silhouette pour que le point le plus bas touche le sol.
  const low = Math.max(j.leg.A[1], j.leg.T[1], j.leg2.A[1], j.leg2.T[1]) + W.foot / 2;
  return rawJoints({ ...pose, hip: [pose.hip[0], pose.hip[1] + FLOOR - low] });
}

/** Angle absolu (convention des poses) du segment a → b. */
export const angTo = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;

/**
 * Cinématique inverse à deux segments : angles [premier, second] pour que le bout
 * du membre parti de `base` atteigne `target` (`sign` : sens de flexion, +1 ou -1).
 */
export function ik(base, target, l1, l2, sign = 1) {
  const d = Math.min(Math.hypot(target[0] - base[0], target[1] - base[1]), l1 + l2 - 0.001);
  const a0 = angTo(base, target);
  const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const first = a0 + (sign * Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  return [first, angTo(add(base, first, l1), target)];
}

export function rawJoints(pose) {
  const P = pose.hip;
  const torso = pose.shoulder ? angTo(P, pose.shoulder) : pose.torso;
  // `rise` : épaules haussées.
  const S = add(P, torso, L.torso + (pose.rise ?? 0));
  const Hd = add(S, pose.head ?? torso, L.neck);
  // Mains et pieds posés (hand, hand2, foot, foot2) : angles calculés, flexion eb / kb.
  const [ua, fa] = pose.hand ? ik(S, pose.hand, L.ua, L.fa, pose.eb ?? -1) : [pose.ua, pose.fa];
  const [ua2, fa2] = pose.hand2
    ? ik(S, pose.hand2, L.ua, L.fa, pose.eb2 ?? pose.eb ?? -1)
    : [pose.ua2 ?? ua, pose.fa2 ?? fa];
  const [th, sh] = pose.foot ? ik(P, pose.foot, L.th, L.sh, pose.kb ?? 1) : [pose.th, pose.sh];
  const [th2, sh2] = pose.foot2
    ? ik(P, pose.foot2, L.th, L.sh, pose.kb2 ?? pose.kb ?? 1)
    : [pose.th2 ?? th, pose.sh2 ?? sh];
  const arm = (ua, fa) => {
    const E = add(S, ua, L.ua);
    return { E, H: add(E, fa, L.fa) };
  };
  const leg = (th, sh, ft) => {
    const K = add(P, th, L.th);
    const A = add(K, sh, L.sh);
    return { K, A, T: add(A, ft ?? 90, L.foot) };
  };
  return {
    P,
    S,
    Hd,
    torso,
    arm: arm(ua, fa),
    arm2: arm(ua2, fa2),
    leg: leg(th, sh, pose.ft),
    leg2: leg(th2, sh2, pose.ft2 ?? pose.ft),
  };
}

/** Vrai pour tous les traits : écrit une fois sur la racine, hérité (fichiers plus légers). */
const TRAITS = `fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="${W.ua}"`;
export const line = (a, b, w, cls) =>
  `<path class="${cls}" d="M${r2(a[0])} ${r2(a[1])}L${r2(b[0])} ${r2(b[1])}"${strokeOf(cls)} stroke-width="${w}"/>`;
export const poly = (pts, w, cls) =>
  `<path class="${cls}" d="M${pts.map((p) => `${r2(p[0])} ${r2(p[1])}`).join('L')}"${strokeOf(cls)} stroke-width="${w}"/>`;
export const circle = (c, r, cls) =>
  `<circle class="${cls}" cx="${r2(c[0])}" cy="${r2(c[1])}" r="${r}"/>`;
export const rect = (x, y, w, h, rx, cls) =>
  `<rect class="${cls}" x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${rx}"/>`;

/** « Ventre » du muscle : ellipse d'accent sur le segment a→b, décalée d'un côté. */
export function belly(a, b, width, side = 0, t = 0.5, scale = 1) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = side * width * 0.2;
  const cx = a[0] + dx * t + nx * off;
  const cy = a[1] + dy * t + ny * off;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const rx = len * 0.34 * scale;
  const ry = width * 0.36 * scale;
  return `<ellipse class="m" cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(rx)}" ry="${r2(ry)}" transform="rotate(${r2(ang)} ${r2(cx)} ${r2(cy)})"/>`;
}

/** Corps complet + muscles. `hi` : liste de [segment, côté, t?, échelle?]. */
export function figure(pose, hi = [], opts = {}) {
  const j = joints(pose);
  const far = [];
  if (!opts.noFarArm) {
    far.push(poly([j.S, j.arm2.E, j.arm2.H], W.ua, 'f'));
  }
  if (!opts.noFarLeg) {
    far.push(poly([j.P, j.leg2.K, j.leg2.A], W.th - 1, 'f'));
    far.push(line(j.leg2.A, j.leg2.T, W.foot, 'f'));
  }
  // Dos rond (bend < 0 : bosse vers le haut du dessin) ou creusé : courbe du torse.
  const bend = pose.bend ?? 0;
  const tn = [-(j.S[1] - j.P[1]) / L.torso, (j.S[0] - j.P[0]) / L.torso];
  const mid = [(j.P[0] + j.S[0]) / 2 + tn[0] * bend * 2, (j.P[1] + j.S[1]) / 2 + tn[1] * bend * 2];
  const body = [
    bend
      ? `<path class="b" d="M${r2(j.P[0])} ${r2(j.P[1])}Q${r2(mid[0])} ${r2(mid[1])} ${r2(j.S[0])} ${r2(j.S[1])}" stroke-width="${W.torso}"/>`
      : line(j.P, j.S, W.torso, 'b'),
    line(j.P, j.leg.K, W.th, 'b'),
    line(j.leg.K, j.leg.A, W.sh, 'b'),
    line(j.leg.A, j.leg.T, W.foot, 'b'),
  ];
  const arm = [line(j.S, j.arm.E, W.ua, 'b'), line(j.arm.E, j.arm.H, W.fa, 'b')];
  const seg = {
    torso: [j.P, j.S, W.torso],
    chest: [j.P, j.S, W.torso],
    th: [j.P, j.leg.K, W.th],
    sh: [j.leg.K, j.leg.A, W.sh],
    ua: [j.S, j.arm.E, W.ua],
    fa: [j.arm.E, j.arm.H, W.fa],
    th2: [j.P, j.leg2.K, W.th],
  };
  const muscles = hi.map(([name, side, t, scale]) => {
    if (name === 'delt') return circle(j.S, 5.6, 'm');
    if (name === 'delt2') return circle(add(j.S, pose.ua2 ?? pose.ua, 2), 5.2, 'm');
    if (name === 'glute')
      return circle(add(j.P, (j.torso ?? 180) - 180 - 70 * (side || 1), 3), 6.4, 'm');
    if (name === 'calf2') return belly(j.leg2.K, j.leg2.A, W.sh, side, t, scale);
    const [a, b, w] = seg[name];
    // Torse courbé : le ventre du muscle suit la courbe (milieu de la courbe = bend).
    if (bend && (name === 'torso' || name === 'chest')) {
      const sh = [tn[0] * bend, tn[1] * bend];
      return belly([a[0] + sh[0], a[1] + sh[1]], [b[0] + sh[0], b[1] + sh[1]], w, side, t, scale);
    }
    return belly(a, b, w, side, t, scale);
  });
  return {
    j,
    far: `<g opacity="0.45">${far.join('')}</g>`,
    body: body.join(''),
    head: circle(j.Hd, HEAD_R, 'b'),
    arm: arm.join(''),
    muscles: muscles.join(''),
  };
}

// ─── Matériel ───────────────────────────────────────────────────────────────
/** Barre vue de profil (disque de face) centrée en c. */
export const plateSide = (c, r = 15) =>
  `${circle(c, r, 'p')}<circle class="gr" cx="${r2(c[0])}" cy="${r2(c[1])}" r="${r - 3}" stroke-width="2"/>${circle(c, 3, 'g')}`;
/** Haltère vu de profil, centré sur la main. */
export const dumbbell = (c, ang = 0) => {
  const [dx, dy] = dir(ang + 90);
  const a = [c[0] - dx * 8, c[1] - dy * 8];
  const b = [c[0] + dx * 8, c[1] + dy * 8];
  return `${line(a, b, 3.4, 'g')}${line([a[0] - dx * 1.5, a[1] - dy * 1.5], [a[0] + dx * 2.5, a[1] + dy * 2.5], 9, 'p')}${line([b[0] - dx * 2.5, b[1] - dy * 2.5], [b[0] + dx * 1.5, b[1] + dy * 1.5], 9, 'p')}`;
};
/** Haltère vu de bout (disque rond). */
export const dumbbellEnd = (c) => `${circle(c, 7.5, 'p')}${circle(c, 3, 'g')}`;
export const floor = (x1 = 14, x2 = 146) => line([x1, FLOOR + 2], [x2, FLOOR + 2], 2.5, 's');
/** Banc plat : plateau à la hauteur y, de x1 à x2. */
export const bench = (x1, x2, y) =>
  `${rect(x1, y, x2 - x1, 7, 3.5, 'g')}${line([x1 + 8, y + 6], [x1 + 8, FLOOR], 4, 'g')}${line([x2 - 8, y + 6], [x2 - 8, FLOOR], 4, 'g')}`;

// ─── Assemblage ─────────────────────────────────────────────────────────────
/** « 12.0 » → « 12 », « -0.5 » → « -.5 ». */
const short = (n) => String(r2(n)).replace(/^(-?)0\./, '$1.');
/** Suite de nombres, avec une espace seulement là où elle sépare vraiment (« 4-3.5.2 »). */
const run = (numbers) =>
  numbers.map(short).reduce((out, n) => {
    const glued = n[0] === '-' || (n[0] === '.' && /\.\d*$/.test(out));
    return out + (out && !glued ? ' ' : '') + n;
  }, '');

/**
 * Même tracé, écrit au plus court : chaque segment en coordonnées absolues ou relatives, la
 * lettre omise quand elle se répète. Coordonnées arrondies au dixième avant le calcul des
 * écarts : aucune erreur ne s'ajoute d'un point à l'autre.
 */
export function shortPath(d) {
  if (/[^MLQCZ\d\s.,-]/.test(d)) return d;
  let out = '';
  let letter = ''; // commande encore valable pour les nombres qui suivent
  let at = [0, 0];
  for (const [, c, args] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const n = (args.match(/-?[\d.]+/g) ?? []).map((x) => r2(Number(x)));
    if (c === 'Z') {
      out += 'z';
      letter = '';
      continue;
    }
    const size = { M: 2, L: 2, Q: 4, C: 6 }[c];
    for (let i = 0; i < n.length; i += size) {
      const abs = n.slice(i, i + size);
      const rel = abs.map((v, k) => r2(v - at[k % 2]));
      const command = c === 'M' && i > 0 ? 'L' : c;
      const write = (l, numbers) => {
        const text = run(numbers);
        if (l !== letter) return l + text;
        const glued = text[0] === '-' || (text[0] === '.' && /\.\d*$/.test(out));
        return (glued ? '' : ' ') + text;
      };
      const lower = command.toLowerCase();
      const ways = [[command, write(command, abs)]];
      if (command !== 'M') ways.push([lower, write(lower, rel)]);
      if (command === 'L' && rel[1] === 0) ways.push(['h', write('h', [rel[0]])]);
      if (command === 'L' && rel[0] === 0) ways.push(['v', write('v', [rel[1]])]);
      const [chosen, text] = ways.reduce((x, y) => (y[1].length < x[1].length ? y : x));
      out += text;
      // Après un M, des nombres sans lettre sont un L.
      letter = chosen === 'M' ? 'L' : chosen;
      at = abs.slice(-2);
    }
  }
  return out;
}

export function svg(title, parts) {
  const body = parts
    .join('')
    .replace(/ d="([^"]*)"/g, (_, d) => ` d="${shortPath(d)}"`)
    .replaceAll(` stroke-width="${W.ua}"`, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" ${TRAITS}><title>${title}</title>${body}</svg>\n`;
}

// ─── Mobilité : schémas à deux poses ────────────────────────────────────────
/*
 * public/exercises/mob-<id du mouvement>.svg : sol et décor communs, puis la pose de
 * départ (<g class="k-fa">) et la pose d'arrivée (<g class="k-fb">). Le fondu alterné
 * est en CSS (exercise-illustrations.css, .k-ill-anim) : la directive x-svg n'accepte
 * ni <animate> ni style. Mouvement réduit : seule la pose d'arrivée reste.
 * Une seule pose (frameA null) : la position tenue.
 */

/** Une pose dessinée : corps, muscles en accent, matériel derrière et devant. */
export function frame({ pose, hi = [], back = '', front = '', opts = {}, headOnTop = false }) {
  const f = figure(pose, hi, opts);
  const b = typeof back === 'function' ? back(f.j) : back;
  const fr = typeof front === 'function' ? front(f.j) : front;
  return [
    b,
    f.far,
    f.body,
    headOnTop ? '' : f.head,
    opts.noArm ? '' : f.arm,
    f.muscles,
    fr,
    headOnTop ? f.head : '',
  ].join('');
}

export function sceneFrames(title, frameA, frameB, bg = '', { ground = true, zoom = 1 } = {}) {
  const parts = [
    bg,
    frameA ? `<g class="k-fa">${frameA}</g>` : '',
    `<g class="k-fb">${frameB}</g>`,
  ];
  if (ground) parts.unshift(floor());
  if (zoom === 1) return svg(title, parts);
  // Dessin réduit (mouvement trop haut pour le cadre), le sol reste en place.
  const x = r2(80 * (1 - zoom));
  const y = ground ? r2(FLOOR * (1 - zoom)) : 0;
  return svg(title, [`<g transform="translate(${x} ${y}) scale(${zoom})">`, ...parts, '</g>']);
}

/**
 * Silhouette de face, centre x = 80. Bras : [bras, avant-bras, longueur d'avant-bras?] en
 * degrés depuis le bas, vers l'extérieur ; { hand } / { elbow, hand } : points relatifs à
 * l'épaule (membre raccourci, tendu vers toi) ; { to } : main à un point du dessin.
 * Jambes : angle depuis le bas, vers l'extérieur ; [cuisse, tibia] ; { knee, ankle } :
 * points relatifs à la hanche. `hi` : 'delt', 'hip', 'chest', 'abs', 'biceps', 'back',
 * 'thighOut', 'thighIn'.
 */
export function frontFrame({
  arms,
  legs = [4, 4],
  hi = [],
  gear = () => '',
  back = '',
  hipY = 89,
  sY = 54,
  headY = sY - 14,
  headOnTop = false,
}) {
  const cx = 80;
  const shoulders = [
    [cx - 12, sY],
    [cx + 12, sY],
  ];
  const sides = [-1, 1];
  const j = { arms: [], feet: [] };
  const parts = [
    back,
    line([cx, hipY], [cx, sY + 2], 21, 'b'),
    line(shoulders[0], shoulders[1], 11, 'b'),
  ];
  const head = circle([cx, headY], HEAD_R, 'b');
  if (!headOnTop) parts.push(head);
  sides.forEach((sd, i) => {
    const hip = [cx + sd * 6, hipY];
    const leg = legs[i];
    let knee;
    let ankle;
    if (leg.knee) {
      knee = [hip[0] + sd * leg.knee[0], hip[1] + leg.knee[1]];
      ankle = [hip[0] + sd * leg.ankle[0], hip[1] + leg.ankle[1]];
    } else {
      const [th, sh] = Array.isArray(leg) ? leg : [leg, leg];
      const [ax, ay] = dir(th);
      const [bx, by] = dir(sh);
      knee = [hip[0] + sd * ax * 27, hip[1] + ay * 27];
      ankle = [knee[0] + sd * bx * 27, knee[1] + by * 27];
    }
    parts.push(poly([hip, knee, ankle], 9.5, 'b'));
    parts.push(line(ankle, [ankle[0] + sd * 7, ankle[1]], W.foot, 'b'));
    if (hi.includes('thighOut')) parts.push(belly(hip, knee, 10.5, sd));
    if (hi.includes('thighIn')) parts.push(belly(hip, knee, 10.5, -sd));
    j.feet.push({ knee, ankle });
  });
  const muscles = [];
  if (hi.includes('chest'))
    sides.forEach((sd) => muscles.push(circle([cx + sd * 6, sY + 9], 5.4, 'm')));
  if (hi.includes('back'))
    sides.forEach((sd) => muscles.push(circle([cx + sd * 6, sY + 5], 5, 'm')));
  if (hi.includes('abs')) muscles.push(belly([cx, sY + 14], [cx, hipY], 17));
  if (hi.includes('hip'))
    sides.forEach((sd) => muscles.push(circle([cx + sd * 10, hipY - 2], 5.5, 'm')));
  parts.push(...muscles);
  sides.forEach((sd, i) => {
    const S = shoulders[i];
    const a = arms[i];
    const at = (p) => [S[0] + sd * p[0], S[1] + p[1]];
    let E;
    let H;
    if (a.to) H = a.to;
    else if (a.hand) {
      H = at(a.hand);
      if (a.elbow) E = at(a.elbow);
    } else {
      const [ux, uy] = dir(a[0]);
      const [fx, fy] = dir(a[1]);
      E = at([ux * L.ua, uy * L.ua]);
      H = [E[0] + sd * fx * (a[2] ?? L.fa), E[1] + fy * (a[2] ?? L.fa)];
    }
    parts.push(E ? poly([S, E, H], W.ua, 'b') : line(S, H, W.ua, 'b'));
    j.arms.push(E ? { S, E, H } : { S, H });
  });
  if (hi.includes('delt')) shoulders.forEach((S) => parts.push(circle(S, 6, 'm')));
  parts.push(gear(j));
  if (headOnTop) parts.push(head);
  return parts.join('');
}

/** Mur vertical (décor). */
export const wall = (x) => line([x, 18], [x, FLOOR], 5, 'g');
/** Rouleau ou bâton vu de bout. */
export const roll = (c, r = 7) => `${circle(c, r, 'p')}${circle(c, r * 0.4, 'g')}`;
/** Élastique ou sangle (trait fin). */
export const band = (a, b) => line(a, b, 2, 'g');
