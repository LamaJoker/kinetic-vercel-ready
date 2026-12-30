/**
 * Cadrage de la photo de profil : quelle partie carrée de l'image est gardée, et l'image finale.
 * Le cadre est décrit en parts de l'image (centre de 0 à 1, zoom ≥ 1) : il ne dépend pas de la
 * taille à l'écran. Chargé avec la première photo choisie (components/avatar-sheet.ts).
 */
import { isAvatarImage } from './avatar';
import { compressImageFile } from './photos';

export interface Size {
  readonly width: number;
  readonly height: number;
}
export interface Crop {
  /** Milieu du cadre : part de la largeur et de la hauteur de l'image. */
  readonly x: number;
  readonly y: number;
  /** 1 : le cadre prend tout le petit côté. */
  readonly zoom: number;
}

export const MAX_ZOOM = 4;
/** Photo gardée : carré de 256 points, 30 Ko au plus (elle part avec chaque sauvegarde et la synchro). */
const SIDE = 256;
const MAX_CHARS = 40_000;
/** Photo travaillée à l'écran : jamais l'originale de 12 Mpx ou plus. */
const WORK_DIM = 1280;

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Côté du cadre, en points de l'image. */
const side = (image: Size, zoom: number): number => Math.min(image.width, image.height) / zoom;

/** Le même cadre, sans jamais sortir de l'image. */
export function clampCrop(crop: Crop, image: Size): Crop {
  const zoom = clamp(crop.zoom, 1, MAX_ZOOM);
  const half = side(image, zoom) / 2;
  const [hx, hy] = [half / image.width, half / image.height];
  return { x: clamp(crop.x, hx, 1 - hx), y: clamp(crop.y, hy, 1 - hy), zoom };
}

/** L'image suit le doigt : déplacement en parts du cadre affiché. */
export function panCrop(crop: Crop, image: Size, dx: number, dy: number): Crop {
  const s = side(image, crop.zoom);
  return clampCrop(
    { ...crop, x: crop.x - (dx * s) / image.width, y: crop.y - (dy * s) / image.height },
    image,
  );
}

/** Zoome autour d'un point du cadre (de −0,5 à 0,5 depuis son milieu), qui reste sous le doigt. */
export function zoomCrop(crop: Crop, image: Size, zoom: number, px = 0, py = 0): Crop {
  const next = clamp(zoom, 1, MAX_ZOOM);
  const gap = side(image, crop.zoom) - side(image, next);
  return clampCrop(
    { x: crop.x + (px * gap) / image.width, y: crop.y + (py * gap) / image.height, zoom: next },
    image,
  );
}

/** Place de l'image dans le cadre affiché (style en ligne, en % du cadre). */
export function cropStyle(crop: Crop, image: Size): string {
  const s = side(image, crop.zoom);
  const pct = (v: number): string => `${Math.round(v * 1e4) / 100}%`;
  const at = (center: number, length: number): string => pct(0.5 - (center * length) / s);
  return `max-width:none;width:${pct(image.width / s)};left:${at(crop.x, image.width)};top:${at(crop.y, image.height)}`;
}

/** Photo choisie, réduite et tournée dans le bon sens. Rejette si elle est illisible. */
export async function openPicture(file: Blob): Promise<HTMLImageElement> {
  const image = new Image();
  const url = URL.createObjectURL(await compressImageFile(file, WORK_DIM, 0.92));
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = reject;
    image.src = url;
  });
  return image;
}

/**
 * Partie gardée, en JPEG assez léger. Redessinée : ni lieu ni date de prise de vue n'y restent.
 * Lève une erreur si le navigateur ne peut pas la préparer : mémoire refusée, ou PNG faute de JPEG.
 */
export function cropPicture(image: HTMLImageElement, crop: Crop): string {
  const natural = { width: image.naturalWidth, height: image.naturalHeight };
  const { x, y, zoom } = clampCrop(crop, natural);
  const s = side(natural, zoom);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    image,
    x * natural.width - s / 2,
    y * natural.height - s / 2,
    s,
    s,
    0,
    0,
    SIDE,
    SIDE,
  );
  let src = '';
  for (const quality of [0.86, 0.74, 0.6, 0.45, 0.3]) {
    src = canvas.toDataURL('image/jpeg', quality);
    if (src.length <= MAX_CHARS) break;
  }
  canvas.width = canvas.height = 0; // mémoire rendue tout de suite (iOS)
  if (!isAvatarImage(src)) throw new Error('JPEG impossible ici');
  return src;
}
