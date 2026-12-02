/**
 * Photos de progrès : types de photo (poses), regroupement pose par pose, dates de prise
 * de vue (lecture minimale de l'EXIF d'un JPEG) et préremplissage de l'ajout.
 *
 * Code pur, sans dépendance : rangé avec la masse grasse (lot à la demande « Corps »,
 * LAZY_CORE_COMPANIONS dans apps/web/vite.config.ts), jamais dans le JS de démarrage.
 */
import { MIN_LOG_DATE, localDayDate, localIsoDay, logDateError } from './dated-log.domain.js';

/** Poses proposées à l'ajout, dans l'ordre de la rangée de pastilles. */
export const PHOTO_POSES: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'front', label: 'Face' },
  { key: 'left', label: 'Profil gauche' },
  { key: 'right', label: 'Profil droit' },
  { key: 'back', label: 'Dos' },
  { key: 'front-flex', label: 'Face contractée' },
  { key: 'back-flex', label: 'Dos contracté' },
];

/** Groupe des photos sans type (anciennes photos de mensurations, valeur inconnue). */
export const NO_POSE = 'none';

/**
 * Ordre d'affichage des groupes : `side` (« Profil », sans côté) est l'ancienne valeur,
 * toujours lisible et comparable, mais plus proposée pour une nouvelle photo.
 */
const POSE_ORDER = ['front', 'left', 'right', 'side', 'back', 'front-flex', 'back-flex', NO_POSE];

// Littéral (aucun appel au niveau du module : sinon Rollup charge ce lot au démarrage).
const LABELS: Record<string, string> = {
  front: 'Face',
  left: 'Profil gauche',
  right: 'Profil droit',
  back: 'Dos',
  'front-flex': 'Face contractée',
  'back-flex': 'Dos contracté',
  side: 'Profil',
  none: 'Sans type',
};

const HAS_OWN = Object.prototype.hasOwnProperty;

/** Groupe d'une photo : sa pose si elle est connue, sinon « sans type ». */
export function poseKey(label: unknown): string {
  // Propriété propre seulement : « constructor », « toString »… (données synchronisées
  // ou restaurées) ne sont pas des poses.
  return typeof label === 'string' && label !== NO_POSE && HAS_OWN.call(LABELS, label)
    ? label
    : NO_POSE;
}

/** « Face », « Profil » (ancienne valeur), « Sans type »… */
export function poseLabel(label: unknown): string {
  return LABELS[poseKey(label)]!;
}

/** Tour d'une séance photo : face, profil gauche, profil droit, dos (puis face). */
const SESSION_CYCLE = ['front', 'left', 'right', 'back'];

/**
 * Pose suivante logique dans une même séance : Face → Profil gauche → Profil droit → Dos
 * → Face ; ancien « Profil » → Dos ; Face contractée ↔ Dos contracté. Jamais d'un tour
 * de base vers une pose contractée.
 */
export function nextPose(label: unknown): string {
  const key = poseKey(label);
  if (key === 'side') return 'back';
  if (key === 'front-flex') return 'back-flex';
  if (key === 'back-flex') return 'front-flex';
  const i = SESSION_CYCLE.indexOf(key);
  return SESSION_CYCLE[(i + 1) % SESSION_CYCLE.length]!;
}

interface DatedPhoto {
  id: string;
  takenAt: string;
  label?: string;
}

/** Tri chronologique par date de prise de vue (stable). */
export function byTakenAt<T extends { takenAt: string }>(photos: readonly T[]): T[] {
  return [...photos].sort((a, b) => a.takenAt.localeCompare(b.takenAt));
}

/** Groupes de poses qui ont au moins une photo, dans l'ordre d'affichage. */
export function posesWithPhotos(photos: readonly { label?: string }[]): string[] {
  const present = new Set(photos.map((p) => poseKey(p.label)));
  return POSE_ORDER.filter((k) => present.has(k));
}

/** Photos d'une pose, de la plus ancienne à la plus récente. */
export function photosOfPose<T extends DatedPhoto>(photos: readonly T[], pose: string): T[] {
  return byTakenAt(photos.filter((p) => poseKey(p.label) === pose));
}

/**
 * Pose à comparer par défaut : celle de la photo la plus récente si elle en compte au
 * moins deux, sinon la plus fournie (au moins deux) ; null si aucune pose n'en a deux.
 */
export function defaultComparePose(photos: readonly DatedPhoto[]): string | null {
  const sorted = byTakenAt(photos);
  const counts = new Map<string, number>();
  for (const p of sorted) counts.set(poseKey(p.label), (counts.get(poseKey(p.label)) ?? 0) + 1);
  const last = sorted.at(-1);
  if (!last) return null;
  const lastKey = poseKey(last.label);
  if (counts.get(lastKey)! >= 2) return lastKey;
  let best: string | null = null;
  for (const k of POSE_ORDER) {
    const n = counts.get(k) ?? 0;
    if (n >= 2 && (best === null || n > counts.get(best)!)) best = k;
  }
  return best;
}

/**
 * Types proposés pour un lot de photos triées par date : la première prend `first`.
 * Une photo prise le même jour que la précédente prend la pose suivante (séance face,
 * profil, dos), mais seulement si LES DEUX dates viennent de l'EXIF : une date de repli
 * (date du fichier, souvent l'instant du choix ou de la réception par messagerie) met
 * tout le lot le même jour sans que ce soit une séance. Sinon chaque photo reprend
 * `first` (import d'anciennes photos d'une même pose). `fromExif` absent : dates sûres.
 */
export function suggestPoses(
  first: unknown,
  days: readonly string[],
  fromExif?: readonly boolean[],
): string[] {
  const start = poseKey(first) === NO_POSE ? PHOTO_POSES[0]!.key : poseKey(first);
  const sure = (i: number): boolean => (fromExif ? fromExif[i] === true : true);
  const out: string[] = [];
  days.forEach((day, i) => {
    const session = i > 0 && day === days[i - 1] && sure(i) && sure(i - 1);
    out.push(session ? nextPose(out[i - 1]) : start);
  });
  return out;
}

// ─── Dates ──────────────────────────────────────────────────────────────────

/** Jour local « AAAA-MM-JJ » d'une date ISO (« » si elle est illisible). */
export function photoDay(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? localIsoDay(new Date(t)) : '';
}

/** Message si le jour choisi pour une photo ne va pas (invalide, dans le futur). */
export const photoDayIssue = logDateError;

/**
 * Instant enregistré pour un jour choisi : l'instant d'origine s'il tombe ce jour-là
 * (heure de prise de vue gardée), sinon midi (heure locale) de ce jour.
 */
export function takenAtForDay(day: string, originalIso: string): string {
  if (photoDay(originalIso) === day) return new Date(originalIso).toISOString();
  const d = localDayDate(day);
  if (!d) return originalIso;
  d.setHours(12);
  return d.toISOString();
}

/**
 * Instant de prise de vue d'une photo à ajouter : date EXIF (heure locale de l'appareil
 * photo, ou avec son décalage s'il est connu), sinon date du fichier, sinon maintenant ;
 * jamais dans le futur.
 */
export function photoTakenAt(
  exif: ExifDate | null,
  lastModifiedMs: number | undefined,
  now: Date,
): string {
  return photoTakenAtSource(exif, lastModifiedMs, now).takenAt;
}

/**
 * Comme `photoTakenAt`, en disant si la date vient de l'EXIF (`exif: true`) ou d'un
 * repli. Une date antérieure au 1er janvier 2000 (horloge d'appareil jamais réglée :
 * « 1980:01:01 ») ou dans le futur est ignorée, comme absente.
 */
export function photoTakenAtSource(
  exif: ExifDate | null,
  lastModifiedMs: number | undefined,
  now: Date,
): { takenAt: string; exif: boolean } {
  const min = localDayDate(MIN_LOG_DATE)!.getTime();
  const usable = (t: number): boolean => Number.isFinite(t) && t >= min && t <= now.getTime();
  if (exif) {
    const [y, mo, d, h, mi, s] = exif.parts;
    const t = exif.offset
      ? Date.parse(`${exif.local}${exif.offset}`)
      : new Date(y, mo - 1, d, h, mi, s).getTime();
    if (usable(t)) return { takenAt: new Date(t).toISOString(), exif: true };
  }
  if (typeof lastModifiedMs === 'number' && usable(lastModifiedMs)) {
    return { takenAt: new Date(lastModifiedMs).toISOString(), exif: false };
  }
  return { takenAt: now.toISOString(), exif: false };
}

// ─── EXIF (JPEG) ────────────────────────────────────────────────────────────

export interface ExifDate {
  /** « AAAA-MM-JJTHH:MM:SS » (heure de l'appareil photo, sans fuseau). */
  local: string;
  /** Décalage « +02:00 » (OffsetTimeOriginal) s'il est présent et valide. */
  offset?: string;
  parts: [number, number, number, number, number, number];
}

const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME = 0x0132;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;
const TAG_OFFSET_ORIGINAL = 0x9011;
const TYPE_ASCII = 2;
const TYPE_LONG = 4;

/** Entrées (tag → [type, nombre, position de la valeur]) d'un répertoire TIFF. */
function readIfd(
  view: DataView,
  tiff: number,
  ifdOffset: number,
  le: boolean,
): Map<number, [number, number, number]> {
  const out = new Map<number, [number, number, number]>();
  const at = tiff + ifdOffset;
  if (ifdOffset < 8 || at + 2 > view.byteLength) return out;
  const n = view.getUint16(at, le);
  for (let i = 0; i < n; i++) {
    const e = at + 2 + i * 12;
    if (e + 12 > view.byteLength) break;
    const tag = view.getUint16(e, le);
    const type = view.getUint16(e + 2, le);
    const count = view.getUint32(e + 4, le);
    const size = type === TYPE_ASCII ? count : 4;
    const pos = size > 4 ? tiff + view.getUint32(e + 8, le) : e + 8;
    out.set(tag, [type, count, pos]);
  }
  return out;
}

function readAscii(view: DataView, entry: [number, number, number] | undefined): string | null {
  if (!entry || entry[0] !== TYPE_ASCII) return null;
  const [, count, pos] = entry;
  if (count > 64 || pos + count > view.byteLength) return null;
  let s = '';
  for (let i = 0; i < count; i++) {
    const c = view.getUint8(pos + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

const EXIF_DT = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/;
const EXIF_OFFSET = /^[+-](0\d|1[0-4]):[0-5]\d$/;

function parseExifDateString(s: string | null): ExifDate | null {
  const m = s ? EXIF_DT.exec(s) : null;
  if (!m) return null;
  const parts = m.slice(1, 7).map(Number) as ExifDate['parts'];
  const [y, mo, d, h, mi, sec] = parts;
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) {
    return null;
  }
  return { local: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`, parts };
}

/**
 * Date de prise de vue d'un JPEG (DateTimeOriginal, sinon DateTimeDigitized, sinon la
 * DateTime de l'image), lue dans le segment APP1 « Exif ». `bytes` peut n'être que le
 * début du fichier (les métadonnées précèdent l'image). Null si absente ou illisible :
 * jamais d'exception, même sur des données tronquées ou corrompues.
 */
export function readExifDate(bytes: Uint8Array): ExifDate | null {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
    let p = 2;
    while (p + 4 <= view.byteLength) {
      if (view.getUint8(p) !== 0xff) return null;
      const marker = view.getUint8(p + 1);
      if (marker === 0xff) {
        p += 1; // remplissage
        continue;
      }
      if (marker === 0xda || marker === 0xd9) return null; // début de l'image / fin
      const len = view.getUint16(p + 2);
      if (len < 2) return null;
      if (marker === 0xe1 && p + 10 <= view.byteLength && exifHeader(view, p + 4)) {
        return readTiffDate(view, p + 10, Math.min(view.byteLength, p + 2 + len));
      }
      p += 2 + len;
    }
    return null;
  } catch {
    return null;
  }
}

function exifHeader(view: DataView, at: number): boolean {
  // « Exif\0\0 »
  return view.getUint32(at) === 0x45786966 && view.getUint16(at + 4) === 0;
}

function readTiffDate(whole: DataView, tiffStart: number, end: number): ExifDate | null {
  const view = new DataView(whole.buffer, whole.byteOffset, end);
  const tiff = tiffStart;
  if (tiff + 8 > view.byteLength) return null;
  const order = view.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const le = order === 0x4949;
  if (view.getUint16(tiff + 2, le) !== 42) return null;
  const ifd0 = readIfd(view, tiff, view.getUint32(tiff + 4, le), le);
  const ptr = ifd0.get(TAG_EXIF_IFD);
  const exif =
    ptr && ptr[0] === TYPE_LONG ? readIfd(view, tiff, view.getUint32(ptr[2], le), le) : new Map();
  const found =
    parseExifDateString(readAscii(view, exif.get(TAG_DATETIME_ORIGINAL))) ??
    parseExifDateString(readAscii(view, exif.get(TAG_DATETIME_DIGITIZED))) ??
    parseExifDateString(readAscii(view, ifd0.get(TAG_DATETIME)));
  if (!found) return null;
  const offset = readAscii(view, exif.get(TAG_OFFSET_ORIGINAL));
  return offset && EXIF_OFFSET.test(offset) ? { ...found, offset } : found;
}
