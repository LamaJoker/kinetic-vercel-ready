/** Images d'essai dessinées par le navigateur : aucune vraie photo dans le dépôt. */
import type { Page } from '@playwright/test';

/** JPEG de 800 × 400 points : moitié gauche rouge, moitié droite bleue. */
export async function twoColors(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [800, 400];
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#e02020';
    ctx.fillRect(0, 0, 400, 400);
    ctx.fillStyle = '#2040e0';
    ctx.fillRect(400, 0, 400, 400);
    return canvas.toDataURL('image/jpeg', 0.95).split(',')[1]!;
  });
  return Buffer.from(b64, 'base64');
}

/** Le même JPEG, avec des informations de prise de vue comme en écrit un téléphone. */
export function withExif(jpeg: Buffer, text: string): Buffer {
  const body = Buffer.from(`Exif\0\0${text}`, 'latin1');
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}
