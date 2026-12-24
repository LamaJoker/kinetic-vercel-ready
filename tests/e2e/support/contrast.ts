/**
 * tests/e2e/support/contrast.ts — contraste réel des textes, mesuré sur les pixels du fond.
 *
 * La règle « color-contrast » d'axe reste sans avis dès qu'un texte est posé sur un dégradé,
 * et Kinetic en met partout. Ici : couleur et place de chaque texte visible, puis image de la
 * page SANS ses textes ; le contraste WCAG est calculé entre les deux (médiane sous le texte).
 */
import type { Page } from '@playwright/test';

interface TextBox {
  text: string;
  color: string;
  opacity: number;
  /** Rapport exigé (WCAG AA) : 4,5, ou 3 pour un grand texte. */
  min: number;
  box: { x: number; y: number; width: number; height: number };
}

/** Textes visibles et actifs ; un émoji seul n'est pas un texte. */
const visibleTexts = (): TextBox[] => {
  const found: TextBox[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.textContent?.trim() ?? '';
    const el = node.parentElement;
    if (!el || !/[\p{L}\p{N}]/u.test(text)) continue;
    if (el.closest('.sr-only, script, style, option, :disabled, [aria-disabled="true"]')) continue;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = [...range.getClientRects()].find((r) => r.width > 3 && r.height > 3);
    if (!box) continue;
    // Recouvert par autre chose (barre d'onglets, feuille) : rien à lire ici.
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    if (!top || !(top.contains(el) || el.contains(top))) continue;
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    let opacity = 1;
    for (let e: Element | null = el; e; e = e.parentElement)
      opacity *= +getComputedStyle(e).opacity;
    found.push({
      text: text.slice(0, 40),
      color: style.webkitTextFillColor || style.color,
      opacity,
      min: size >= 24 || (size >= 18.66 && +style.fontWeight >= 700) ? 3 : 4.5,
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
    });
  }
  return found;
};

/** Textes sous le rapport exigé, d'après l'image de la page sans ses textes. */
const judge = async ({ png, texts }: { png: string; texts: TextBox[] }): Promise<string[]> => {
  const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const context = (width: number, height: number): OffscreenCanvasRenderingContext2D =>
    new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  const page = context(image.width, image.height);
  page.drawImage(image, 0, 0);
  const swatch = context(1, 1);
  const channel = (v: number): number =>
    v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
  const light = (r: number, g: number, b: number): number =>
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b) + 0.05;
  const pale: string[] = [];
  for (const { text, color, opacity, min, box } of texts) {
    const x = Math.max(0, Math.round(box.x));
    const y = Math.max(0, Math.round(box.y));
    const width = Math.min(image.width - x, Math.round(box.width));
    const height = Math.min(image.height - y, Math.round(box.height));
    if (width < 2 || height < 2) continue;
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = color;
    swatch.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = swatch.getImageData(0, 0, 1, 1).data as unknown as number[];
    const alpha = (a! / 255) * opacity;
    const under = page.getImageData(x, y, width, height).data;
    const ratios: number[] = [];
    const step = 4 * Math.max(1, Math.floor((width * height) / 300));
    for (let i = 0; i < under.length; i += step) {
      const [br, bg, bb] = [under[i]!, under[i + 1]!, under[i + 2]!];
      const mix = (front: number, back: number): number => front * alpha + back * (1 - alpha);
      const front = light(mix(r!, br), mix(g!, bg), mix(b!, bb));
      const back = light(br, bg, bb);
      ratios.push(Math.max(front, back) / Math.min(front, back));
    }
    ratios.sort((m, n) => m - n);
    const ratio = ratios[ratios.length >> 1]!;
    if (ratio < min) pale.push(`${ratio.toFixed(2)} pour ${min} : ${text}`);
  }
  return pale;
};

const NO_TEXT = `*, *::before, *::after { color: transparent !important; text-shadow: none !important;
  -webkit-text-fill-color: transparent !important; transition: none !important; }`;

/** Textes trop pâles de l'écran affiché, page entière (« 3.92 pour 4.5 : Records »). */
export async function paleTexts(page: Page): Promise<string[]> {
  const screen = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: screen.width, height: Math.max(screen.height, height) });
  try {
    const texts = await page.evaluate(visibleTexts);
    await page.evaluate((css) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }, NO_TEXT);
    const png = (await page.screenshot({ scale: 'css' })).toString('base64');
    await page.evaluate(() => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.slice(0, -1);
    });
    return await page.evaluate(judge, { png, texts });
  } finally {
    await page.setViewportSize(screen);
  }
}
