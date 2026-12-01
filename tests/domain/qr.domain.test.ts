/**
 * Encodeur QR maison (lien d'invitation, page Amis).
 *
 * Références : matrices produites par la bibliothèque Python `qrcode` (8.x, mode octets,
 * niveau M, masque imposé, sans marge), recopiées ici ; vecteur Reed-Solomon de
 * l'exemple classique « HELLO WORLD » 1-M. Une relecture indépendante (zigzag,
 * démasquage, désentrelacement) vérifie aussi que le texte se relit à l'identique.
 */
import { describe, expect, it } from 'vitest';
import {
  encodeQr,
  qrAlignmentPositions,
  qrDataCapacity,
  qrDataPositions,
  qrFormatBits,
  qrMaskHit,
  qrPenalty,
  qrReedSolomon,
  qrSvg,
  qrVersionBits,
  qrVersionFor,
  utf8Bytes,
  type QrMatrix,
} from '@kinetic/core';

/** Matrices de référence (lignes en hexadécimal, bit de poids fort = module de gauche). */
const REFERENCE: ReadonlyArray<{ text: string; mask: number; version: number; rows: string[] }> = [
  {
    text: 'KINETIC',
    mask: 2,
    version: 1,
    rows: [
      '1fcc7f',
      '104341',
      '17515d',
      '175c5d',
      '17595d',
      '105241',
      '1fd57f',
      '1c00',
      '17ce7c',
      'ea7e0',
      '9d96e',
      '148fdf',
      '1ec925',
      '1d28',
      '1fca82',
      '10580f',
      '1756b6',
      '175bec',
      '175d4c',
      '1047ec',
      '1fd10e',
    ],
  },
  {
    text: 'https://kinetic.example/amis?invite=ABCD2345',
    mask: 5,
    version: 4,
    rows: [
      '1fce4447f',
      '105dd8d41',
      '17549c05d',
      '17542015d',
      '1748ac15d',
      '104e11041',
      '1fd55557f',
      '1044400',
      '1053f94ce',
      '8b67661e',
      'a5635816',
      'e29614fe',
      '2e6fde72',
      'c135172f',
      '1e4e421f6',
      '1398e209d',
      '2dd5e1b1',
      '13a03fa4d',
      '1fdbe236d',
      '161d8ca1d',
      '7eb11e2a',
      '16a65dfbc',
      '16d9f944e',
      '1699c03c4',
      '1c7e333f0',
      '1977117',
      '1fc4f4b56',
      '104f0131c',
      '1747069fb',
      '1742d17b9',
      '1740ddab7',
      '1049b363c',
      '1fde4b566',
    ],
  },
  {
    text: 'Amis é💪 ok',
    mask: 0,
    version: 1,
    rows: [
      '1fcb7f',
      '105b41',
      '17405d',
      '17465d',
      '175d5d',
      '104e41',
      '1fd57f',
      '500',
      '154412',
      '169f97',
      '9476f',
      '1011c0',
      '196ec1',
      '1b7e',
      '1fc38f',
      '1042d3',
      '1759da',
      '174baa',
      '175d29',
      '1043ea',
      '1fd413',
    ],
  },
  {
    text: 'https://kinetic.example/amis?invite=ABCD2345&xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    mask: 3,
    version: 8,
    rows: [
      '1fddd60ac117f',
      '105b6b494ff41',
      '1743ff0adbb5d',
      '175810ac6fa5d',
      '1747e27c1a85d',
      '1049b3c471c41',
      '1fd555555557f',
      '19f2c7e5100',
      '16eb31ff06a4b',
      '1e3d12c2c18cd',
      '155125194f840',
      '13350ffe71c5f',
      '10f88a7069125',
      '1f385d2e19e95',
      'fe050d4e8576',
      '123ce8a53e7f1',
      '12d47686b071f',
      'a87f401ac32f',
      '1550500f94e2b',
      'e90c493299ea',
      'cd3b9ab8ec29',
      'ab3eca418f2',
      'ffbd17dcf3f0',
      '1d1e0f4653f14',
      '135b24d46b354',
      '111e6bc41af16',
      '9fa10fcf97f6',
      '1625436f3c580',
      'ff0d92ab04ee',
      '9af4d478e101',
      '12d33959b4dcb',
      '1ba522f3e5348',
      '1167edbf069d8',
      '17133632c1aa2',
      '4d856d4fb90',
      '1f04df56d327c',
      'f669fe4abaf4',
      '2433041acd1',
      '8c8a68071792',
      'e368d0d3e589',
      '1c77027eb05ff',
      '1cce45ac310',
      '1fd5dad794d5b',
      '10597f45c7318',
      '174054ff06bf8',
      '17587844e193f',
      '17587f445cab3',
      '104ad66253dac',
      '1fd7170c6b387',
    ],
  },
  {
    text: 'yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy',
    mask: 6,
    version: 10,
    rows: [
      '1fd365155555e7f',
      '10503771ac1aa41',
      '175d4b4c0ac1e5d',
      '174930efdfffa5d',
      '175cf657f1c725d',
      '1045ac5c4ac1c41',
      '1fd55555555557f',
      '7d8446b0400',
      '13f14fe7c71c697',
      'c11f6f3ffffff2',
      'aeb9d5f06b05b7',
      '1004562bb06b266',
      'a5376335555452',
      '5b5e422db6db60',
      '3d156cfb06b36c',
      '11126f2a222202d',
      '77fd40471c70c0',
      'b030c576db6dbb',
      '4717962222125',
      '199ad54786b04bd',
      'b5900e5071c61b',
      'fa04c33bfffff2',
      '94e88dfc6b05b7',
      'c0b012a806b266',
      '7db45c14555452',
      '6b4d17aeb6db60',
      '1df8d9bfd06b3fc',
      '11a0b0c622211f',
      '95c0b8571c7350',
      'f13de1c6db6d1b',
      '1ffb4097e2221f5',
      'f9f798186b061d',
      '18da50f8071c4cb',
      '1d3197d3ffffdf1',
      '107f421846b04c6',
      '6112234306b0c4',
      '18481bcf9555683',
      '1411e63bdb6d960',
      '1c458b7af06b21c',
      '50342caa22228f',
      '10eb8205b1c7210',
      '182736176db6fbb',
      '9d0cc516222055',
      '142fd881b6b061d',
      'd785268671c4cb',
      '1cbf7c33ffffdf2',
      '14f59318c6b04c7',
      '1f2980ec706b0c6',
      '6a0f4fd5557f2',
      '18ce7c5b6db10',
      '1fd178f5706b15c',
      '105849c4622211f',
      '175e5d7ff1c71f0',
      '175ef54eadb6c68',
      '1743a1a96222157',
      '104ceb26c6b076f',
      '1fdcd622871c468',
    ],
  },
];

function toRows(m: QrMatrix): string[] {
  return m.map((row) => BigInt('0b' + row.map((v) => (v ? '1' : '0')).join('')).toString(16));
}

/** Masque des modules de fonction, reconstruit indépendamment de l'encodeur. */
function functionMask(ver: number): boolean[][] {
  const s = ver * 4 + 17;
  const fn = Array.from({ length: s }, () => new Array<boolean>(s).fill(false));
  const mark = (x: number, y: number): void => {
    if (x >= 0 && y >= 0 && x < s && y < s) fn[y]![x] = true;
  };
  for (const [cx, cy] of [
    [0, 0],
    [s - 7, 0],
    [0, s - 7],
  ])
    for (let y = -1; y <= 7; y++) for (let x = -1; x <= 7; x++) mark(cx! + x, cy! + y);
  const pos = qrAlignmentPositions(ver);
  for (const ay of pos)
    for (const ax of pos) {
      if (fn[ay]![ax]) continue;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) mark(ax + x, ay + y);
    }
  for (let i = 0; i < s; i++) {
    mark(6, i);
    mark(i, 6);
  }
  for (let i = 0; i < 9; i++) {
    mark(8, i);
    mark(i, 8);
  }
  for (let i = 0; i < 8; i++) {
    mark(s - 1 - i, 8);
    mark(8, s - 1 - i);
  }
  if (ver >= 7)
    for (let i = 0; i < 18; i++) {
      mark(s - 11 + (i % 3), Math.floor(i / 3));
      mark(Math.floor(i / 3), s - 11 + (i % 3));
    }
  return fn;
}

const BLOCKS: Record<number, [number, number]> = {
  1: [1, 10],
  4: [2, 18],
  8: [4, 22],
  10: [5, 26],
};

/** Relecture : modules → octets du message (une seule version de blocs testée par cas). */
function decode(m: QrMatrix, mask: number): string {
  const s = m.length;
  const ver = (s - 17) / 4;
  const bits: number[] = [];
  for (const [x, y] of qrDataPositions(functionMask(ver)))
    bits.push(m[y]![x] !== qrMaskHit(mask, x, y) ? 1 : 0);
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const [numBlocks, eccLen] = BLOCKS[ver]!;
  const total = Math.floor(bits.length / 8);
  const shortLen = Math.floor(total / numBlocks);
  const numShort = numBlocks - (total % numBlocks);
  const blocks: number[][] = Array.from({ length: numBlocks }, () => []);
  let k = 0;
  for (let i = 0; i < shortLen + 1; i++)
    for (let j = 0; j < numBlocks; j++) {
      if (i === shortLen - eccLen && j < numShort) continue;
      blocks[j]!.push(bytes[k++]!);
    }
  const data: number[] = [];
  for (const b of blocks) {
    const dat = b.slice(0, b.length - eccLen);
    expect(qrReedSolomon(dat, eccLen)).toEqual(b.slice(b.length - eccLen));
    data.push(...dat);
  }
  const stream = data.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (b >> i) & 1));
  const read = (from: number, len: number): number =>
    stream.slice(from, from + len).reduce((a, b) => (a << 1) | b, 0);
  expect(read(0, 4)).toBe(0b0100);
  const countLen = ver <= 9 ? 8 : 16;
  const count = read(4, countLen);
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(read(4 + countLen + i * 8, 8));
  return new TextDecoder().decode(new Uint8Array(out));
}

describe('encodeur QR', () => {
  it('Reed-Solomon : vecteur « HELLO WORLD » 1-M', () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(qrReedSolomon(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it('information de format et de version (BCH)', () => {
    // Tables de la norme : M + masque 0 → 101010000010010 ; version 7 → 000111110010010100.
    expect(qrFormatBits(0)).toBe(0b101010000010010);
    expect(qrFormatBits(5)).toBe(0b100000011001110);
    expect(qrVersionBits(7)).toBe(0b000111110010010100);
  });

  it('capacités et choix de version', () => {
    expect(qrDataCapacity(1)).toBe(16);
    expect(qrDataCapacity(10)).toBe(216);
    expect(qrVersionFor(14)).toBe(1);
    expect(qrVersionFor(15)).toBe(2);
    expect(qrVersionFor(213)).toBe(10);
    expect(qrVersionFor(214)).toBeNull();
    expect(encodeQr('z'.repeat(214))).toBeNull();
    expect(qrAlignmentPositions(1)).toEqual([]);
    expect(qrAlignmentPositions(7)).toEqual([6, 22, 38]);
  });

  it('UTF-8 sur 1 à 4 octets', () => {
    expect(utf8Bytes('aé€💪')).toEqual([
      0x61, 0xc3, 0xa9, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x92, 0xaa,
    ]);
  });

  for (const ref of REFERENCE) {
    it(`identique à la référence : v${ref.version}, masque ${ref.mask}, ${ref.text.length} caractères`, () => {
      const m = encodeQr(ref.text, ref.mask)!;
      expect(m.length).toBe(ref.version * 4 + 17);
      expect(toRows(m)).toEqual(ref.rows);
      expect(decode(m, ref.mask)).toBe(ref.text);
    });
  }

  it('masque automatique : pénalité minimale, texte relu', () => {
    const text = 'https://kinetic.example/amis?invite=ABCD2345';
    const auto = encodeQr(text)!;
    const scores = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => qrPenalty(encodeQr(text, k)!));
    expect(qrPenalty(auto)).toBe(Math.min(...scores));
    const mask = scores.indexOf(Math.min(...scores));
    expect(decode(auto, mask)).toBe(text);
    // Masque hors bornes : ignoré (choix automatique).
    expect(toRows(encodeQr(text, 9)!)).toEqual(toRows(auto));
  });

  it('SVG : un seul chemin, aucun texte libre injecté', () => {
    const svg = qrSvg(encodeQr('KINETIC', 0)!, 'Code <script>QR</script>', 2);
    expect(svg).toMatch(/^<svg viewBox="0 0 25 25" role="img" aria-label="Code scriptQRscript">/);
    expect(svg).not.toContain('<script');
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain('M2 2h1v1h-1z'); // coin du motif de repérage
  });
});
