/**
 * Health Connect élargi (Android seulement, chargé à la demande) : pesées d'autres apps
 * (balance, Garmin Connect…), activités, FC au repos, VFC, calories actives, sommeil par
 * phases, et énergie / FC moyenne sur la fenêtre des séances Kinetic récentes.
 *
 * Validation et règles : packages/core hc-import.domain (réponses brutes → charge commune)
 * puis lib/health-store.ts (mêmes stockages et mêmes écrans que l'import Apple Santé, source
 * `hc`). Chaque lecture est isolée : une permission refusée laisse ce type vide sans bloquer
 * les autres. Les pesées écrites par Kinetic sont ignorées (pas de boucle).
 *
 * État propre à l'appareil (localStorage, jamais synchronisé) : HEALTH_HC_STATE
 * { lastImport?, lastAttempt? } (anti-boucle de l'import automatique, lib/device-health-gate.ts).
 */
import {
  STORAGE_KEYS,
  hcToPayload,
  lastImportLabel,
  pendingSessionWindows,
  type HcRawInput,
} from '@kinetic/core';
import type { HealthDataType } from '@capgo/capacitor-health';
import { getDeps } from '../deps';
import { loadSessions } from './training/storage';
import { notify } from './notify';
import { READ_ANDROID, WRITE, healthEnabled, healthPlatform, loadPlugin } from './health';
import { healthImported, importParts, storeHealthImport } from './health-store';

/** Jours relus à chaque import (30 au premier : Health Connect garde ~30 jours sans l'historique). */
export const HC_IMPORT_DAYS = 14;
export const HC_FIRST_IMPORT_DAYS = 30;
/**
 * Mesures lues au plus par type. Le plugin lit du plus ANCIEN au plus récent et s'arrête à cette
 * limite : trop basse, ce sont les derniers jours qui manquent (VFC écrite toutes les 5 min).
 */
const READ_LIMIT = 10_000;

export interface HcState {
  lastImport?: string | undefined;
  lastAttempt?: string | undefined;
}

export function readHcState(): HcState {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.HEALTH_HC_STATE) ?? '{}') as unknown;
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const iso = (v: unknown) =>
      typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined;
    return { lastImport: iso(r.lastImport), lastAttempt: iso(r.lastAttempt) };
  } catch {
    return {};
  }
}

function writeHcState(patch: HcState): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.HEALTH_HC_STATE,
      JSON.stringify({ ...readHcState(), ...patch }),
    );
  } catch {
    /* localStorage indisponible */
  }
}

const android = (): boolean => healthPlatform() === 'android' && healthEnabled();

/** Permissions ajoutées en v9.35 (les pas et le sommeil étaient déjà demandés). */
const isNew = (t: unknown): t is HealthDataType =>
  typeof t === 'string' && t !== 'steps' && t !== 'sleep';

/**
 * Nouvelles permissions de lecture pas encore accordées (testeurs inscrits avant v9.35),
 * SANS afficher de feuille. [] hors Android, Health Connect désactivé ou en cas d'erreur.
 */
export async function hcMissingPermissions(): Promise<HealthDataType[]> {
  if (!android()) return [];
  try {
    const st = await (
      await loadPlugin()
    ).health.checkAuthorization({ read: READ_ANDROID, write: WRITE });
    return Array.isArray(st.readDenied) ? st.readDenied.filter(isNew) : [];
  } catch {
    return [];
  }
}

/**
 * Demande toutes les permissions (feuille Health Connect) : SEULEMENT sur un toucher, jamais
 * automatiquement (Android ne montre plus la feuille après 2 refus). Renvoie celles qui
 * manquent encore.
 */
export async function requestHcPermissions(): Promise<HealthDataType[]> {
  if (!android()) return [];
  try {
    const st = await (
      await loadPlugin()
    ).health.requestAuthorization({ read: READ_ANDROID, write: WRITE });
    return Array.isArray(st.readDenied) ? st.readDenied.filter(isNew) : [];
  } catch {
    return READ_ANDROID.filter(isNew);
  }
}

/** Profil : nouvelles permissions manquantes et « Dernier import : … ». */
export async function hcProfileState(
  now: Date = new Date(),
): Promise<{ missing: number; label: string }> {
  return {
    missing: (await hcMissingPermissions()).length,
    label: lastImportLabel(readHcState().lastImport ?? null, now),
  };
}

type Range = { startDate: string; endDate: string };

/**
 * Plages de `from` (minuit local) à `to` pour les totaux par jour : le plugin découpe en
 * tranches de 24 h fixes. Un jour de 23 ou 25 h (changement d'heure) est demandé seul et
 * coupe la plage : chaque tranche commence ainsi à minuit, heure locale.
 */
export function dayRanges(from: Date, to: Date): Range[] {
  const out: Range[] = [];
  const push = (a: Date, b: Date) => {
    if (b > a) out.push({ startDate: a.toISOString(), endDate: b.toISOString() });
  };
  let seg = new Date(from);
  for (let cur = new Date(from); cur < to; ) {
    const next = new Date(cur);
    next.setDate(next.getDate() + 1);
    if (next.getTime() - cur.getTime() !== 86_400_000) {
      push(seg, cur);
      push(cur, next < to ? next : to);
      seg = next;
    }
    cur = next;
  }
  push(seg, to);
  return out;
}

/**
 * Lit Health Connect (réponses brutes, validées ensuite par hcToPayload). `allFailed` :
 * toutes les lectures ont échoué (Health Connect indisponible), à distinguer d'un vide.
 */
export async function readHcRaw(
  now: Date,
  windows: ReadonlyArray<{ start: number; end: number }>,
  days: number,
): Promise<HcRawInput & { allFailed: boolean }> {
  const { health } = await loadPlugin();
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - days);
  const range = { startDate: from.toISOString(), endDate: now.toISOString() };
  let reads = 0;
  let failed = 0;
  const safe = async <T>(read: () => Promise<{ samples?: T[] }>): Promise<T[]> => {
    reads++;
    try {
      const r = await read();
      return Array.isArray(r?.samples) ? r.samples : [];
    } catch {
      failed++;
      return []; // permission refusée (SecurityException), type absent : vide
    }
  };
  const samples = (dataType: HealthDataType) =>
    safe(() => health.readSamples({ dataType, ...range, limit: READ_LIMIT }));
  const aggregated = (dataType: HealthDataType, aggregation: 'sum' | 'average', r: Range) =>
    safe(() => health.queryAggregated({ dataType, ...r, bucket: 'day', aggregation }));
  const daily = async (dataType: HealthDataType) =>
    (await Promise.all(dayRanges(from, now).map((r) => aggregated(dataType, 'sum', r)))).flat();

  const sessions = [];
  for (const w of windows) {
    const r = {
      startDate: new Date(w.start).toISOString(),
      endDate: new Date(w.end).toISOString(),
    };
    const [kcal, hr] = await Promise.all([
      aggregated('calories', 'sum', r),
      aggregated('heartRate', 'average', r),
    ]);
    const values = (l: Array<{ value?: unknown }>) =>
      l.map((s) => s.value).filter((v): v is number => typeof v === 'number');
    const k = values(kcal);
    const h = values(hr);
    sessions.push({
      start: r.startDate,
      end: r.endDate,
      kcal: k.length > 0 ? k.reduce((a, b) => a + b, 0) : null,
      hrAvg: h.length > 0 ? h.reduce((a, b) => a + b, 0) / h.length : null,
    });
  }
  const [steps, calories, restingHr, hrv, sleep, weight, bodyFat, workouts] = await Promise.all([
    daily('steps'),
    daily('calories'),
    samples('restingHeartRate'),
    samples('heartRateVariability'),
    samples('sleep'),
    samples('weight'),
    samples('bodyFat'),
    safe(async () => ({
      samples: (await health.queryWorkouts({ ...range, limit: 500 })).workouts,
    })),
  ]);
  return {
    steps,
    calories,
    restingHr,
    hrv,
    sleep,
    weight,
    bodyFat,
    workouts,
    sessions,
    allFailed: failed === reads,
  };
}

/** Message de fin d'un import lancé à la main (ou du premier import réussi). */
export function hcImportMessage(changes: number, received: number, parts: string): string {
  // Cause la plus probable : l'app de la montre ne partage pas encore avec Health Connect.
  if (received === 0)
    return 'Rien dans Health Connect pour l’instant. Vérifie que Garmin Connect (ou ta balance) y partage ses données, puis réessaie.';
  if (changes === 0) return 'Déjà à jour : rien de nouveau dans Health Connect';
  return parts !== '' ? `Health Connect importé : ${parts}` : 'Health Connect importé';
}

/**
 * Importe Health Connect (source `hc`). `manual` : message de fin (sinon silencieux, sauf
 * au premier import qui reçoit des données). `opts.manual` est relu à la fin : un toucher
 * pendant un import automatique en cours obtient aussi le message (lib/device-health).
 * Renvoie le nombre d'éléments ajoutés ou modifiés, null si rien n'a été lu (hors Android,
 * Health Connect désactivé, erreur).
 */
export async function importHealthConnect(
  now: Date = new Date(),
  opts: { manual?: boolean } = {},
): Promise<number | null> {
  if (!android()) return null;
  // Écrit AVANT la lecture : un import qui plante n'est pas relancé en boucle.
  writeHcState({ lastAttempt: now.toISOString() });
  try {
    const deps = await getDeps();
    const [sessions, metrics] = await Promise.all([
      loadSessions(deps.storage),
      deps.storage.get<Record<string, unknown>>(STORAGE_KEYS.HEALTH_SESSION_METRICS),
    ]);
    const first = !readHcState().lastImport;
    const raw = await readHcRaw(
      now,
      pendingSessionWindows(sessions, metrics, now, 'hc'),
      first ? HC_FIRST_IMPORT_DAYS : HC_IMPORT_DAYS,
    );
    // Aucune lecture n'a abouti : panne, pas « aucune donnée ».
    if (raw.allFailed) throw new Error('hc');
    const parsed = hcToPayload(raw, now);
    const result = await storeHealthImport(parsed.data, 'hc', now);
    if (parsed.received > 0) writeHcState({ lastImport: now.toISOString() });
    // Premier import qui reçoit des données (souvent automatique) : bilan affiché une fois.
    if (opts.manual || (first && parsed.received > 0))
      notify(
        result.changes > 0 ? 'success' : 'info',
        hcImportMessage(
          result.changes,
          parsed.received,
          importParts({ days: result.dayCount, ...result.counts }),
        ),
      );
    if (result.changes > 0) healthImported(result.changes);
    return result.changes;
  } catch {
    // Jamais l'objet d'erreur natif dans les journaux (il peut citer des données de santé).
    console.warn('[health] Health Connect import failed');
    if (opts.manual) notify('error', 'Import Health Connect impossible. Réessaie.');
    return null;
  }
}
