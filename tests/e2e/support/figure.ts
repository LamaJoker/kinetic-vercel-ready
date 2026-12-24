/** Mannequin 3D d'une fiche d'exercice : est-il dessiné, a-t-il bougé ? */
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
