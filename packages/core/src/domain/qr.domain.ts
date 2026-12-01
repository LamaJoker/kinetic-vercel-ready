/**
 * Encodeur QR minimal (ISO/IEC 18004), sans dépendance : sert au lien d'invitation
 * de la page Amis (une URL d'une soixantaine de caractères).
 *
 * Volontairement réduit : mode octets (UTF-8), niveau de correction M (~15 % de
 * modules abîmés tolérés), versions 1 à 10 (jusqu'à 213 octets). Le masque est choisi
 * par la règle de pénalité de la norme, ou imposé (tests).
 *
 * Testé dans tests/domain/qr.domain.test.ts : vecteur Reed-Solomon de référence,
 * matrices identiques à une implémentation de référence, relecture complète.
 *
 * Pur — aucune dépendance d'E/S.
 */

/** Matrice carrée : `true` = module sombre. Indexée [y][x]. */
export type QrMatrix = boolean[][];

export const QR_MIN_VERSION = 1;
export const QR_MAX_VERSION = 10;

/** Codes de correction par bloc et nombre de blocs (niveau M), versions 1 à 10. */
const ECC_PER_BLOCK_M = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26] as const;
const BLOCKS_M = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5] as const;
/** Bits du niveau M dans l'information de format. */
const FORMAT_BITS_M = 0;

// ─── Corps de Galois GF(256), polynôme 0x11D ────────────────────────────────

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j]!, root);
      if (j + 1 < degree) result[j] = result[j]! ^ result[j + 1]!;
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

/** Codes de correction Reed-Solomon de `data` (`degree` octets). */
export function qrReedSolomon(data: readonly number[], degree: number): number[] {
  const divisor = rsDivisor(degree);
  const result = new Array<number>(degree).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift()!;
    result.push(0);
    for (let i = 0; i < degree; i++) result[i] = result[i]! ^ gfMul(divisor[i]!, factor);
  }
  return result;
}

// ─── Capacités ───────────────────────────────────────────────────────────────

function rawDataModules(ver: number): number {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}

/** Octets de données utiles (niveau M) d'une version. */
export function qrDataCapacity(ver: number): number {
  return Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK_M[ver - 1]! * BLOCKS_M[ver - 1]!;
}

/** Octets UTF-8 d'une chaîne. */
export function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

/** Plus petite version qui contient `byteCount` octets (null si trop long). */
export function qrVersionFor(byteCount: number): number | null {
  for (let v = QR_MIN_VERSION; v <= QR_MAX_VERSION; v++) {
    const countBits = v <= 9 ? 8 : 16;
    if (4 + countBits + byteCount * 8 <= qrDataCapacity(v) * 8) return v;
  }
  return null;
}

/** Positions des motifs d'alignement d'une version. */
export function qrAlignmentPositions(ver: number): number[] {
  if (ver === 1) return [];
  const size = ver * 4 + 17;
  const numAlign = Math.floor(ver / 7) + 2;
  const step = Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result = [6];
  for (let pos = size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
  return result;
}

// ─── Données → mots de code (avec correction, entrelacés) ────────────────────

function dataCodewords(bytes: readonly number[], ver: number): number[] {
  const capacityBits = qrDataCapacity(ver) * 8;
  const bits: number[] = [];
  const push = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4); // mode octets
  push(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacityBits - bits.length)); // terminateur
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacityBits; pad ^= 0xec ^ 0x11) push(pad, 8);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]!;
    out.push(b);
  }
  return out;
}

function interleave(data: readonly number[], ver: number): number[] {
  const numBlocks = BLOCKS_M[ver - 1]!;
  const eccLen = ECC_PER_BLOCK_M[ver - 1]!;
  const raw = Math.floor(rawDataModules(ver) / 8);
  const numShort = numBlocks - (raw % numBlocks);
  const shortLen = Math.floor(raw / numBlocks);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
    k += dat.length;
    const ecc = qrReedSolomon(dat, eccLen);
    if (i < numShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const out: number[] = [];
  for (let i = 0; i < blocks[0]!.length; i++) {
    blocks.forEach((block, j) => {
      if (i !== shortLen - eccLen || j >= numShort) out.push(block[i]!);
    });
  }
  return out;
}

// ─── Matrice ─────────────────────────────────────────────────────────────────

/** Information de format (niveau M, masque) : 15 bits avec BCH et masque XOR. */
export function qrFormatBits(mask: number): number {
  const data = (FORMAT_BITS_M << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** Information de version (versions ≥ 7) : 18 bits avec BCH. */
export function qrVersionBits(ver: number): number {
  let rem = ver;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (ver << 12) | rem;
}

const bit = (x: number, i: number): boolean => ((x >>> i) & 1) !== 0;

class Grid {
  readonly modules: QrMatrix;
  readonly fn: boolean[][];
  constructor(readonly size: number) {
    this.modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.fn = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }
  set(x: number, y: number, dark: boolean): void {
    this.modules[y]![x] = dark;
    this.fn[y]![x] = true;
  }
}

function drawFormat(g: Grid, mask: number): void {
  const bits = qrFormatBits(mask);
  const s = g.size;
  for (let i = 0; i <= 5; i++) g.set(8, i, bit(bits, i));
  g.set(8, 7, bit(bits, 6));
  g.set(8, 8, bit(bits, 7));
  g.set(7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i++) g.set(14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i++) g.set(s - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i++) g.set(8, s - 15 + i, bit(bits, i));
  g.set(8, s - 8, true); // module sombre fixe
}

function drawFunctionPatterns(g: Grid, ver: number): void {
  const s = g.size;
  for (let i = 0; i < s; i++) {
    g.set(6, i, i % 2 === 0);
    g.set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [s - 4, 3],
    [3, s - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < s && y >= 0 && y < s) g.set(x, y, dist !== 2 && dist !== 4);
      }
    }
  }
  const pos = qrAlignmentPositions(ver);
  const last = pos.length - 1;
  pos.forEach((py, i) => {
    pos.forEach((px, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          g.set(px + dx, py + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    });
  });
  drawFormat(g, 0); // réserve les modules (réécrits avec le vrai masque)
  if (ver >= 7) {
    const bits = qrVersionBits(ver);
    for (let i = 0; i < 18; i++) {
      const a = s - 11 + (i % 3);
      const b = Math.floor(i / 3);
      g.set(a, b, bit(bits, i));
      g.set(b, a, bit(bits, i));
    }
  }
}

/** Ordre de lecture des modules de données (colonnes de 2, en zigzag). */
export function qrDataPositions(fn: readonly (readonly boolean[])[]): Array<[number, number]> {
  const s = fn.length;
  const out: Array<[number, number]> = [];
  for (let right = s - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < s; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? s - 1 - vert : vert;
        if (!fn[y]![x]) out.push([x, y]);
      }
    }
  }
  return out;
}

/** Vrai si le masque `mask` inverse le module (x, y). */
export function qrMaskHit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function lines(m: QrMatrix): boolean[][] {
  const cols = m.map((_, x) => m.map((row) => row[x]!));
  return [...m, ...cols];
}

const FINDER_A = [true, false, true, true, true, false, true, false, false, false, false];
const FINDER_B = [false, false, false, false, true, false, true, true, true, false, true];

/** Pénalité de la norme (règles 1 à 4) : le masque le plus bas est retenu. */
export function qrPenalty(m: QrMatrix): number {
  const s = m.length;
  let score = 0;
  for (const line of lines(m)) {
    let run = 1;
    for (let i = 1; i <= s; i++) {
      if (i < s && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    for (let i = 0; i + 11 <= s; i++) {
      const hitA = FINDER_A.every((v, k) => line[i + k] === v);
      const hitB = FINDER_B.every((v, k) => line[i + k] === v);
      if (hitA || hitB) score += 40;
    }
  }
  for (let y = 0; y + 1 < s; y++) {
    for (let x = 0; x + 1 < s; x++) {
      const c = m[y]![x];
      if (c === m[y]![x + 1] && c === m[y + 1]![x] && c === m[y + 1]![x + 1]) score += 3;
    }
  }
  const dark = m.reduce((n, row) => n + row.filter(Boolean).length, 0);
  const total = s * s;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

/**
 * Matrice QR de `text` (UTF-8, niveau M). `null` si le texte dépasse la version 10.
 * `mask` (0–7) impose le masque ; sinon le meilleur selon la pénalité.
 */
export function encodeQr(text: string, mask?: number): QrMatrix | null {
  const bytes = utf8Bytes(text);
  const ver = qrVersionFor(bytes.length);
  if (ver === null) return null;
  const size = ver * 4 + 17;
  const codewords = interleave(dataCodewords(bytes, ver), ver);

  const base = new Grid(size);
  drawFunctionPatterns(base, ver);
  const positions = qrDataPositions(base.fn);
  positions.forEach(([x, y], i) => {
    const byte = codewords[i >>> 3];
    base.modules[y]![x] = byte !== undefined && bit(byte, 7 - (i & 7));
  });

  const withMask = (k: number): QrMatrix => {
    const g = new Grid(size);
    base.modules.forEach((row, y) => row.forEach((v, x) => (g.modules[y]![x] = v)));
    base.fn.forEach((row, y) => row.forEach((v, x) => (g.fn[y]![x] = v)));
    for (const [x, y] of positions) if (qrMaskHit(k, x, y)) g.modules[y]![x] = !g.modules[y]![x];
    drawFormat(g, k);
    return g.modules;
  };

  if (mask !== undefined && Number.isInteger(mask) && mask >= 0 && mask <= 7) {
    return withMask(mask);
  }
  let best: QrMatrix | null = null;
  let bestScore = Infinity;
  for (let k = 0; k < 8; k++) {
    const candidate = withMask(k);
    const score = qrPenalty(candidate);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/**
 * SVG du QR (modules sombres en un seul chemin, `currentColor` sur fond blanc) avec une
 * marge de `border` modules. Chaîne sûre : seuls des nombres y sont insérés.
 */
export function qrSvg(matrix: QrMatrix, label: string, border = 4): string {
  const n = matrix.length + border * 2;
  let d = '';
  matrix.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) d += `M${x + border} ${y + border}h1v1h-1z`;
    }),
  );
  const safeLabel = label.replace(/[^\p{L}\p{N} '’.,:-]/gu, '');
  return (
    `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="${safeLabel}">` +
    `<rect width="${n}" height="${n}" fill="#ffffff"/>` +
    `<path fill="#000000" d="${d}"/></svg>`
  );
}
