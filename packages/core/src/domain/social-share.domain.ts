/**
 * Amis : résumés PUBLIÉS par l'app (docs/architecture/friends.md § 3), codes
 * d'invitation et pseudo.
 *
 * Ce module est le seul à décider de ce qui quitte l'appareil pour les amis. Il ne
 * lit que des séances (nom, modèle, dates, séries : charge, répétitions, durée,
 * distance) et la série de jours : JAMAIS poids corporel, mensurations, photos,
 * nutrition, notes de séries, ressenti (RPE) ni calories. Les objets produits ont
 * exactement les clés acceptées par le serveur (schéma fermé, migration 012), des
 * nombres bornés et des textes nettoyés ; leur taille est vérifiée.
 *
 * Pur — aucune dépendance d'E/S.
 */
import { isWarmupSet, sidesOf } from './workout-sets.domain.js';
import { e1rm } from './progression.domain.js';
import { frenchSessionName } from './session-names.domain.js';
import { currentStreak, type StreakState } from './streak.domain.js';

// ─── Types publiés (identiques au serveur) ───────────────────────────────────

export type SocialVisibility = 'none' | 'stats' | 'sessions';

export interface SharedSet {
  weightKg?: number;
  reps?: number;
  durationSec?: number;
  distanceM?: number;
}

export interface SharedRecord extends SharedSet {
  exercise: string;
  /** « AAAA-MM-JJ ». */
  date: string;
  e1rmKg?: number;
}

export interface SharedStats {
  streak: number;
  sessionsThisMonth: number;
  tonnageThisMonth: number;
  /** « AAAA-MM ». */
  month: string;
  recentRecords: SharedRecord[];
  updatedAt: string;
}

export interface SharedExercise {
  name: string;
  sets: number;
  best?: SharedSet | null;
}

export interface SharedSession {
  name: string;
  templateName?: string | null;
  startedAt: string;
  durationMin: number;
  setCount?: number;
  tonnageKg?: number;
  topExercises: SharedExercise[];
}

/** Séance locale : seuls ces champs sont lus. */
export interface ShareableSession {
  id: string;
  name: string;
  templateId?: string | undefined;
  startedAt: string;
  endedAt?: string | undefined;
  durationMin?: number | undefined;
  entries: ReadonlyArray<{
    exerciseId: string;
    sets: ReadonlyArray<{
      reps: number;
      weightKg: number;
      kind?: string | undefined;
      durationSec?: number | undefined;
      distanceM?: number | undefined;
    }>;
  }>;
}

export interface NamedItem {
  id: string;
  name: string;
}

// ─── Limites (serveur) ───────────────────────────────────────────────────────

export const SHARED_STATS_MAX_BYTES = 8192;
export const SHARED_SESSION_MAX_BYTES = 4096;
export const SHARED_MAX_RECORDS = 5;
export const SHARED_MAX_EXERCISES = 5;
/** Séances gardées par le serveur pour un compte. */
export const SHARED_SESSIONS_KEPT = 30;
export const HANDLE_MIN = 2;
export const HANDLE_MAX = 24;

/** Alphabet des codes d'invitation (ni 0/O, ni 1/I/L). */
export const INVITE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const INVITE_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

/**
 * Caractère de contrôle (C0/C1), invisible ou bidi : refusé par le serveur (mêmes
 * plages que `social_text_ok`, migration 012).
 */
export function isForbiddenChar(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0xfeff
  );
}

const hasForbidden = (text: string): boolean =>
  [...text].some((ch) => isForbiddenChar(ch.codePointAt(0)!));

// ─── Textes ──────────────────────────────────────────────────────────────────

/** Longueur en caractères (points de code), comme `char_length` côté serveur. */
export function charLength(text: string): number {
  return [...text].length;
}

/** Octets UTF-8 d'un texte (taille des charges). */
export function utf8Length(text: string): number {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * Texte affichable publié : caractères interdits retirés, espaces regroupés, coupé à
 * `max` caractères. '' s'il ne reste rien.
 */
export function cleanSharedText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  const text = [...raw]
    .map((ch) => (isForbiddenChar(ch.codePointAt(0)!) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = [...text];
  return chars.length <= max ? text : chars.slice(0, max).join('').trim();
}

/** Pseudo normalisé (espaces regroupés), comme `ensure_social_profile`. */
export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/** Motif de refus d'un pseudo (mêmes règles que le serveur), null s'il est valide. */
export function handleError(raw: string): string | null {
  const h = normalizeHandle(raw);
  const n = charLength(h);
  if (n < HANDLE_MIN) return `Au moins ${HANDLE_MIN} caractères.`;
  if (n > HANDLE_MAX || utf8Length(h) > 96) return `${HANDLE_MAX} caractères au maximum.`;
  if (hasForbidden(h)) return 'Caractère invisible non autorisé.';
  if (/[<>&"\\`]/.test(h)) return 'Caractères < > & " \\ ` non autorisés.';
  return null;
}

// ─── Codes d'invitation ──────────────────────────────────────────────────────

/** Code saisi ou lu dans un lien → 8 caractères en majuscules, ou null. */
export function normalizeInviteCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 64) return null;
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return INVITE_RE.test(code) ? code : null;
}

/** « ABCD2345 » → « ABCD-2345 » (lecture plus facile). */
export function formatInviteCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** Code d'invitation présent dans une adresse (`?invite=` ou `?code=`), sinon null. */
export function inviteCodeFromSearch(search: string): string | null {
  const query = search.startsWith('?') ? search.slice(1) : search;
  for (const part of query.split('&')) {
    const [key, value = ''] = part.split('=');
    if (key !== 'invite' && key !== 'code') continue;
    let decoded = value;
    try {
      decoded = decodeURIComponent(value);
    } catch {
      /* encodage invalide : valeur brute */
    }
    const code = normalizeInviteCode(decoded);
    if (code) return code;
  }
  return null;
}

/** Lien web d'invitation (le site public, sans « / » final). */
export function inviteWebLink(siteUrl: string, code: string): string {
  return `${siteUrl.replace(/\/+$/, '')}/amis?invite=${code}`;
}

/** Lien profond d'invitation vers l'app installée. */
export function inviteAppLink(code: string): string {
  return `com.lamajoker.kinetic://amis?invite=${code}`;
}

/** Identifiant local accepté par le serveur comme `session_id`. */
export function isShareableSessionId(id: unknown): id is string {
  return typeof id === 'string' && SESSION_ID_RE.test(id);
}

// ─── Nombres ─────────────────────────────────────────────────────────────────

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const int = (v: unknown, max: number): number => clamp(Math.round(num(v)), 0, max);
const dec1 = (v: unknown, max: number): number => clamp(Math.round(num(v) * 10) / 10, 0, max);

const pad = (n: number): string => String(n).padStart(2, '0');
const localDay = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localMonth = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

function timeOf(iso: string): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : NaN;
}

type LocalSet = ShareableSession['entries'][number]['sets'][number];

const isTimed = (s: LocalSet): boolean => num(s.durationSec) > 0 || num(s.distanceM) > 0;
const workSets = (sets: readonly LocalSet[]): LocalSet[] => sets.filter((s) => !isWarmupSet(s));
const setTonnage = (s: LocalSet): number =>
  isTimed(s) ? 0 : Math.max(0, num(s.weightKg)) * Math.max(0, num(s.reps));

/** Meilleure série publiée (charge × répétitions par e1RM, sinon durée / distance). */
function bestSetOf(sets: readonly LocalSet[]): SharedSet | null {
  let best: LocalSet | null = null;
  let bestValue = 0;
  for (const s of sets) {
    if (isTimed(s)) continue;
    const v = num(s.weightKg) > 0 ? e1rm(num(s.weightKg), num(s.reps)) : num(s.reps) / 1000;
    if (v > bestValue) {
      bestValue = v;
      best = s;
    }
  }
  if (best) {
    const out: SharedSet = { reps: int(best.reps, 1000) };
    if (num(best.weightKg) > 0) out.weightKg = dec1(best.weightKg, 2000);
    return out;
  }
  let timed: LocalSet | null = null;
  for (const s of sets) {
    if (!isTimed(s)) continue;
    const better =
      !timed ||
      num(s.distanceM) > num(timed.distanceM) ||
      (num(s.distanceM) === num(timed.distanceM) && num(s.durationSec) > num(timed.durationSec));
    if (better) timed = s;
  }
  if (!timed) return null;
  const out: SharedSet = {};
  if (num(timed.durationSec) > 0) out.durationSec = int(timed.durationSec, 86400);
  if (num(timed.distanceM) > 0) out.distanceM = dec1(timed.distanceM, 1_000_000);
  if (num(timed.weightKg) > 0) out.weightKg = dec1(timed.weightKg, 2000);
  return out;
}

// ─── Séance ──────────────────────────────────────────────────────────────────

function sessionDuration(s: ShareableSession): number {
  const start = timeOf(s.startedAt);
  const end = s.endedAt ? timeOf(s.endedAt) : NaN;
  if (Number.isFinite(end) && end >= start) return int((end - start) / 60_000, 1440);
  return int(s.durationMin, 1440);
}

/**
 * Résumé publié d'une séance : nom, modèle, date, durée, séries, tonnage et 5
 * exercices principaux avec leur meilleure série. `null` si la séance n'est pas
 * publiable (identifiant ou date invalides, date dans le futur).
 */
export function buildSharedSession(
  session: ShareableSession,
  exercises: readonly NamedItem[],
  templates: readonly NamedItem[],
  now: Date = new Date(),
): SharedSession | null {
  if (!isShareableSessionId(session.id)) return null;
  const start = timeOf(session.startedAt);
  if (!Number.isFinite(start) || start < Date.UTC(2000, 0, 1)) return null;
  if (start > now.getTime() + 86_400_000) return null;

  const names = new Map(exercises.map((e) => [e.id, e.name]));
  const byExercise = new Map<string, LocalSet[]>();
  for (const entry of session.entries) {
    const work = workSets(entry.sets);
    if (!work.length) continue;
    byExercise.set(entry.exerciseId, [...(byExercise.get(entry.exerciseId) ?? []), ...work]);
  }
  let tonnage = 0;
  let setCount = 0;
  const rows = [...byExercise.entries()].map(([id, sets]) => {
    const kg = sets.reduce((n, s) => n + setTonnage(s), 0) * sidesOf(id);
    tonnage += kg;
    setCount += sets.length;
    return { id, sets, kg };
  });
  rows.sort((a, b) => b.kg - a.kg || b.sets.length - a.sets.length || a.id.localeCompare(b.id));

  const topExercises: SharedExercise[] = rows.slice(0, SHARED_MAX_EXERCISES).map((r) => {
    const ex: SharedExercise = {
      name: cleanSharedText(names.get(r.id), 60) || 'Exercice',
      sets: int(r.sets.length, 100),
    };
    const best = bestSetOf(r.sets);
    if (best) ex.best = best;
    return ex;
  });

  const template = session.templateId
    ? templates.find((t) => t.id === session.templateId)
    : undefined;
  const templateName = cleanSharedText(template?.name, 80);
  const out: SharedSession = {
    name: cleanSharedText(session.name, 80) || templateName || 'Séance',
    startedAt: new Date(start).toISOString(),
    durationMin: sessionDuration(session),
    setCount: int(setCount, 500),
    tonnageKg: int(tonnage, 1_000_000),
    topExercises,
  };
  // « Push A », enregistrée avant la 10.22, et son modèle « Poussée A » : rien de plus à dire.
  if (templateName && templateName !== frenchSessionName(out.name)) out.templateName = templateName;
  while (utf8Length(JSON.stringify(out)) > SHARED_SESSION_MAX_BYTES && out.topExercises.length) {
    out.topExercises.pop();
  }
  return out;
}

// ─── Statistiques ────────────────────────────────────────────────────────────

export interface SharedStatsInput {
  sessions: readonly ShareableSession[];
  now: Date;
  /** Série de jours de l'app (kinetic:streak) ; 0 si absente ou perdue. */
  streak?: StreakState | null | undefined;
  exercises?: readonly NamedItem[] | undefined;
}

interface Best {
  e1rm: number;
  durationSec: number;
  distanceM: number;
}

/**
 * Records battus dans l'historique (du plus récent au plus ancien), un par exercice :
 * meilleur e1RM, durée ou distance dépassant tout ce qui précède (le premier essai
 * d'un exercice n'est pas un record).
 */
export function recentRecords(
  sessions: readonly ShareableSession[],
  exercises: readonly NamedItem[] = [],
  limit = SHARED_MAX_RECORDS,
): SharedRecord[] {
  const names = new Map(exercises.map((e) => [e.id, e.name]));
  const ordered = sessions
    .map((s) => ({ s, t: timeOf(s.startedAt) }))
    .filter((x) => Number.isFinite(x.t))
    .sort((a, b) => a.t - b.t);
  const best = new Map<string, Best>();
  const found: Array<{ t: number; exerciseId: string; record: SharedRecord }> = [];
  for (const { s, t } of ordered) {
    const sessionBest = new Map<string, Best & { set: LocalSet | null; timed: LocalSet | null }>();
    for (const entry of s.entries) {
      const cur = sessionBest.get(entry.exerciseId) ?? {
        e1rm: 0,
        durationSec: 0,
        distanceM: 0,
        set: null,
        timed: null,
      };
      for (const set of workSets(entry.sets)) {
        if (isTimed(set)) {
          if (num(set.distanceM) > cur.distanceM || num(set.durationSec) > cur.durationSec) {
            cur.distanceM = Math.max(cur.distanceM, num(set.distanceM));
            cur.durationSec = Math.max(cur.durationSec, num(set.durationSec));
            cur.timed = set;
          }
        } else {
          const v = e1rm(num(set.weightKg), num(set.reps));
          if (v > cur.e1rm) {
            cur.e1rm = v;
            cur.set = set;
          }
        }
      }
      sessionBest.set(entry.exerciseId, cur);
    }
    for (const [exerciseId, cur] of sessionBest) {
      const prior = best.get(exerciseId);
      const name = cleanSharedText(names.get(exerciseId), 60) || 'Exercice';
      const date = localDay(new Date(t));
      if (prior && cur.set && cur.e1rm > prior.e1rm + 0.05) {
        found.push({
          t,
          exerciseId,
          record: {
            exercise: name,
            date,
            weightKg: dec1(cur.set.weightKg, 2000),
            reps: int(cur.set.reps, 1000),
            e1rmKg: dec1(cur.e1rm, 3000),
          },
        });
      } else if (
        prior &&
        cur.timed &&
        (cur.distanceM > prior.distanceM || cur.durationSec > prior.durationSec)
      ) {
        const record: SharedRecord = { exercise: name, date };
        if (cur.distanceM > prior.distanceM) record.distanceM = dec1(cur.distanceM, 1_000_000);
        else record.durationSec = int(cur.durationSec, 86400);
        found.push({ t, exerciseId, record });
      }
      best.set(exerciseId, {
        e1rm: Math.max(prior?.e1rm ?? 0, cur.e1rm),
        durationSec: Math.max(prior?.durationSec ?? 0, cur.durationSec),
        distanceM: Math.max(prior?.distanceM ?? 0, cur.distanceM),
      });
    }
  }
  const seen = new Set<string>();
  const out: SharedRecord[] = [];
  for (const f of found.reverse()) {
    if (seen.has(f.exerciseId)) continue;
    seen.add(f.exerciseId);
    out.push(f.record);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Statistiques publiées : série de jours, séances et tonnage du mois en cours (jours
 * locaux), 5 records récents. Rien d'autre.
 */
export function buildSharedStats(input: SharedStatsInput): SharedStats {
  const { now } = input;
  const month = localMonth(now);
  let sessionsThisMonth = 0;
  let tonnage = 0;
  for (const s of input.sessions) {
    const t = timeOf(s.startedAt);
    if (!Number.isFinite(t) || t > now.getTime() + 86_400_000) continue;
    if (localMonth(new Date(t)) !== month) continue;
    sessionsThisMonth += 1;
    for (const e of s.entries)
      for (const set of workSets(e.sets)) tonnage += setTonnage(set) * sidesOf(e.exerciseId);
  }
  const streak = int(currentStreak(input.streak, localDay(now)), 100000);
  const out: SharedStats = {
    streak,
    sessionsThisMonth: int(sessionsThisMonth, 1000),
    tonnageThisMonth: int(tonnage, 100_000_000),
    month,
    recentRecords: recentRecords(input.sessions, input.exercises),
    updatedAt: now.toISOString(),
  };
  while (utf8Length(JSON.stringify(out)) > SHARED_STATS_MAX_BYTES && out.recentRecords.length) {
    out.recentRecords.pop();
  }
  return out;
}

/** Empreinte des stats sans la date de mise à jour (republier seulement si elle change). */
export function sharedStatsFingerprint(stats: SharedStats): string {
  return JSON.stringify({ ...stats, updatedAt: '' });
}

/** Séances à publier en passant à « séances » : les plus récentes, publiables. */
export function latestShareable<S extends ShareableSession>(
  sessions: readonly S[],
  limit = SHARED_SESSIONS_KEPT,
): S[] {
  return sessions
    .filter((s) => isShareableSessionId(s.id) && Number.isFinite(timeOf(s.startedAt)))
    .sort((a, b) => timeOf(b.startedAt) - timeOf(a.startedAt))
    .slice(0, limit);
}

// ─── Affichage ───────────────────────────────────────────────────────────────

/** « aujourd'hui », « hier », « il y a 3 j », sinon « 12 nov. ». */
export function friendDayLabel(iso: string, now: Date): string {
  const t = timeOf(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((b - a) / 86_400_000);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} j`;
  const months = [
    'janv.',
    'févr.',
    'mars',
    'avr.',
    'mai',
    'juin',
    'juil.',
    'août',
    'sept.',
    'oct.',
    'nov.',
    'déc.',
  ];
  const sameYear = d.getFullYear() === now.getFullYear();
  return `${d.getDate()} ${months[d.getMonth()]}${sameYear ? '' : ` ${d.getFullYear()}`}`;
}

const frNum = (n: number, digits = 1): string => {
  const r = Math.round(n * 10 ** digits) / 10 ** digits;
  return String(r).replace('.', ',');
};

/** « 1,2 t » ou « 850 kg ». */
export function formatTonnage(kg: number): string {
  return kg >= 1000 ? `${frNum(kg / 1000)} t` : `${Math.round(kg)} kg`;
}

/** Meilleure série lisible : « 100 kg × 5 », « 1:30 », « 400 m ». */
export function formatSharedSet(set: SharedSet | null | undefined): string {
  if (!set) return '';
  if (set.distanceM) {
    const d =
      set.distanceM >= 1000
        ? `${frNum(set.distanceM / 1000, 2)} km`
        : `${frNum(set.distanceM, 0)} m`;
    return set.durationSec ? `${d} en ${formatSeconds(set.durationSec)}` : d;
  }
  if (set.durationSec) return formatSeconds(set.durationSec);
  if (set.weightKg && set.reps) return `${frNum(set.weightKg)} kg × ${set.reps}`;
  if (set.reps) return `${set.reps} rép.`;
  return '';
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  return `${m}:${String(sec % 60).padStart(2, '0')}`;
}

/** Record lisible : « 100 kg × 5 », durée ou distance. */
export function formatSharedRecord(r: SharedRecord): string {
  return formatSharedSet(r);
}

/** Durée d'une séance : « 45 min », « 1 h 05 ». */
export function formatSessionMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

/** Avatars proposés (emoji) et couleurs de fond. */
export const SOCIAL_AVATAR_EMOJIS = [
  '💪',
  '🏋️',
  '🔥',
  '⚡',
  '🦁',
  '🐻',
  '🦊',
  '🐺',
  '🚀',
  '🌟',
  '🥇',
  '🧗',
] as const;
export const SOCIAL_AVATAR_COLORS = [
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#0ea5e9',
  '#64748b',
] as const;

/** Couleur sûre pour un style inline (sinon la couleur par défaut). */
export function safeAvatarColor(color: unknown): string {
  return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)
    ? color.toLowerCase()
    : '#6366f1';
}
