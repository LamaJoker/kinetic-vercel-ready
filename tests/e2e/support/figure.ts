/** Mannequin 3D des fiches et de la routine guidée : est-il dessiné, a-t-il bougé ? */
import { expect, type Locator, type Page } from '@playwright/test';

/** Appareil sans 3D (très vieux téléphone, 3D coupée) : à appeler avant d'ouvrir l'app. */
export async function refuse3d(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: never[]) {
      return /webgl/.test(args[0]!) ? null : Reflect.apply(real, this, args);
    } as typeof real;
  });
}

/** Image réduite : points peints, et une empreinte qui change dès que la pose ou la vue change. */
export function picture(canvas: Locator): Promise<{ painted: number; print: number }> {
  return canvas.evaluate((el) => {
    const side = 96;
    const small = Object.assign(document.createElement('canvas'), { width: side, height: side });
    const pen = small.getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(el as HTMLCanvasElement, 0, 0, side, side);
    const { data } = pen.getImageData(0, 0, side, side);
    let painted = 0;
    let print = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! > 200) painted++;
      print = (print * 31 + data[i]! + data[i + 1]! + data[i + 3]!) | 0;
    }
    return { painted, print };
  });
}

/** Le mannequin est dessiné (au moins un vingtième du cadre). */
export async function expectFigure(canvas: Locator): Promise<void> {
  await expect(canvas).toBeVisible();
  await expect.poll(async () => (await picture(canvas)).painted).toBeGreaterThan(96 * 96 * 0.05);
}

/**
 * Descend jusqu'au mannequin et attend qu'il soit dessiné. Une page qui s'ouvre se remplit
 * au-dessus de lui, puis l'app la remet en haut, sauf après un geste : on y redescend.
 */
export async function scrollToFigure(canvas: Locator): Promise<void> {
  await expect(async () => {
    await canvas.scrollIntoViewIfNeeded();
    expect((await picture(canvas)).painted).toBeGreaterThan(96 * 96 * 0.05);
  }).toPass({ timeout: 15_000 });
}

/** Figure immobile : la même image deux fois de suite, à 300 ms d'écart ; renvoie son empreinte. */
export async function still(canvas: Locator): Promise<number> {
  let last = 0;
  await expect(async () => {
    const before = (await picture(canvas)).print;
    await canvas.page().waitForTimeout(300);
    last = (await picture(canvas)).print;
    expect(last).toBe(before);
  }).toPass();
  return last;
}

/** Silhouette, un caractère par point ; `flip` : vue dans un miroir. */
export function outline(canvas: Locator, flip = false): Promise<string> {
  return canvas.evaluate((el, mirrored) => {
    const side = 96;
    const small = Object.assign(document.createElement('canvas'), { width: side, height: side });
    const pen = small.getContext('2d', { willReadFrequently: true })!;
    if (mirrored) pen.setTransform(-1, 0, 0, 1, side, 0);
    pen.drawImage(el as HTMLCanvasElement, 0, 0, side, side);
    const { data } = pen.getImageData(0, 0, side, side);
    let points = '';
    for (let i = 3; i < data.length; i += 4) points += data[i]! > 128 ? '1' : '0';
    return points;
  }, flip);
}

/** Part des points qui diffèrent entre deux silhouettes (0 : les mêmes). */
export const difference = (a: string, b: string): number =>
  [...a].filter((point, i) => point !== b[i]).length / a.length;
