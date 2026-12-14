/**
 * Courbe simple (style Santé iOS) : géométrie partagée avec la courbe e1RM de
 * Progression, trait lissé, aire en fondu, grille à droite, dates aux bouts, et
 * données du parcours au doigt (x-scrub). Couleur du trait : currentColor de la
 * classe text-kinetic-neon (x-svg retire les attributs style).
 */
import type { ScrubData } from './chart-scrub';
import { smoothPath } from './smooth-path';

/** Géométrie de la courbe e1RM (viewBox 320 × 172), partagée par le tracé et le parcours au doigt. */
export function forceChartGeometry(pts: ReadonlyArray<{ x: number; y: number }>) {
  const W = 320,
    H = 172,
    padL = 4,
    padR = 38,
    padT = 10,
    padB = 22;
  const minX = pts[0]?.x ?? 0,
    maxX = pts.at(-1)?.x ?? 0;
  const ys = pts.map((p) => p.y);
  const rawMin = Math.min(...ys),
    rawMax = Math.max(...ys);
  // Graduations « rondes » : pas de 1, 2, 2,5 ou 5 × 10^n, 3 intervalles.
  const span = Math.max(1, rawMax - rawMin);
  const rough = span / 3;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? 10 * mag;
  const minY = Math.floor(rawMin / step) * step;
  const maxY = Math.max(minY + step, Math.ceil(rawMax / step) * step);
  const dx = Math.max(1, maxX - minX),
    dy = maxY - minY;
  const plotW = W - padL - padR,
    plotH = H - padT - padB;
  const sx = (x: number) => padL + ((x - minX) / dx) * plotW;
  const sy = (y: number) => padT + plotH - ((y - minY) / dy) * plotH;
  return { W, H, padL, padR, padT, padB, plotH, rawMax, step, minY, maxY, sx, sy, ys };
}

export interface LinePoint {
  /** Abscisse (ms) et valeur. */
  x: number;
  y: number;
  /** Date et valeur affichées dans la bulle. */
  label: string;
  value: string;
}

/** SVG et parcours d'une courbe ; vides sous 2 points. */
export function lineChart(
  pts: readonly LinePoint[],
  tick: (v: number) => string,
): { svg: string; scrub: ScrubData | null } {
  if (pts.length < 2) return { svg: '', scrub: null };
  const { W, H, padL, padR, padT, plotH, step, minY, maxY, sx, sy } = forceChartGeometry(pts);
  const f = (n: number) => n.toFixed(1);
  let grid = '';
  for (let v = minY; v <= maxY + step / 2; v += step) {
    const y = f(sy(v));
    grid += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity="0.18" vector-effect="non-scaling-stroke"${v > minY ? ' stroke-dasharray="2 3"' : ''}/><text x="${W - padR + 6}" y="${y}" fill="currentColor" font-size="11" dominant-baseline="middle">${tick(v)}</text>`;
  }
  const xy = pts.map((p) => [sx(p.x), sy(p.y)] as const);
  const line = smoothPath(xy);
  const base = f(padT + plotH);
  const [lx, ly] = xy.at(-1)!;
  const dates = `<text x="${padL}" y="${H - 4}" fill="currentColor" font-size="11">${pts[0]!.label}</text><text x="${W - padR}" y="${H - 4}" fill="currentColor" font-size="11" text-anchor="end">${pts.at(-1)!.label}</text>`;
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-hidden="true">${grid}<g class="text-kinetic-neon"><path d="${line} L${f(lx)} ${base} L${f(xy[0]![0])} ${base}Z" fill="currentColor" fill-opacity="0.12"/><path d="${line}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${f(lx)}" cy="${f(ly)}" r="4" fill="currentColor"/></g>${dates}</svg>`;
  return {
    svg,
    scrub: {
      w: W,
      h: H,
      top: padT,
      bottom: padT + plotH,
      points: pts.map((p, i) => ({ x: xy[i]![0], y: xy[i]![1], label: p.label, value: p.value })),
    },
  };
}
