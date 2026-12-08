/**
 * Apple Santé via l'app Raccourcis (iPhone) — chargé à la demande, seulement sur iPhone
 * (lib/health-shortcut-gate.ts). Validation et règles : packages/core health-import.domain.
 *
 * - `launchHealthImport` lance le raccourci « Kinetic Santé » (x-callback-url) avec les
 *   fenêtres des séances récentes en entrée, et garde un jeton à usage unique ; Raccourcis
 *   revient par com.lamajoker.kinetic://open/sante?n=<jeton>&result=… (ou sante-erreur,
 *   sante-annule : `healthReturn`).
 * - `importHealthLink` refuse un lien sans le jeton du dernier lancement (moins de 15 min :
 *   une autre app ou une page web ne peut rien injecter), le valide et écrit d'un coup les
 *   données (HEALTH_DAYS, pesées, métriques de séance, activités), puis prévient la page
 *   Poids et la routine (EVENT_HEALTH_IMPORTED).
 * - `sendWeightToHealth` (option « Envoyer mes pesées à Santé ») lance « Kinetic Pesée »
 *   après une pesée saisie dans Kinetic ; le raccourci l'écrit dans Santé puis rouvre
 *   `open/sante-pesee?n=<jeton>&ok=1`.
 * - `autoImportIfDue` (via `shortcutHealthToday`, appelé par la routine à l'ouverture et au
 *   retour dans l'app) : import automatique (option), au plus une fois par jour, jamais
 *   pendant une séance, au plus un lancement toutes les 6 h (pas de boucle si le raccourci
 *   manque ou échoue).
 */
import {
  HEALTH_CANCEL_PREFIX,
  HEALTH_ERROR_PREFIX,
  HEALTH_LINK_PREFIX,
  HEALTH_NO_DATA_MESSAGE,
  HEALTH_WEIGHT_OK_PREFIX,
  HEALTH_SHORTCUT_NAME,
  HEALTH_WEIGHT_SHORTCUT_NAME,
  STORAGE_KEYS,
  applyHealthImport,
  buildImportRequest,
  buildWeightRequest,
  healthLinkNonce,
  launchTokenValid,
  localIsoDay,
  parseHealthPayload,
  shortcutRunUrl,
  weightSendNeeded,
  type HealthPendingLaunch,
  type StorageWrite,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { loadSessions } from './training/storage';
import { notify } from './notify';
import { healthShortcutsAvailable, testIphone } from './health-shortcut-gate';
import { healthEnabled, healthPlatform } from './health';

export { healthShortcutsAvailable };

/** Délai minimal entre deux lancements automatiques. */
export const AUTO_IMPORT_MIN_GAP_MS = 6 * 3600_000;
/** Pas d'import automatique dans les 5 min après l'envoi d'une pesée (un seul aller-retour). */
export const WEIGHT_SEND_QUIET_MS = 5 * 60_000;

// ─── Réglages de l'appareil (localStorage) ───────────────────────────────────

export interface HealthShortcutPrefs {
  /** Importer chaque jour à la première ouverture. */
  auto: boolean;
  /** Envoyer les pesées à Santé (lot C). */
  sendWeights: boolean;
}

export function readShortcutPrefs(): HealthShortcutPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.HEALTH_SHORTCUT_PREFS) ?? '{}') as {
      auto?: unknown;
      sendWeights?: unknown;
    };
    return { auto: raw?.auto === true, sendWeights: raw?.sendWeights === true };
  } catch {
    return { auto: false, sendWeights: false };
  }
}

export function writeShortcutPrefs(prefs: HealthShortcutPrefs): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.HEALTH_SHORTCUT_PREFS,
      JSON.stringify({ auto: prefs.auto, sendWeights: prefs.sendWeights }),
    );
  } catch {
    /* localStorage indisponible */
  }
}

function readIso(key: string): string | null {
  try {
    const v = localStorage.getItem(key);
    return v && Number.isFinite(Date.parse(v)) ? v : null;
  } catch {
    return null;
  }
}

function writeIso(key: string, now: Date): void {
  try {
    localStorage.setItem(key, now.toISOString());
  } catch {
    /* localStorage indisponible */
  }
}

/** Date ISO du dernier import réussi sur cet appareil. */
export function lastHealthImportAt(): string | null {
  return readIso(STORAGE_KEYS.HEALTH_LAST_IMPORT);
}

// ─── Jetons de lancement (localStorage, propres à l'iPhone) ──────────────────

/** `import` : raccourci « Kinetic Santé » ; `weight` : envoi d'une pesée à Santé (lot C). */
export type HealthLaunchKind = 'import' | 'weight';
/**
 * `used` : jeton du lancement déjà revenu (un 2e retour du même lancement est ignoré) ;
 * `failed` : ce retour était un échec (Profil : « Dernier essai : échoué »).
 */
type PendingLaunches = Partial<
  Record<HealthLaunchKind, HealthPendingLaunch & { used?: string; failed?: boolean }>
>;

function readPending(): PendingLaunches {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.HEALTH_PENDING) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as PendingLaunches) : {};
  } catch {
    return {};
  }
}

function writePending(p: PendingLaunches): void {
  try {
    localStorage.setItem(STORAGE_KEYS.HEALTH_PENDING, JSON.stringify(p));
  } catch {
    /* localStorage indisponible */
  }
}

/** Date ISO du dernier lancement de ce type (anti-boucle), même déjà revenu. */
function lastLaunchAt(kind: HealthLaunchKind = 'import'): string | null {
  const at = readPending()[kind]?.at;
  return typeof at === 'string' && Number.isFinite(Date.parse(at)) ? at : null;
}

/** Tire et garde le jeton d'un lancement (32 caractères hexadécimaux aléatoires). */
export function startHealthLaunch(kind: HealthLaunchKind, now: Date): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const n = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  writePending({ ...readPending(), [kind]: { n, at: now.toISOString() } });
  return n;
}

/**
 * Le lien vient-il du dernier lancement de ce type (même jeton, moins de 15 min) ? Si oui,
 * le jeton est consommé : le même lien rejoué plus tard est refusé.
 */
export function takeHealthLaunch(kind: HealthLaunchKind, url: string, now: Date): boolean {
  const pending = readPending();
  const p = pending[kind];
  const ok = launchTokenValid(
    healthLinkNonce(url),
    p && typeof p.n === 'string' && typeof p.at === 'string' ? p : null,
    now,
  );
  if (ok) {
    // Jeton consommé ; l'heure du lancement reste (anti-boucle de l'import automatique).
    pending[kind] = { n: '', at: p!.at, used: p!.n };
    writePending(pending);
  }
  return ok;
}

/**
 * Le lien est-il un 2e retour d'un lancement déjà revenu ? Le raccourci rouvre Kinetic par
 * « Ouvrir les URL », puis Raccourcis appelle encore x-success ou x-error : ce doublon est
 * ignoré sans message (le jeton n'est plus valable, mais ce n'est pas un lien étranger).
 */
export function healthLaunchAnswered(kind: HealthLaunchKind, url: string): boolean {
  const used = readPending()[kind]?.used;
  return typeof used === 'string' && used !== '' && healthLinkNonce(url) === used;
}

/**
 * Dernier lancement de « Kinetic Santé » : date, retour reçu ou non (Profil : « Le
 * raccourci n'a rien renvoyé »), retour en échec (« Dernier essai : échoué »).
 */
export function importLaunchState(): { at: string | null; answered: boolean; failed: boolean } {
  const p = readPending().import;
  return { at: lastLaunchAt(), answered: !!p && p.n === '', failed: p?.failed === true };
}

/** Prévient le Profil qu'un retour du raccourci vient d'être traité (réussi ou non). */
export const HEALTH_ATTEMPT_EVENT = STORAGE_KEYS.EVENT_HEALTH_ATTEMPT;

/** Retour du lancement d'import traité : échec retenu (ou non), puis le Profil est prévenu. */
function importAttemptDone(failed: boolean): void {
  const pending = readPending();
  if (pending.import) {
    pending.import.failed = failed;
    writePending(pending);
  }
  window.dispatchEvent(new CustomEvent(HEALTH_ATTEMPT_EVENT));
}

/**
 * Un import attend-il sa réponse (jeton non consommé, moins de 15 min) ? Sert à reconnaître
 * un raccourci qui renvoie le lien sans le bon `n` (« [n] » resté tel quel, oublié).
 */
function importAwaited(now: Date): boolean {
  const p = readPending().import;
  return (
    !!p && typeof p.n === 'string' && typeof p.at === 'string' && launchTokenValid(p.n, p, now)
  );
}

// ─── Lancement du raccourci ──────────────────────────────────────────────────

function testMode(): boolean {
  return import.meta.env.VITE_E2E === 'true' && testIphone();
}

/** Ouvre l'app Raccourcis (Capacitor iOS confie un scheme étranger à UIApplication.open). */
function openShortcutUrl(url: string): void {
  if (testMode()) {
    // Build E2E : URL gardée pour le test au lieu d'ouvrir Raccourcis.
    (window as Window & { __kineticLastShortcutUrl?: string }).__kineticLastShortcutUrl = url;
    return;
  }
  try {
    window.location.href = url;
  } catch {
    window.open(url, '_system');
  }
}

/** Lance « Kinetic Santé ». Renvoie l'URL lancée (null hors iPhone). */
export async function launchHealthImport(now: Date = new Date()): Promise<string | null> {
  if (!healthShortcutsAvailable()) return null;
  const deps = await getDeps();
  const [sessions, metrics] = await Promise.all([
    loadSessions(deps.storage),
    deps.storage.get<Record<string, unknown>>(STORAGE_KEYS.HEALTH_SESSION_METRICS),
  ]);
  const nonce = startHealthLaunch('import', now);
  const request = buildImportRequest(sessions, metrics, now, nonce);
  const url = shortcutRunUrl(HEALTH_SHORTCUT_NAME, JSON.stringify(request), nonce);
  openShortcutUrl(url);
  return url;
}

// ─── Lien de retour ──────────────────────────────────────────────────────────

export interface HealthImportOutcome {
  ok: boolean;
  /** Éléments ajoutés ou modifiés. */
  changes: number;
}

const plural = (n: number, word: string): string => `${n} ${word}${n > 1 ? 's' : ''}`;

export interface ImportSummary {
  changes: number;
  /** Jours avec des mesures du jour (pas, énergie, sommeil, cœur). */
  days: number;
  weights: number;
  sessions: number;
  activities: number;
  /** Éléments valides reçus (0 et rien de rejeté : Santé n'a rien donné). */
  received: number;
  rejected: number;
}

/**
 * Message de fin d'import : « Santé importée : 14 jours, 2 pesées, 1 séance, 2 activités »,
 * « Rien de nouveau dans Santé », ou l'absence de données (accès à Santé refusé).
 */
export function importMessage(s: ImportSummary): string {
  if (s.received === 0 && s.rejected === 0) return HEALTH_NO_DATA_MESSAGE;
  const parts = [
    s.days > 0 ? plural(s.days, 'jour') : '',
    s.weights > 0 ? plural(s.weights, 'pesée') : '',
    s.sessions > 0 ? plural(s.sessions, 'séance') : '',
    s.activities > 0 ? plural(s.activities, 'activité') : '',
  ].filter((p) => p !== '');
  const base =
    s.changes === 0
      ? 'Rien de nouveau dans Santé'
      : parts.length > 0
        ? `Santé importée : ${parts.join(', ')}`
        : 'Santé importée';
  return s.rejected > 0
    ? `${base} (${plural(s.rejected, 'valeur')} ignorée${s.rejected > 1 ? 's' : ''})`
    : base;
}

/** Lien sans le jeton du dernier lancement : rien n'est lu ni écrit. */
export const HEALTH_EXPIRED_MESSAGE = "Lien Santé expiré. Relance l'import depuis Kinetic.";
/** Lien sans `n` lisible pendant un import en attente : raccourci mal construit (rien écrit). */
export const HEALTH_NO_CODE_MESSAGE =
  "Le raccourci n'a pas renvoyé le code n. Vérifie la dernière étape du guide.";

/**
 * Valide le lien du raccourci et écrit en UNE fois les clés modifiées. Rien n'est écrit si
 * le lien est refusé. Sans effet hors iPhone (Android et web : comme avant).
 */
export async function importHealthLink(
  url: string,
  now: Date = new Date(),
): Promise<HealthImportOutcome> {
  if (!healthShortcutsAvailable()) return { ok: false, changes: 0 };
  if (!takeHealthLaunch('import', url, now)) {
    // Même refus dans tous les cas (rien n'est lu ni écrit) ; seul le message change.
    if (healthLaunchAnswered('import', url)) return { ok: false, changes: 0 };
    const noCode = healthLinkNonce(url) === null && importAwaited(now);
    notify('error', noCode ? HEALTH_NO_CODE_MESSAGE : HEALTH_EXPIRED_MESSAGE);
    return { ok: false, changes: 0 };
  }
  const parsed = parseHealthPayload(url, now);
  if (!parsed.ok) {
    notify('error', parsed.message);
    importAttemptDone(true);
    return { ok: false, changes: 0 };
  }
  const deps = await getDeps();
  const K = STORAGE_KEYS;
  try {
    const [days, weights, dismissed, metrics, activities, sessions] = await Promise.all([
      deps.storage.get<unknown>(K.HEALTH_DAYS),
      deps.storage.get<unknown>(K.BODYWEIGHT_ENTRIES),
      deps.storage.get<unknown>(K.HEALTH_DISMISSED_WEIGHTS),
      deps.storage.get<unknown>(K.HEALTH_SESSION_METRICS),
      deps.storage.get<unknown>(K.HEALTH_ACTIVITIES),
      loadSessions(deps.storage),
    ]);
    const result = applyHealthImport(
      {
        days,
        weights: Array.isArray(weights)
          ? (weights as Array<{ date: string }>).filter(
              (w) => !!w && typeof w === 'object' && typeof w.date === 'string',
            )
          : [],
        dismissed,
        metrics,
        activities,
        sessions,
      },
      parsed.data,
      now,
    );
    const writes: StorageWrite[] = [];
    if (result.changed.days) writes.push({ key: K.HEALTH_DAYS, value: result.days });
    if (result.changed.weights) writes.push({ key: K.BODYWEIGHT_ENTRIES, value: result.weights });
    if (result.changed.metrics)
      writes.push({ key: K.HEALTH_SESSION_METRICS, value: result.metrics });
    if (result.changed.activities)
      writes.push({ key: K.HEALTH_ACTIVITIES, value: result.activities });
    if (writes.length > 0) await deps.storage.setMany(writes);
    // Santé n'a rien donné (accès refusé) : « Dernier import » n'avance pas.
    const empty = parsed.received === 0 && parsed.rejected === 0;
    if (!empty) writeIso(STORAGE_KEYS.HEALTH_LAST_IMPORT, now);
    // Message d'abord : les validations de tâches (+XP) de la routine s'affichent après.
    notify(
      result.changes > 0 ? 'success' : 'info',
      importMessage({
        changes: result.changes,
        days: result.dayCount,
        weights: result.counts.weights,
        sessions: result.counts.sessions,
        activities: result.counts.activities,
        received: parsed.received,
        rejected: parsed.rejected,
      }),
    );
    // Santé n'a rien donné (accès refusé) : essai échoué pour le Profil.
    importAttemptDone(empty);
    // Page Poids ouverte : pesées relues (bodyweight.page.ts).
    window.dispatchEvent(
      new CustomEvent(K.EVENT_HEALTH_IMPORTED, { detail: { changes: result.changes } }),
    );
    // Routine : tâches pas et sommeil relues tout de suite.
    const alpine = (window as { Alpine?: { store(name: string): unknown } }).Alpine;
    void (
      alpine?.store('vitalite') as { syncHealth?: () => Promise<void> } | undefined
    )?.syncHealth?.();
    return { ok: true, changes: result.changes };
  } catch (err) {
    console.warn('[health] import failed:', err);
    notify('error', 'Import Santé impossible. Réessaie.');
    importAttemptDone(true);
    return { ok: false, changes: 0 };
  }
}

/**
 * Retour de Raccourcis (lien `open/sante…`) : import, raccourci introuvable ou en erreur,
 * import annulé, pesée écrite dans Santé. Ignoré hors iPhone et sans le jeton du lancement.
 */
export async function healthReturn(url: string, now: Date = new Date()): Promise<void> {
  if (url.startsWith(HEALTH_LINK_PREFIX)) {
    await importHealthLink(url, now);
    return;
  }
  if (!healthShortcutsAvailable()) return;
  if (url.startsWith(HEALTH_WEIGHT_OK_PREFIX)) {
    if (takeHealthLaunch('weight', url, now)) notify('success', 'Pesée envoyée à Santé');
    return;
  }
  const error = url.startsWith(HEALTH_ERROR_PREFIX);
  if (!takeHealthLaunch('import', url, now)) {
    // Erreur d'un envoi de pesée (annulation par l'utilisateur et 2e retour d'un envoi
    // réussi : sans message ; le jeton d'une annulation expire seul en 15 min).
    if (error && takeHealthLaunch('weight', url, now)) notify('error', HEALTH_WEIGHT_FAILED);
    return;
  }
  if (error)
    notify(
      'error',
      `Le raccourci «\u00a0${HEALTH_SHORTCUT_NAME}\u00a0» n'a pas marché. Vérifie qu'il est installé sous ce nom.`,
    );
  else if (url.startsWith(HEALTH_CANCEL_PREFIX)) notify('info', 'Import Santé annulé.');
  importAttemptDone(true);
}

/** Raccourci « Kinetic Pesée » absent ou en erreur (la pesée reste enregistrée dans Kinetic). */
export const HEALTH_WEIGHT_FAILED = `Pesée gardée dans Kinetic, pas envoyée à Santé : vérifie le raccourci «\u00a0${HEALTH_WEIGHT_SHORTCUT_NAME}\u00a0» et son accès à Santé.`;

// ─── Envoi des pesées à Santé (« Kinetic Pesée ») ────────────────────────────

/**
 * Après une pesée saisie dans Kinetic : lance « Kinetic Pesée » pour l'écrire dans Santé.
 * Seulement sur iPhone, option activée, sauf si Apple Santé écrit déjà (IPA d'essai avec
 * l'accès HealthKit accordé, lib/health.ts), et si le poids ou la masse grasse du jour
 * changent (`prev` : pesée de ce jour avant la saisie ; une pesée venue de Santé gardée
 * telle quelle n'est pas renvoyée). Une correction s'AJOUTE dans Santé (le raccourci ne
 * peut rien supprimer) : le guide demande de retirer l'ancienne dans l'app Santé. Au
 * prochain import, Santé renvoie ces pesées : ignorées, puisqu'une saisie manuelle existe
 * ce jour-là (planWeightImport). Renvoie l'URL lancée, sinon null.
 */
export function sendWeightToHealth(
  entry: { weight: number; bodyFatPct: number | null },
  day: string,
  prev: { weight?: unknown; bodyFatPct?: unknown } | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!healthShortcutsAvailable() || !readShortcutPrefs().sendWeights) return null;
  if ((healthPlatform() === 'ios' && healthEnabled()) || !weightSendNeeded(prev, entry))
    return null;
  const request = buildWeightRequest(entry.weight, entry.bodyFatPct, day, now, '');
  if (!request) return null;
  // Jeton tiré seulement pour une pesée valable (sinon le lancement précédent resterait).
  request.n = startHealthLaunch('weight', now);
  const url = shortcutRunUrl(
    HEALTH_WEIGHT_SHORTCUT_NAME,
    JSON.stringify(request),
    request.n,
    HEALTH_WEIGHT_OK_PREFIX,
  );
  openShortcutUrl(url);
  return url;
}

// ─── Import automatique ──────────────────────────────────────────────────────

export interface AutoImportContext {
  available: boolean;
  prefs: HealthShortcutPrefs;
  lastImport: string | null;
  lastLaunch: string | null;
  /** Dernier envoi d'une pesée (« Kinetic Pesée ») : pas d'import juste derrière. */
  lastWeightLaunch?: string | null;
  now: Date;
  sessionActive: boolean;
  onboarding: boolean;
}

/** Faut-il lancer le raccourci maintenant ? (une fois par jour, 6 h entre deux lancements) */
export function autoImportDue(c: AutoImportContext): boolean {
  if (!c.available || !c.prefs.auto || c.onboarding || c.sessionActive) return false;
  if (c.lastImport && localIsoDay(new Date(c.lastImport)) === localIsoDay(c.now)) return false;
  // Lancé il y a moins de `ms` ? Horloge reculée (date future) : on ne bloque pas indéfiniment.
  const recent = (at: string | null | undefined, ms: number): boolean => {
    const gap = c.now.getTime() - Date.parse(at ?? '');
    return gap >= 0 && gap < ms;
  };
  return (
    !recent(c.lastLaunch, AUTO_IMPORT_MIN_GAP_MS) &&
    !recent(c.lastWeightLaunch, WEIGHT_SEND_QUIET_MS)
  );
}

/** À l'ouverture et au retour dans l'app : lance l'import si c'est le moment. */
export async function autoImportIfDue(now: Date = new Date()): Promise<boolean> {
  if (!healthShortcutsAvailable()) return false;
  const prefs = readShortcutPrefs();
  if (!prefs.auto) return false;
  const deps = await getDeps();
  const [profile, active] = await Promise.all([
    deps.storage.get<unknown>(STORAGE_KEYS.USER_PROFILE),
    deps.storage.get<unknown>(STORAGE_KEYS.TRAINING_ACTIVE_SESSION),
  ]);
  const due = autoImportDue({
    available: true,
    prefs,
    lastImport: lastHealthImportAt(),
    lastLaunch: lastLaunchAt(),
    lastWeightLaunch: lastLaunchAt('weight'),
    now,
    sessionActive: active !== null,
    onboarding: !profile || window.location.pathname === '/onboarding',
  });
  if (!due) return false;
  return (await launchHealthImport(now)) !== null;
}

// ─── Routine (pas et sommeil du jour) ────────────────────────────────────────

/*
 * Tâches pas / sommeil décochées à la main : Santé (Health Connect ou raccourci iPhone) ne
 * les recoche plus ce jour-là, sinon décocher puis rouvrir l'app redonnerait les XP en
 * boucle (stores/vitalite.ts, aussi sur Android).
 */

/** Tâches décochées à la main le jour `day` (« AAAA-MM-JJ »). */
export function healthAutoOff(day: string): string[] {
  try {
    const r = JSON.parse(localStorage.getItem(STORAGE_KEYS.HEALTH_AUTO_OFF) ?? 'null') as {
      day?: unknown;
      ids?: unknown;
    } | null;
    return r?.day === day && Array.isArray(r.ids)
      ? r.ids.filter((i): i is string => typeof i === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Retient qu'une tâche a été décochée à la main aujourd'hui. */
export function rememberAutoOff(day: string, taskId: string): void {
  try {
    const ids = [...new Set([...healthAutoOff(day), taskId])];
    localStorage.setItem(STORAGE_KEYS.HEALTH_AUTO_OFF, JSON.stringify({ day, ids }));
  } catch {
    /* localStorage indisponible */
  }
}

/** Pas d'aujourd'hui et sommeil de la nuit dernière, lus dans HEALTH_DAYS. */
export async function todayFromHealthDays(
  now: Date = new Date(),
): Promise<{ steps: number | null; sleepMinutes: number | null }> {
  const deps = await getDeps();
  const days = await deps.storage.get<Record<string, { steps?: unknown; sleepMin?: unknown }>>(
    STORAGE_KEYS.HEALTH_DAYS,
  );
  const rec = days && typeof days === 'object' ? days[localIsoDay(now)] : undefined;
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  return { steps: num(rec?.steps), sleepMinutes: num(rec?.sleepMin) };
}

/**
 * Pour la routine (vitalite.syncHealth, à l'ouverture et au retour dans l'app) : complète
 * les pas et le sommeil du jour avec HEALTH_DAYS, et lance l'import automatique s'il est dû.
 */
export async function shortcutHealthToday(current: {
  steps: number | null;
  sleepMinutes: number | null;
}): Promise<{ steps: number | null; sleepMinutes: number | null }> {
  void autoImportIfDue().catch(() => false);
  if (current.steps !== null && current.sleepMinutes !== null) return current;
  const today = await todayFromHealthDays();
  return {
    steps: current.steps ?? today.steps,
    sleepMinutes: current.sleepMinutes ?? today.sleepMinutes,
  };
}
