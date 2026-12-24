/**
 * Sculpture par volumes : chaque muscle est un ellipsoïde ou un cône arrondi, donné par sa
 * distance signée (négative dedans, en centimètres), et tous sont fondus les uns dans les autres.
 */
export const V = {
  add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
};

/** Cône arrondi de `a` (rayon ra) à `b` (rayon rb). */
export function cone(a, b, ra, rb) {
  const ba = V.sub(b, a);
  const l2 = V.dot(ba, ba);
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (p) => {
    const pa = V.sub(p, a);
    const y = V.dot(pa, ba);
    const z = y - l2;
    const q = [pa[0] * l2 - ba[0] * y, pa[1] * l2 - ba[1] * y, pa[2] * l2 - ba[2] * y];
    const x2 = V.dot(q, q);
    const y2 = y * y * l2;
    const z2 = z * z * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - ra;
  };
}

/**
 * Ellipsoïde de centre `c`, rayons `r` le long des axes `x`, `y`, `z` (perpendiculaires ;
 * par défaut ceux du corps).
 */
export function egg(c, r, x = [1, 0, 0], y = [0, 1, 0], z = V.cross(x, y)) {
  return (p) => {
    const d = V.sub(p, c);
    const u = V.dot(d, x);
    const v = V.dot(d, y);
    const w = V.dot(d, z);
    const k0 = Math.hypot(u / r[0], v / r[1], w / r[2]);
    const k1 = Math.hypot(u / (r[0] * r[0]), v / (r[1] * r[1]), w / (r[2] * r[2]));
    return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  };
}

/** Pavé arrondi de centre `c`, demi-côtés `h` (arrondi compris), rayon `r`. */
export function box(c, h, r, x = [1, 0, 0], y = [0, 1, 0], z = V.cross(x, y)) {
  return (p) => {
    const d = V.sub(p, c);
    const q = [x, y, z].map((a, i) => Math.abs(V.dot(d, a)) - (h[i] - r));
    const out = Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0));
    return out + Math.min(Math.max(q[0], q[1], q[2]), 0) - r;
  };
}

/** Union adoucie : `k` = largeur du raccord. */
export function blend(a, b, k) {
  if (!k) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Pente de la distance (vers l'extérieur), non normée. */
export function gradient(f, p, e = 0.05) {
  return [
    f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]),
    f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]),
    f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e]),
  ];
}
