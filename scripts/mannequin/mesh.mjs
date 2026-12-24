/** Du volume au maillage : surface régulière, puis triangles retirés là où la forme est plate. */
import { V, gradient } from './sdf.mjs';

/**
 * Surface de `f` = 0 dans la boîte [min, max], au pas `h` (« surface nets »). Avec `half`, seule
 * la moitié x ≥ 0 d'un corps symétrique est gardée ; ses points du milieu sont exactement à x = 0.
 */
export function surface(f, min, max, h, half = false) {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / h) + 1);
  const o = [half ? -h / 2 : min[0], min[1], min[2]];
  if (half) n[0] = Math.ceil(max[0] / h) + 2;
  const at = (i, j, k) => (k * n[1] + j) * n[0] + i;
  const val = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++)
        val[at(i, j, k)] = f([o[0] + i * h, o[1] + j * h, o[2] + k * h]);
  const id = new Int32Array(val.length).fill(-1);
  const pts = [];
  for (let k = 0; k < n[2] - 1; k++)
    for (let j = 0; j < n[1] - 1; j++)
      for (let i = 0; i < n[0] - 1; i++) {
        let c = 0;
        const s = [0, 0, 0];
        const corner = (b) => at(i + (b & 1), j + ((b >> 1) & 1), k + ((b >> 2) & 1));
        for (let b = 0; b < 8; b++)
          for (const d of [1, 2, 4]) {
            if (b & d) continue;
            const v0 = val[corner(b)];
            const v1 = val[corner(b | d)];
            if (v0 < 0 === v1 < 0) continue;
            const t = v0 / (v0 - v1);
            s[0] += (b & 1) + (d === 1 ? t : 0);
            s[1] += ((b >> 1) & 1) + (d === 2 ? t : 0);
            s[2] += ((b >> 2) & 1) + (d === 4 ? t : 0);
            c++;
          }
        if (!c) continue;
        id[at(i, j, k)] = pts.length;
        pts.push([
          half && i === 0 ? 0 : o[0] + (i + s[0] / c) * h,
          o[1] + (j + s[1] / c) * h,
          o[2] + (k + s[2] / c) * h,
        ]);
      }
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) [b, d] = [d, b];
    tris.push([a, b, c], [a, c, d]);
  };
  for (let k = 1; k < n[2] - 1; k++)
    for (let j = 1; j < n[1] - 1; j++)
      for (let i = half ? 0 : 1; i < n[0] - 1; i++) {
        const v0 = val[at(i, j, k)] < 0;
        if (v0 !== val[at(i + 1, j, k)] < 0)
          quad(
            id[at(i, j - 1, k - 1)],
            id[at(i, j, k - 1)],
            id[at(i, j, k)],
            id[at(i, j - 1, k)],
            !v0,
          );
        if (i === 0) continue;
        if (v0 !== val[at(i, j + 1, k)] < 0)
          quad(
            id[at(i - 1, j, k - 1)],
            id[at(i - 1, j, k)],
            id[at(i, j, k)],
            id[at(i, j, k - 1)],
            !v0,
          );
        if (v0 !== val[at(i, j, k + 1)] < 0)
          quad(
            id[at(i - 1, j - 1, k)],
            id[at(i, j - 1, k)],
            id[at(i, j, k)],
            id[at(i - 1, j, k)],
            !v0,
          );
      }
  for (let turn = 0; turn < 3; turn++) for (const p of pts) settle(f, p, half);
  return { pts, tris };
}

/** Ramène un point sur la surface (avec `half`, les points du milieu y restent). */
export function settle(f, p, half = false) {
  const mid = half && p[0] === 0;
  const g = gradient(f, p);
  const l = V.dot(g, g);
  if (l < 1e-9) return;
  const d = (f(p) * 0.1) / l;
  p[0] = mid ? 0 : half ? Math.max(0, p[0] - g[0] * d) : p[0] - g[0] * d;
  p[1] -= g[1] * d;
  p[2] -= g[2] * d;
}

/**
 * Retire des triangles jusqu'à `target` points, là où cela change le moins la forme (erreur
 * quadrique). `weight(p)` > 1 garde plus de points à cet endroit (articulations), `longest(p)` :
 * longueur maximale d'une arête. `half` : le milieu du corps (x = 0) reste en place.
 */
export function simplify(
  { pts, tris },
  target,
  { weight = () => 1, longest = () => 9, half = false } = {},
) {
  const P = pts.map((p) => [...p]);
  const Q = P.map(() => new Float64Array(10));
  const plane = (q, a, b, c, d, w) => {
    const v = [a, b, c, d];
    for (let i = 0, k = 0; i < 4; i++) for (let j = i; j < 4; j++) q[k++] += v[i] * v[j] * w;
  };
  const T = tris.map((t) => [...t]);
  const around = P.map(() => new Set());
  T.forEach((t, i) => t.forEach((v) => around[v].add(i)));
  for (const t of T) {
    const [a, b, c] = t.map((i) => P[i]);
    const m = V.cross(V.sub(b, a), V.sub(c, a));
    const area = V.len(m) / 2;
    if (area < 1e-9) continue;
    const u = V.norm(m);
    for (const i of t) plane(Q[i], ...u, -V.dot(u, a), area * weight(P[i]));
  }
  const mid = (p) => half && p[0] === 0;
  P.forEach((p, i) => mid(p) && plane(Q[i], 1, 0, 0, 0, 1e4));
  const err = (q, [x, y, z]) =>
    q[0] * x * x +
    2 * q[1] * x * y +
    2 * q[2] * x * z +
    2 * q[3] * x +
    q[4] * y * y +
    2 * q[5] * y * z +
    2 * q[6] * y +
    q[7] * z * z +
    2 * q[8] * z +
    q[9];
  const best = (a, b) => {
    const q = Q[a].map((v, i) => v + Q[b][i]);
    const half2 = V.mul(V.add(P[a], P[b]), 0.5);
    const tries = [P[a], P[b], half2];
    const [A, B, C, D, E, F, G, H, I] = q;
    const det = A * (E * H - F * F) - B * (B * H - F * C) + C * (B * F - E * C);
    if (Math.abs(det) > 1e-3) {
      const s = [
        -(D * (E * H - F * F) - B * (G * H - F * I) + C * (G * F - E * I)) / det,
        -(A * (G * H - I * F) - D * (B * H - F * C) + C * (B * I - G * C)) / det,
        -(A * (E * I - F * G) - B * (B * I - G * C) + D * (B * F - E * C)) / det,
      ];
      if (V.len(V.sub(s, half2)) < 2 * V.len(V.sub(P[a], P[b]))) tries.push(s);
    }
    const seam = mid(P[a]) || mid(P[b]);
    if (seam) for (const t of tries) if (t !== P[a] && t !== P[b]) t[0] = 0;
    let out = null;
    for (const t of tries) {
      if (seam && t[0] !== 0) continue;
      if (half && t[0] < 0) continue;
      const e = err(q, t);
      if (!out || e < out.e) out = { e, p: [...t] };
    }
    return out;
  };
  const heap = [];
  const up = (i) => {
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (heap[j].e <= heap[i].e) break;
      [heap[i], heap[j]] = [heap[j], heap[i]];
      i = j;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c].e < heap[m].e) m = c;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };
  const age = new Int32Array(P.length);
  const dead = new Uint8Array(P.length);
  const push = (a, b) => {
    const s = best(a, b);
    if (!s) return;
    const l = V.len(V.sub(P[a], P[b]));
    heap.push({ e: Math.max(s.e, 0) + l * l * 1e-4, a, b, p: s.p, ta: age[a], tb: age[b] });
    up(heap.length - 1);
  };
  const seen = new Set();
  for (const [a, b, c] of T)
    for (const [i, j] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = Math.min(i, j) * P.length + Math.max(i, j);
      if (!seen.has(key)) (seen.add(key), push(i, j));
    }
  const next = (v) => {
    const s = new Set();
    for (const t of around[v]) for (const w of T[t]) if (w !== v) s.add(w);
    return s;
  };
  let left = P.length;
  while (left > target && heap.length) {
    const { a, b, p, ta, tb } = pop();
    if (dead[a] || dead[b] || age[a] !== ta || age[b] !== tb) continue;
    const na = next(a);
    const nb = next(b);
    // Deux voisins communs exactement (un seul au milieu du corps) : la surface reste fermée.
    const both = [...na].filter((v) => nb.has(v));
    const seamEdge = mid(P[a]) && mid(P[b]);
    if (both.length !== (seamEdge ? 1 : 2)) continue;
    if (mid(P[a]) !== mid(P[b]) && !mid(p)) continue;
    let ok = true;
    const cap = longest(p);
    for (const v of [a, b])
      for (const t of around[v]) {
        const tri = T[t];
        if (tri.includes(a) && tri.includes(b)) continue;
        const old = tri.map((i) => P[i]);
        const neu = tri.map((i) => (i === v ? p : P[i]));
        const n0 = V.cross(V.sub(old[1], old[0]), V.sub(old[2], old[0]));
        const n1 = V.cross(V.sub(neu[1], neu[0]), V.sub(neu[2], neu[0]));
        const l1 = V.len(n1);
        if (V.dot(n0, n1) < 0.25 * V.len(n0) * l1) ok = false;
        const side = [0, 1, 2].map((i) => V.len(V.sub(neu[i], neu[(i + 1) % 3])));
        const long = Math.max(...side);
        if (long > cap || l1 < 0.12 * long * long) ok = false;
        if (!ok) break;
      }
    if (!ok) continue;
    P[a] = p;
    Q[a] = Q[a].map((v, i) => v + Q[b][i]);
    dead[b] = 1;
    left--;
    for (const t of around[b]) {
      if (T[t].includes(a)) {
        for (const v of T[t]) if (v !== b) around[v].delete(t);
        T[t] = null;
      } else {
        T[t] = T[t].map((v) => (v === b ? a : v));
        around[a].add(t);
      }
    }
    around[b].clear();
    age[a]++;
    for (const v of next(a)) push(a, v);
  }
  const map = new Int32Array(P.length).fill(-1);
  const out = { pts: [], tris: [] };
  for (const t of T) {
    if (!t) continue;
    out.tris.push(
      t.map((v) => {
        if (map[v] < 0) map[v] = out.pts.push(P[v]) - 1;
        return map[v];
      }),
    );
  }
  return out;
}
