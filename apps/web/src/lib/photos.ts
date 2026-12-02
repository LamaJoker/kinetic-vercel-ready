/**
 * Progress Photos — capture, compression et persistance.
 *
 * Architecture (post-refactor) :
 *   - **Meta** des photos (id, takenAt, bodyweightKg, label) stockée comme
 *     JSON dans `STORAGE_KEYS.PROGRESS_PHOTOS` via le StoragePort principal.
 *   - **Blobs** (le binaire JPEG) stockés dans un store IDB dédié
 *     `kinetic-photos / blobs`, clé = photo.id, valeur = Blob.
 *
 * Pourquoi cette séparation :
 *   - Le store principal (`keyval-store / keyval`) sérialise tout en JSON →
 *     un Blob deviendrait `{}` (perte de données). En les isolant dans un
 *     store séparé via `createStore()`, idb-keyval stocke le Blob brut.
 *   - L'export JSON (`exportAsJson`) ne touche pas les Blobs → un export
 *     reste léger (~quelques ko même avec 100 photos), pas plusieurs Mo.
 *   - Pour partager/archiver les photos, l'utilisateur peut les télécharger
 *     individuellement via `downloadPhoto()`.
 *
 * Compatibilité ascendante : si on trouve une ancienne photo avec un
 * `dataUrl` (= base64 dans le meta), on la convertit lazy en Blob dans
 * le store IDB dédié et on retire `dataUrl` du meta.
 */

import {
  STORAGE_KEYS,
  photoDay,
  readExifDate,
  type ExifDate,
  type StoragePort,
} from '@kinetic/core';
import { trackConnection } from '@kinetic/adapters-web';
import {
  createStore,
  get as idbGet,
  set as idbSet,
  del as idbDel,
  clear as idbClear,
  type UseStore,
} from 'idb-keyval';

export interface PhotoEntry {
  id: string;
  takenAt: string;
  bodyweightKg?: number;
  /** Type de photo (pose) : 'front', 'left', 'right', 'back'… ('side' : ancien « Profil »). */
  label?: string;
  /** Dernière modification (pose, date, poids) : départage la fusion de la synchro. */
  updatedAt?: string;
  /**
   * Ancienne photo de la page Mensurations (MEASUREMENTS_PHOTOS), affichée ici sans
   * migration : jamais écrit dans PROGRESS_PHOTOS.
   */
  legacy?: true;
  /** Taille en bytes du blob stocké (cache utile pour debug / quota). */
  sizeBytes?: number;
  /**
   * @deprecated chemin de migration legacy — lu mais pas écrit.
   * Les photos créées après ce refactor stockent le binaire dans le store
   * IDB dédié `kinetic-photos`.
   */
  dataUrl?: string;
}

const MAX_DIM = 1024;
const JPEG_QUALITY = 0.75;
/** Aperçu de la feuille d'ajout : petit (≈ 15 Kio), jamais l'image de 12 Mpx décodée. */
const PREVIEW_DIM = 320;
const PREVIEW_QUALITY = 0.7;

// Store IDB dédié — Blob friendly (pas de sérialisation JSON). Une base PAR COMPTE
// (sync.md § 4.1) : `kinetic-photos-u-<id>` / `kinetic-photos-guest`. L'ancienne base
// commune `kinetic-photos` n'est plus que lue : une image qui s'y trouve encore est
// déplacée dans la base du compte à sa première lecture (audit stockage local F7).
const LEGACY_PHOTO_DB = 'kinetic-photos';
/**
 * Bases d'images ouvertes, créées au premier usage (idb-keyval ouvre la base dès
 * `createStore` : jamais à l'import du module). Avant une navigation pleine page ou à la
 * sortie de la page, leurs connexions sont fermées et oubliées ; le prochain usage rouvre.
 */
const ownerStores = new Map<string, UseStore>();

function openStore(name: string): UseStore {
  let store = ownerStores.get(name);
  if (!store) ownerStores.set(name, (store = createStore(name, 'blobs')));
  return store;
}

const legacyPhotoStore = (): UseStore => openStore(LEGACY_PHOTO_DB);

trackConnection({
  active: () => ownerStores.size > 0,
  suspend: () => {
    const stores = [...ownerStores.values()];
    ownerStores.clear();
    for (const store of stores) {
      try {
        // La connexion d'idb-keyval n'est accessible que par une transaction : fermée
        // depuis celle-ci (qui se termine normalement, comme celles déjà en cours).
        void store('readonly', (os) => os.transaction.db.close()).catch(() => undefined);
      } catch {
        /* store factice (tests) */
      }
    }
    return Promise.resolve();
  },
});

/**
 * Nom de la base d'images du compte d'un stockage : `owner` de la base du compte
 * (SyncedStorage), ou base cible du repli (`kinetic-u-<id>`). Null : stockage sans
 * compte (tests, ancien chemin) → ancienne base commune.
 */
export function photoDbName(storage: StoragePort): string | null {
  const s = storage as { owner?: unknown; target?: unknown };
  if (typeof s.owner === 'string' && s.owner) {
    return s.owner === 'guest' ? 'kinetic-photos-guest' : `kinetic-photos-u-${s.owner}`;
  }
  if (typeof s.target === 'string' && s.target.startsWith('kinetic-')) {
    return `kinetic-photos-${s.target.slice('kinetic-'.length)}`;
  }
  return null;
}

function storeFor(storage: StoragePort): UseStore {
  return openStore(photoDbName(storage) ?? LEGACY_PHOTO_DB);
}

// ─── Meta CRUD ──────────────────────────────────────────────────────────────

export async function loadPhotos(storage: StoragePort): Promise<PhotoEntry[]> {
  const raw = await storage.get<PhotoEntry[]>(STORAGE_KEYS.PROGRESS_PHOTOS);
  return Array.isArray(raw) ? raw : [];
}

export async function savePhotos(storage: StoragePort, photos: PhotoEntry[]): Promise<void> {
  // On nettoie le champ `dataUrl` au passage pour ne plus le persister :
  // soit la photo a été migrée (blob existe), soit on garde dataUrl
  // tant que la migration n'a pas eu lieu.
  await storage.set(STORAGE_KEYS.PROGRESS_PHOTOS, photos);
}

/** Supprime la meta + le Blob associé. Idempotent. */
export async function deletePhoto(storage: StoragePort, id: string): Promise<PhotoEntry[]> {
  const current = await loadPhotos(storage);
  const next = current.filter((p) => p.id !== id);
  await savePhotos(storage, next);
  await deletePhotoBlobs(storage, [id]);
  return next;
}

/** Supprime les images (Blobs) de ces photos, sans toucher aux métadonnées. Idempotent. */
export async function deletePhotoBlobs(
  storage: StoragePort,
  ids: readonly string[],
): Promise<void> {
  const store = storeFor(storage);
  const legacyStore = legacyPhotoStore();
  for (const id of ids) {
    await idbDel(id, store).catch(() => null);
    if (store !== legacyStore) await idbDel(id, legacyStore).catch(() => null);
  }
}

/**
 * Efface TOUTES les images de progrès du compte de ce stockage (« Effacer les données de
 * cet appareil », suppression du compte) : sa base d'images, et ses images encore dans
 * l'ancienne base commune (d'après ses métadonnées, à appeler AVANT d'effacer celles-ci).
 * Les images des autres comptes de l'appareil ne sont pas touchées.
 */
export async function clearAllPhotoBlobs(storage: StoragePort): Promise<void> {
  const store = storeFor(storage);
  const legacyStore = legacyPhotoStore();
  if (store === legacyStore) {
    await idbClear(legacyStore);
    return;
  }
  const ids = (await loadPhotos(storage)).map((p) => p.id);
  for (const id of ids) await idbDel(id, legacyStore).catch(() => null);
  await idbClear(store);
}

// ─── Blob CRUD ──────────────────────────────────────────────────────────────

/**
 * Récupère le Blob d'une photo. Migre automatiquement les anciennes photos
 * (dataUrl legacy) vers le store IDB dédié au passage.
 */
export async function getPhotoBlob(storage: StoragePort, photo: PhotoEntry): Promise<Blob | null> {
  // Cas legacy : la photo a encore un dataUrl → on migre en transparence.
  if (photo.dataUrl) {
    try {
      const blob = dataUrlToBlob(photo.dataUrl);
      await idbSet(photo.id, blob, storeFor(storage));
      // On retire le dataUrl du meta (allège le tableau JSON et le réseau si sync)
      const all = await loadPhotos(storage);
      const cleaned: PhotoEntry[] = all.map((p) => {
        if (p.id !== photo.id) return p;
        // Strip dataUrl en omettant la propriété (exactOptionalPropertyTypes friendly)
        const { dataUrl: _du, ...rest } = p;
        void _du;
        return { ...rest, sizeBytes: blob.size };
      });
      await savePhotos(storage, cleaned);
      return blob;
    } catch (err) {
      console.warn('[photos] legacy migration failed for', photo.id, err);
    }
  }
  const store = storeFor(storage);
  const legacyStore = legacyPhotoStore();
  const blob = await idbGet<Blob>(photo.id, store).catch(() => null);
  if (blob || store === legacyStore) return blob ?? null;
  // Image encore dans l'ancienne base commune : déplacée dans celle du compte (la
  // métadonnée est dans les données du compte, l'image lui appartient).
  const legacy = await idbGet<Blob>(photo.id, legacyStore).catch(() => null);
  if (!legacy) return null;
  try {
    await idbSet(photo.id, legacy, store);
    await idbDel(photo.id, legacyStore);
  } catch (err) {
    console.warn('[photos] déplacement vers la base du compte impossible :', err);
  }
  return legacy;
}

/**
 * URL objet pour afficher dans <img>. À révoquer (URL.revokeObjectURL) quand
 * l'élément quitte le DOM pour éviter les fuites mémoire.
 */
export async function getPhotoObjectUrl(
  storage: StoragePort,
  photo: PhotoEntry,
): Promise<string | null> {
  const blob = await getPhotoBlob(storage, photo);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

/** Force un download direct depuis le navigateur (utile pour archive perso). */
export async function downloadPhoto(storage: StoragePort, photo: PhotoEntry): Promise<void> {
  const blob = await getPhotoBlob(storage, photo);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kinetic-${photo.label ?? 'photo'}-${photo.takenAt.slice(0, 10)}.jpg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ─── Capture + compression ──────────────────────────────────────────────────

/**
 * compressImageFile — File → Image → Canvas → Blob JPEG.
 *
 * Retourne directement un Blob (pas un dataURL) pour stocker tel quel en IDB.
 */
export async function compressImageFile(
  file: Blob,
  maxDim: number = MAX_DIM,
  quality: number = JPEG_QUALITY,
): Promise<Blob> {
  // URL objet plutôt qu'une data URL : pas de copie base64 du fichier en mémoire
  // (photos de 5 à 12 Mo traitées une par une lors d'un ajout depuis la galerie).
  const src = URL.createObjectURL(file);
  let img: HTMLImageElement;
  try {
    img = await loadImage(src);
  } finally {
    URL.revokeObjectURL(src);
  }
  const { width, height } = fitToMax(img.naturalWidth, img.naturalHeight, maxDim);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(img, 0, 0, width, height);
  img.src = '';
  try {
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('canvas.toBlob returned null'))),
        'image/jpeg',
        quality,
      );
    });
  } finally {
    // Libère tout de suite la mémoire du canevas (iOS la garde sinon jusqu'au ramasse-miettes).
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Aperçu réduit d'une photo choisie (feuille « Nouvelles photos ») : l'image est décodée
 * une fois, réduite, puis libérée. Afficher le fichier d'origine en vignette garderait
 * chaque image de 12 Mpx décodée (≈ 45 Mo chacune) tant que la feuille est ouverte.
 * Rejette si l'image est illisible (HEIC hors Safari, fichier abîmé).
 */
export function makePhotoPreview(file: Blob): Promise<Blob> {
  return compressImageFile(file, PREVIEW_DIM, PREVIEW_QUALITY);
}

/** Format HEIC / HEIF (iPhone) : illisible par la plupart des navigateurs hors Safari. */
export function isHeic(file: { type: string; name: string }): boolean {
  return /^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** Fichier accepté à l'ajout : une image (type déclaré ou HEIC reconnu par son nom). */
export function isImageFile(file: { type: string; name: string }): boolean {
  return file.type.startsWith('image/') || isHeic(file);
}

/**
 * Date EXIF de prise de vue d'une photo : lue dans les 256 premiers Kio du fichier
 * (les métadonnées précèdent l'image). Null si absente, illisible ou pas un JPEG.
 */
export async function readPhotoExifDate(file: Blob): Promise<ExifDate | null> {
  try {
    const head = file.slice(0, 256 * 1024);
    const buf =
      typeof head.arrayBuffer === 'function'
        ? await head.arrayBuffer()
        : await new Promise<ArrayBuffer>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as ArrayBuffer);
            reader.onerror = () => reject(new Error('FileReader failed'));
            reader.readAsArrayBuffer(head);
          });
    return readExifDate(new Uint8Array(buf));
  } catch {
    return null;
  }
}

/** Ajoute une photo (Blob + meta) au stockage. Retourne la liste mise à jour. */
export async function addPhoto(
  storage: StoragePort,
  blob: Blob,
  meta: Omit<PhotoEntry, 'id' | 'takenAt' | 'sizeBytes' | 'dataUrl'> & {
    id: string;
    takenAt: string;
  },
): Promise<PhotoEntry[]> {
  await idbSet(meta.id, blob, storeFor(storage));
  const entry: PhotoEntry = {
    id: meta.id,
    takenAt: meta.takenAt,
    sizeBytes: blob.size,
    ...(meta.bodyweightKg != null ? { bodyweightKg: meta.bodyweightKg } : {}),
    ...(meta.label ? { label: meta.label } : {}),
  };
  const current = await loadPhotos(storage);
  const next = [...current, entry];
  await savePhotos(storage, next);
  return next;
}

/** Champs modifiables d'une photo déjà enregistrée. */
export interface PhotoPatch {
  label: string;
  takenAt: string;
  bodyweightKg: number | null;
}

function patched<T extends { bodyweightKg?: number }>(
  p: T,
  patch: PhotoPatch,
  nowIso: string,
): T & { label: string; takenAt: string; updatedAt: string } {
  const { bodyweightKg: _w, ...rest } = p;
  void _w;
  return {
    ...(rest as T),
    label: patch.label,
    takenAt: patch.takenAt,
    ...(patch.bodyweightKg != null && patch.bodyweightKg > 0
      ? { bodyweightKg: patch.bodyweightKg }
      : {}),
    updatedAt: nowIso,
  };
}

/**
 * Modifie la pose, la date et le poids d'une photo (horodatée `updatedAt` : la
 * modification l'emporte à la fusion de la synchro). Retourne la liste mise à jour ;
 * null (rien d'écrit) si la photo n'existe plus (supprimée sur un autre appareil).
 */
export async function updatePhoto(
  storage: StoragePort,
  id: string,
  patch: PhotoPatch,
  nowIso: string = new Date().toISOString(),
): Promise<PhotoEntry[] | null> {
  const current = await loadPhotos(storage);
  if (!current.some((p) => p.id === id)) return null;
  const next = current.map((p) => (p.id === id ? patched(p, patch, nowIso) : p));
  await savePhotos(storage, next);
  return next;
}

// ─── Anciennes photos de Mensurations ───────────────────────────────────────
//
// Format (MEASUREMENTS_PHOTOS, synchronisé) : { id, date, takenAt, note?, base64? } ;
// l'image est inline (`base64`, tout premier format) ou dans sa clé
// MEASUREMENT_PHOTO_DATA(id) ({ base64 }). Elles restent où elles sont (leur image est
// synchronisée, ce que n'est pas la base d'images de cette page) : la pose, la date et
// le poids choisis ici sont écrits À CÔTÉ, dans leur propre entrée (champs `label`,
// `takenAt`, `date`, `bodyweightKg`, `updatedAt`), tous les autres champs gardés tels quels.

interface LegacyMeta {
  id: string;
  date?: string;
  takenAt?: string;
  label?: string;
  bodyweightKg?: number;
  updatedAt?: string;
  base64?: string;
}

async function loadLegacyMeta(storage: StoragePort): Promise<LegacyMeta[]> {
  const raw = await storage.get<unknown[]>(STORAGE_KEYS.MEASUREMENTS_PHOTOS);
  return Array.isArray(raw)
    ? raw.filter((m): m is LegacyMeta => !!m && typeof (m as LegacyMeta).id === 'string')
    : [];
}

/** Date ISO d'une ancienne photo (takenAt, sinon son jour à midi UTC, sinon ''). */
function legacyTakenAt(m: LegacyMeta): string {
  if (typeof m.takenAt === 'string' && Number.isFinite(Date.parse(m.takenAt))) return m.takenAt;
  if (typeof m.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.date)) {
    return `${m.date}T12:00:00.000Z`;
  }
  return '';
}

/**
 * Anciennes photos de Mensurations, au format de cette page (`legacy: true`) avec
 * l'adresse de leur image (data URL ; '' si introuvable).
 */
export async function loadLegacyPhotos(
  storage: StoragePort,
): Promise<Array<{ entry: PhotoEntry; url: string }>> {
  const meta = await loadLegacyMeta(storage);
  const out: Array<{ entry: PhotoEntry; url: string }> = [];
  for (const m of meta) {
    const takenAt = legacyTakenAt(m);
    if (!takenAt) continue;
    const data =
      typeof m.base64 === 'string'
        ? m.base64
        : ((
            await storage
              .get<{ base64?: unknown }>(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA(m.id))
              .catch(() => null)
          )?.base64 ?? '');
    out.push({
      entry: {
        id: m.id,
        takenAt,
        legacy: true,
        ...(typeof m.label === 'string' && m.label ? { label: m.label } : {}),
        ...(typeof m.bodyweightKg === 'number' && m.bodyweightKg > 0
          ? { bodyweightKg: m.bodyweightKg }
          : {}),
      },
      url: typeof data === 'string' && data.startsWith('data:image/') ? data : '',
    });
  }
  return out;
}

/**
 * Pose, date et poids d'une ancienne photo : écrits dans son entrée, le reste intact.
 * False (rien d'écrit) si elle n'existe plus.
 */
export async function updateLegacyPhoto(
  storage: StoragePort,
  id: string,
  patch: PhotoPatch,
  nowIso: string = new Date().toISOString(),
): Promise<boolean> {
  const raw = (await storage.get<unknown[]>(STORAGE_KEYS.MEASUREMENTS_PHOTOS)) ?? [];
  if (!Array.isArray(raw) || !raw.some((m) => !!m && (m as LegacyMeta).id === id)) return false;
  const day = photoDay(patch.takenAt);
  const next = raw.map((m) =>
    m && (m as LegacyMeta).id === id
      ? { ...patched(m as LegacyMeta, patch, nowIso), ...(day ? { date: day } : {}) }
      : m,
  );
  await storage.set(STORAGE_KEYS.MEASUREMENTS_PHOTOS, next);
  return true;
}

/** Supprime une ancienne photo (comme sur la page Mensurations). */
export async function deleteLegacyPhoto(storage: StoragePort, id: string): Promise<void> {
  const raw = (await storage.get<unknown[]>(STORAGE_KEYS.MEASUREMENTS_PHOTOS)) ?? [];
  if (!Array.isArray(raw)) return;
  const gone = raw.find((m) => !!m && (m as LegacyMeta).id === id) as LegacyMeta | undefined;
  if (!gone) return;
  if (typeof gone.base64 !== 'string') {
    await storage.remove(STORAGE_KEYS.MEASUREMENT_PHOTO_DATA(id));
  }
  await storage.set(
    STORAGE_KEYS.MEASUREMENTS_PHOTOS,
    raw.filter((m) => m !== gone),
  );
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function fitToMax(w: number, h: number, max: number): { width: number; height: number } {
  if (w <= max && h <= max) return { width: w, height: h };
  if (w >= h) {
    const ratio = max / w;
    return { width: max, height: Math.round(h * ratio) };
  }
  const ratio = max / h;
  return { width: Math.round(w * ratio), height: max };
}

function dataUrlToBlob(dataUrl: string): Blob {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!m) throw new Error('Invalid data URL');
  const mime = m[1]!;
  const binary = atob(m[2]!);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
