/**
 * Tracé SVG lissé d'une courbe (poids corporel, croisement nutrition × poids) :
 * interpolation cubique monotone (Fritsch–Carlson) : la courbe
 * passe par chaque pesée sans jamais dépasser les valeurs réelles.
 */
export function smoothPath(coords: ReadonlyArray<readonly [number, number]>): string {
  const n = coords.length;
  if (n === 0) return '';
  const f = (v: number) => v.toFixed(1);
  if (n < 3) return coords.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join(' ');
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = coords[i + 1]![0] - coords[i]![0];
    d.push(h > 0 ? (coords[i + 1]![1] - coords[i]![1]) / h : 0);
  }
  const m: number[] = [d[0]!];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
  m.push(d[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  let path = `M${f(coords[0]![0])} ${f(coords[0]![1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = coords[i]!;
    const [x1, y1] = coords[i + 1]!;
    const h = x1 - x0;
    if (h <= 0) {
      path += ` L${f(x1)} ${f(y1)}`;
      continue;
    }
    path += ` C${f(x0 + h / 3)} ${f(y0 + (m[i]! * h) / 3)} ${f(x1 - h / 3)} ${f(y1 - (m[i + 1]! * h) / 3)} ${f(x1)} ${f(y1)}`;
  }
  return path;
}
