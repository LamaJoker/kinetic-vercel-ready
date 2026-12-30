/**
 * Cadrage de la photo de profil (lib/avatar-crop.ts) : le cadre ne sort jamais de l'image, la
 * photo suit le doigt, le zoom garde sous les doigts ce qui s'y trouve, et l'image gardée est un
 * JPEG de 256 points assez léger pour voyager avec les sauvegardes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_ZOOM,
  clampCrop,
  cropPicture,
  cropStyle,
  panCrop,
  zoomCrop,
  type Crop,
} from '../../apps/web/src/lib/avatar-crop.js';

const WIDE = { width: 3000, height: 2000 };
const TALL = { width: 900, height: 1600 };
const CENTER: Crop = { x: 0.5, y: 0.5, zoom: 1 };

/** Bords du cadre, en points de l'image. */
function frame(crop: Crop, image: { width: number; height: number }) {
  const side = Math.min(image.width, image.height) / crop.zoom;
  const left = crop.x * image.width - side / 2;
  const top = crop.y * image.height - side / 2;
  return { left, top, right: left + side, bottom: top + side, side };
}

describe('le cadre reste dans l’image', () => {
  it('au plus large : tout le petit côté, et seul le grand côté se déplace', () => {
    expect(clampCrop({ x: 0, y: 0, zoom: 1 }, WIDE)).toEqual({ x: 1 / 3, y: 0.5, zoom: 1 });
    expect(clampCrop({ x: 1, y: 1, zoom: 1 }, TALL)).toEqual({
      x: 0.5,
      y: 1 - 900 / 3200,
      zoom: 1,
    });
  });

  it('quels que soient le zoom, le déplacement et la forme de l’image', () => {
    for (const image of [WIDE, TALL, { width: 500, height: 500 }, { width: 4000, height: 300 }])
      for (const zoom of [0, 0.4, 1, 1.7, 3.9, 4, 12])
        for (const [x, y] of [
          [-1, 2],
          [0, 0],
          [0.5, 0.5],
          [0.9, 0.1],
          [3, -3],
        ]) {
          const crop = clampCrop({ x: x!, y: y!, zoom }, image);
          const f = frame(crop, image);
          const label = JSON.stringify({ image, zoom, x, y });
          expect(f.left, label).toBeGreaterThanOrEqual(-1e-6);
          expect(f.top, label).toBeGreaterThanOrEqual(-1e-6);
          expect(f.right, label).toBeLessThanOrEqual(image.width + 1e-6);
          expect(f.bottom, label).toBeLessThanOrEqual(image.height + 1e-6);
          expect(crop.zoom).toBeGreaterThanOrEqual(1);
          expect(crop.zoom).toBeLessThanOrEqual(MAX_ZOOM);
        }
  });
});

describe('déplacer et zoomer', () => {
  it('l’image suit le doigt : vers la gauche, on voit plus à droite, de la même distance', () => {
    const before = frame(CENTER, WIDE);
    const after = frame(panCrop(CENTER, WIDE, -0.1, 0), WIDE);
    expect(after.left - before.left).toBeCloseTo(0.1 * before.side, 6);
    expect(after.top).toBeCloseTo(before.top, 6); // déjà au plus haut : rien à voir de plus
  });

  it('zoomée, la même distance du doigt déplace moins l’image', () => {
    const near = { ...CENTER, zoom: 2 };
    const moved = frame(panCrop(near, WIDE, 0.1, 0.1), WIDE);
    expect(frame(near, WIDE).left - moved.left).toBeCloseTo(100, 6);
    expect(frame(near, WIDE).top - moved.top).toBeCloseTo(100, 6);
  });

  it('le point sous les doigts y reste', () => {
    const at = (crop: Crop, px: number, py: number) => {
      const f = frame(crop, WIDE);
      return [f.left + (px + 0.5) * f.side, f.top + (py + 0.5) * f.side];
    };
    const start = { x: 0.5, y: 0.5, zoom: 1.5 };
    const [x, y] = at(start, 0.2, -0.15);
    const closer = at(zoomCrop(start, WIDE, 3, 0.2, -0.15), 0.2, -0.15);
    expect(closer[0]).toBeCloseTo(x!, 6);
    expect(closer[1]).toBeCloseTo(y!, 6);
  });

  it('dézoomer près d’un bord ramène le cadre dans l’image', () => {
    const corner = clampCrop({ x: 0, y: 0, zoom: 4 }, WIDE);
    expect(zoomCrop(corner, WIDE, 1)).toEqual({ x: 1 / 3, y: 0.5, zoom: 1 });
  });
});

describe('place à l’écran', () => {
  it('l’image couvre exactement le cadre, dans les deux sens', () => {
    expect(cropStyle(CENTER, WIDE)).toBe('max-width:none;width:150%;left:-25%;top:0%');
    expect(cropStyle(CENTER, TALL)).toBe('max-width:none;width:100%;left:0%;top:-38.89%');
    expect(cropStyle({ x: 0.5, y: 0.5, zoom: 2 }, WIDE)).toBe(
      'max-width:none;width:300%;left:-100%;top:-50%',
    );
  });
});

describe('image gardée', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Canevas dont la taille du JPEG dépend de la qualité demandée. */
  function fakeCanvas(charsAt: (quality: number) => number, made = 'image/jpeg') {
    const drawn: unknown[][] = [];
    const asked: { type: string; quality: number; size: number[] }[] = [];
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: (...a: unknown[]) => drawn.push(a) }),
      toDataURL: (type: string, quality: number) => {
        asked.push({ type, quality, size: [canvas.width, canvas.height] });
        return `data:${made};base64,`.padEnd(charsAt(quality), 'A');
      },
    };
    vi.stubGlobal('document', { createElement: () => canvas });
    return { drawn, asked, canvas };
  }
  const image = { naturalWidth: 3000, naturalHeight: 2000 } as HTMLImageElement;

  it('garde la partie cadrée, réduite à 256 points', () => {
    const { drawn, asked, canvas } = fakeCanvas(() => 9_000);
    expect(cropPicture(image, { x: 0.5, y: 0.5, zoom: 2 })).toHaveLength(9_000);
    expect(drawn).toEqual([[image, 1000, 500, 1000, 1000, 0, 0, 256, 256]]);
    expect(asked).toEqual([{ type: 'image/jpeg', quality: 0.86, size: [256, 256] }]);
    expect([canvas.width, canvas.height]).toEqual([0, 0]); // mémoire rendue
  });

  it('baisse la qualité tant que l’image pèse plus de 30 Ko', () => {
    const { asked } = fakeCanvas((quality) => Math.round(quality * 60_000));
    expect(cropPicture(image, CENTER).length).toBeLessThanOrEqual(40_000);
    expect(asked.map((a) => a.quality)).toEqual([0.86, 0.74, 0.6]);
  });

  it('navigateur sans JPEG, qui rend un PNG : refusée, jamais gardée comme si elle était bonne', () => {
    const { canvas } = fakeCanvas(() => 9_000, 'image/png');
    expect(() => cropPicture(image, CENTER)).toThrow('JPEG impossible');
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });
});
