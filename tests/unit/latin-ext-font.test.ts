/**
 * Police des lettres rares (apps/web/src/fonts/inter-latin-ext.woff2) : exactement les lettres
 * annoncées par styles.css, et jamais téléchargée pour un texte français.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const css = readFileSync(resolve(ROOT, 'apps/web/src/styles.css'), 'utf8');
const main = readFileSync(
  resolve(ROOT, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
);
const rare = readFileSync(resolve(ROOT, 'apps/web/src/fonts/inter-latin-ext.woff2'));

/** Lettres annoncées (`unicode-range`) par la règle @font-face qui utilise `file`. */
function announced(file: string): Set<number> {
  const face = css.split('@font-face').find((f) => f.includes(file))!;
  const range = /unicode-range:([^;]+);/.exec(face)![1]!;
  const out = new Set<number>();
  for (const [, from, to] of range.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/g)) {
    for (let c = parseInt(from!, 16); c <= parseInt(to ?? from!, 16); c++) out.add(c);
  }
  return out;
}

/** Table `cmap` d'un fichier WOFF2 (tables à la suite, compressées ensemble en Brotli). */
function cmapTable(font: Buffer): Buffer {
  expect(font.toString('latin1', 0, 4)).toBe('wOF2');
  const [CMAP, GLYF, LOCA, OTHER] = [0, 10, 11, 63];
  let at = 48;
  const varint = () => {
    let n = 0;
    for (;;) {
      const byte = font[at++]!;
      n = n * 128 + (byte & 127);
      if (byte < 128) return n;
    }
  };
  let offset = 0;
  let cmap: [number, number] | undefined;
  for (let left = font.readUInt16BE(12); left > 0; left--) {
    const flags = font[at++]!;
    const tag = flags & 63;
    if (tag === OTHER) at += 4;
    let length = varint();
    // glyf et loca : 3 = tel quel ; les autres tables : 0 = tel quel.
    const packed = tag === GLYF || tag === LOCA ? flags >> 6 !== 3 : flags >> 6 !== 0;
    if (packed) length = varint();
    if (tag === CMAP) cmap = [offset, offset + length];
    offset += length;
  }
  return brotliDecompressSync(font.subarray(at, at + font.readUInt32BE(20))).subarray(...cmap!);
}

/** Lettres dessinées par la police (sous-tables 4 et 12 de `cmap`). */
function drawn(font: Buffer): Set<number> {
  const cmap = cmapTable(font);
  const out = new Set<number>();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const t = cmap.subarray(cmap.readUInt32BE(8 + i * 8));
    if (t.readUInt16BE(0) === 12) {
      for (let g = 0; g < t.readUInt32BE(12); g++) {
        const [from, to] = [t.readUInt32BE(16 + g * 12), t.readUInt32BE(20 + g * 12)];
        for (let c = from; c <= to; c++) out.add(c);
      }
    } else if (t.readUInt16BE(0) === 4) {
      const segs = t.readUInt16BE(6);
      for (let s = 0; s < segs; s += 2) {
        const [to, from] = [t.readUInt16BE(14 + s), t.readUInt16BE(16 + segs + s)];
        const delta = t.readUInt16BE(16 + segs * 2 + s);
        const rangeAt = 16 + segs * 3 + s;
        const range = t.readUInt16BE(rangeAt);
        for (let c = from; c <= to && c < 0xffff; c++) {
          const glyph = range ? t.readUInt16BE(rangeAt + range + (c - from) * 2) : c;
          if (range ? glyph : (c + delta) & 0xffff) out.add(c);
        }
      }
    }
  }
  return out;
}

const letters = (codes: Iterable<number>) => String.fromCodePoint(...codes);
const missing = (text: string, ...from: Set<number>[]) =>
  [...new Set(text + text.toUpperCase())].filter(
    (c) => !from.some((set) => set.has(c.codePointAt(0)!)),
  );

describe('police des lettres rares', () => {
  const range = announced('fonts/inter-latin-ext.woff2');
  const inFile = drawn(rare);

  it('contient chaque lettre annoncée, et rien d’inutile', () => {
    expect(range.size).toBeGreaterThan(150);
    expect(letters([...range].filter((c) => !inFile.has(c)))).toBe('');
    // Espaces et caractères de service ajoutés par l'outil : sous U+0100.
    expect(letters([...inFile].filter((c) => c > 0xff && !range.has(c)))).toBe('');
    expect(rare.length).toBeLessThan(25 * 1024);
  });

  it('n’annonce aucune lettre de la police principale (« cœur » la téléchargeait)', () => {
    const principal = announced('inter-latin-wght-normal.woff2');
    expect(letters([...range].filter((c) => principal.has(c)))).toBe('');
    expect(missing('àâæçéèêëîïôœùûüÿ’«»…€', principal, range)).toEqual([]);
    expect(missing('àâæçéèêëîïôœùûü’«»…€', principal)).toEqual([]);
  });

  it.each([
    ['polonais', 'ąćęłńóśźż'],
    ['tchèque, slovaque', 'áäčďéěíĺľňóôŕřšťúůýž'],
    ['hongrois', 'áéíóöőúüű'],
    ['roumain', 'ăâîșțşţ'],
    ['croate, slovène, bosniaque', 'čćđšž'],
    ['turc, azéri', 'çğıöşüə'],
    ['langues baltes', 'āčēģīķļņšūžąęėįų'],
    ['langues nordiques', 'åäöæøðþýúíóáé'],
    ['maltais, gallois', 'ċġħżŵŷẁẃẅỳ'],
    ['kabyle', 'čḍɛǧɣḥṛṣṭẓ'],
    ['haoussa', 'ɓɗƙƴ'],
    ['pinyin', 'āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ'],
  ])('écrit un prénom %s avec la même police', (_langue, sample) => {
    expect(missing(sample, drawn(main), inFile).filter((c) => c.length === 1)).toEqual([]);
  });
});
