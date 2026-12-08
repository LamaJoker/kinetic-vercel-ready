/**
 * Synchro Garmin (API Personal, chargée à la demande) : lit les résumés du jour (pas, kcal
 * actives, minutes d'intensité, FC repos, Body Battery, stress), le sommeil, la VFC, les
 * activités et les pesées, puis les écrit par le circuit commun (lib/health-store.ts, source
 * `garmin` : mêmes stockages et mêmes écrans que l'import Apple Santé).
 *
 * Propre à l'appareil, en localStorage, JAMAIS synchronisé, sauvegardé ni exporté
 * (snapshotStorage ne lit que le StoragePort) : GARMIN_KEY, GARMIN_KEY_EXPIRES et
 * GARMIN_STATE `{ lastSync?, lastAttempt?, error?, remindedDay? }`. Les sauvegardes du
 * système (Android Auto Backup, iCloud) copient quand même le localStorage : limite
 * documentée dans docs/android.md (clé en lecture seule, révocable sur Garmin Connect).
 */
import {
  GARMIN_ERROR_TEXT,
  STORAGE_KEYS,
  garminErrorCode,
  garminExpiryDay,
  garminExpiryNotice,
  garminHeartRatePath,
  garminKeyClean,
  garminPaths,
  garminToPayload,
  garminWindow,
  garminWindowsToMeasure,
  lastImportLabel,
  localMinute,
  pendingSessionWindows,
  type GarminErrorCode,
  type GarminExpiryNotice,
  type GarminRawInput,
} from '@kinetic/core';
import { getDeps } from '../../deps';
import { loadSessions } from '../training/storage';
import { notify } from '../notify';
import { healthImported, importParts, storeHealthImport } from '../health-store';
import { GarminError, exchangeGarminKey, forgetGarminToken, garminGet } from './client';

export { garminAvailable } from './client';

export interface GarminState {
  lastSync?: string | undefined;
  lastAttempt?: string | undefined;
  error?: GarminErrorCode | null | undefined;
  /** Jour du dernier rappel d'expiration (au plus un par jour). */
  remindedDay?: string | undefined;
}

function readJson(key: string): Record<string, unknown> {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function readGarminState(): GarminState {
  const r = readJson(STORAGE_KEYS.GARMIN_STATE);
  const iso = (v: unknown) =>
    typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined;
  return {
    lastSync: iso(r.lastSync),
    lastAttempt: iso(r.lastAttempt),
    error: garminErrorCode(r.error),
    remindedDay: garminExpiryDay(r.remindedDay) ?? undefined,
  };
}

function writeGarminState(patch: GarminState): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.GARMIN_STATE,
      JSON.stringify({ ...readGarminState(), ...patch }),
    );
  } catch {
    /* localStorage indisponible */
  }
}

function getItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Clé enregistrée sur cet appareil (vérifiée), sinon null. */
export function readGarminKey(): string | null {
  return garminKeyClean(getItem(STORAGE_KEYS.GARMIN_KEY));
}

export function readGarminExpiry(): string | null {
  return garminExpiryDay(getItem(STORAGE_KEYS.GARMIN_KEY_EXPIRES));
}

/** Date d'expiration saisie (« AAAA-MM-JJ ») ; vide ou illisible : retirée. */
export function setGarminExpiry(day: unknown): void {
  const d = garminExpiryDay(day);
  try {
    if (d) localStorage.setItem(STORAGE_KEYS.GARMIN_KEY_EXPIRES, d);
    else localStorage.removeItem(STORAGE_KEYS.GARMIN_KEY_EXPIRES);
  } catch {
    /* localStorage indisponible */
  }
}

/** Avis d'expiration de la clé (à partir de J−7), sinon null. */
export function garminExpiry(now: Date = new Date()): GarminExpiryNotice | null {
  return readGarminKey() ? garminExpiryNotice(readGarminExpiry(), now) : null;
}

export type GarminSaveResult = 'ok' | 'invalid' | 'empty' | Exclude<GarminErrorCode, 'partial'>;

/**
 * Enregistre une clé collée (elle remplace l'ancienne) : forme vérifiée, puis échange tout
 * de suite. Champ vide (`empty`), clé illisible (`invalid`) ou refusée par Garmin (`key`) :
 * rien ne change. Garmin ne répond pas : la clé est gardée (nouvel essai plus tard).
 */
export async function saveGarminKey(text: unknown, expires: unknown): Promise<GarminSaveResult> {
  if (typeof text !== 'string' || text.trim() === '') return 'empty';
  const key = garminKeyClean(text);
  if (!key) return 'invalid';
  let result: GarminSaveResult = 'ok';
  try {
    await exchangeGarminKey(key);
  } catch (err) {
    result = err instanceof GarminError && err.code !== 'partial' ? err.code : 'network';
  }
  if (result === 'key') return result;
  try {
    localStorage.setItem(STORAGE_KEYS.GARMIN_KEY, key);
    localStorage.removeItem(STORAGE_KEYS.GARMIN_STATE);
  } catch {
    return 'network';
  }
  setGarminExpiry(expires);
  return result;
}

/** Supprime la clé, sa date et l'état ; oublie le jeton. Les données importées restent. */
export function deleteGarminKey(): void {
  forgetGarminToken();
  for (const k of [
    STORAGE_KEYS.GARMIN_KEY,
    STORAGE_KEYS.GARMIN_KEY_EXPIRES,
    STORAGE_KEYS.GARMIN_STATE,
  ]) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* localStorage indisponible */
    }
  }
}

/** Profil : « Dernière synchro : … » et message de la dernière erreur. */
export function garminProfileState(now: Date = new Date()): {
  label: string;
  error: string;
} {
  const st = readGarminState();
  return {
    label: lastImportLabel(st.lastSync ?? null, now)
      .replace('Dernier import', 'Dernière synchro')
      .replace('Jamais importé', 'Pas encore synchronisé'),
    error: st.error ? GARMIN_ERROR_TEXT[st.error] : '',
  };
}

/** Message de fin d'une synchro lancée à la main. */
export function garminSyncMessage(changes: number, received: number, parts: string): string {
  if (received === 0) return 'Rien de nouveau chez Garmin pour l’instant.';
  if (changes === 0) return 'Déjà à jour : rien de nouveau chez Garmin';
  return `Garmin synchronisé${parts !== '' ? ` : ${parts}` : ''} · à voir dans Récupération`;
}

/**
 * Synchro Garmin. Automatique (`manual: false`) : ni clé expirée (date saisie), ni après un
 * refus de la clé (jusqu'à une nouvelle clé ou un toucher) ; dans ces deux cas, rappel au
 * plus une fois par jour et garde de 2 h (`lastAttempt`). Appels l'un après l'autre : un
 * point d'accès en échec (`http`) n'empêche pas les autres (synchro « partial ») ; clé
 * refusée, réseau coupé ou limite de débit : arrêt au premier échec. Fin (réussie ou non) :
 * EVENT_HEALTH_ATTEMPT (Profil relu). Renvoie le nombre d'éléments ajoutés ou modifiés, null
 * si rien n'a été lu.
 */
export async function garminSync(
  now: Date = new Date(),
  opts: { manual?: boolean } = {},
): Promise<number | null> {
  const key = readGarminKey();
  if (!key) return null;
  const state = readGarminState();
  if (!opts.manual) {
    const notice = garminExpiryNotice(readGarminExpiry(), now);
    const today = localMinute(now).slice(0, 10);
    const reminder = state.error === 'key' ? GARMIN_ERROR_TEXT.key : notice?.text;
    if (reminder && state.remindedDay !== today) {
      writeGarminState({ remindedDay: today });
      notify('info', reminder);
    }
    if (notice?.expired || state.error === 'key') {
      // Noté : les modules ne sont pas rechargés à chaque retour dans l'app (garminDue).
      writeGarminState({ lastAttempt: now.toISOString() });
      return null;
    }
  }
  // Écrit AVANT les appels : une synchro qui plante n'est pas relancée en boucle.
  writeGarminState({ lastAttempt: now.toISOString() });
  let ok = 0;
  let partial = false;
  const read = async (path: string): Promise<unknown> => {
    try {
      const data = await garminGet(path, key);
      ok++;
      return data;
    } catch (err) {
      if (!(err instanceof GarminError) || err.code !== 'http') throw err;
      partial = true;
      return undefined;
    }
  };
  try {
    const deps = await getDeps();
    const [sessions, metrics] = await Promise.all([
      loadSessions(deps.storage),
      deps.storage.get<Record<string, unknown>>(STORAGE_KEYS.HEALTH_SESSION_METRICS),
    ]);
    const first = !state.lastSync;
    const paths = garminPaths(garminWindow(state.lastSync ?? null, now), first ? 50 : 20);
    const raw: GarminRawInput = {};
    raw.summaries = await read(paths.summaries);
    raw.sleep = await read(paths.sleep);
    raw.hrv = await read(paths.hrv);
    raw.activities = await read(paths.activities);
    raw.weights = await read(paths.weights);
    const m = garminWindowsToMeasure(
      pendingSessionWindows(sessions, metrics, now, 'garmin'),
      raw.activities,
    );
    const heartRate: unknown[] = [];
    for (const day of m.days) heartRate.push(await read(garminHeartRatePath(day)));
    raw.heartRate = heartRate;
    raw.windows = m.windows;
    // Aucune lecture n'a abouti : panne, pas « aucune donnée ».
    if (ok === 0) throw new GarminError('http');
    const parsed = garminToPayload(raw, now);
    const result = await storeHealthImport(parsed.data, 'garmin', now);
    // Lecture partielle : les autres points d'accès sont appliqués, l'échec reste visible.
    writeGarminState({ lastSync: now.toISOString(), error: partial ? 'partial' : null });
    if (opts.manual)
      notify(
        result.changes > 0 ? 'success' : 'info',
        garminSyncMessage(
          result.changes,
          parsed.received,
          importParts({ days: result.dayCount, ...result.counts }),
        ),
      );
    if (result.changes > 0) healthImported(result.changes);
    return result.changes;
  } catch (err) {
    const code = err instanceof GarminError ? err.code : 'http';
    writeGarminState({ error: code });
    // Jamais l'objet d'erreur (il pourrait citer une réponse) : un code seulement.
    console.warn('[garmin] synchro impossible :', code);
    if (opts.manual) notify('error', GARMIN_ERROR_TEXT[code]);
    return null;
  } finally {
    window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_HEALTH_ATTEMPT));
  }
}
