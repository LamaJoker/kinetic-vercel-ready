/**
 * « Nouvelle version disponible » : app installée par fichier (APK Android, IPA iPhone).
 *
 * Aucun magasin ne prévient ces utilisateurs. L'app demande donc, une fois par jour au plus,
 * la dernière version publiée au dépôt public : elle n'y paraît qu'avec ses fichiers, une
 * version annoncée est toujours téléchargeable. Aucune donnée n'est envoyée. Hors ligne ou
 * réponse inattendue : rien ne s'affiche. Le site, lui, se met à jour tout seul.
 */
import { STORAGE_KEYS } from '@kinetic/core';
import { installedPlatform, isNativeShell, type InstalledOn } from './platform';

const REPO = 'LamaJoker/Kinetic';
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
/** Seuls ces fichiers sont proposés, quelle que soit la réponse reçue. */
const FILES_URL = `https://github.com/${REPO}/releases/download/`;
const DAY_MS = 86_400_000;
const SNOOZE_DAYS = 3;
const TIMEOUT_MS = 8000;

export interface LatestRelease {
  readonly version: string;
  readonly apk: string;
  readonly ipa: string;
}

export interface UpdateNotice {
  readonly title: string;
  readonly detail: string;
  readonly href: string;
}

interface Memory {
  readonly at: number;
  readonly latest: LatestRelease;
  readonly snoozed?: { readonly version: string; readonly until: number };
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** Vrai si `latest` est plus récente (comparaison par nombres : 9.100 > 9.99, 10.0 > 9.99). */
export function isNewer(latest: string, current: string): boolean {
  const a = VERSION.exec(latest);
  const b = VERSION.exec(current);
  if (!a || !b) return false;
  for (let i = 1; i <= 3; i++) {
    const diff = Number(a[i]) - Number(b[i]);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

/** Réponse de GitHub → version et fichiers ; null si elle n'a pas la forme attendue. */
export function parseRelease(raw: unknown): LatestRelease | null {
  const r = raw as { tag_name?: unknown; assets?: unknown } | null;
  if (typeof r?.tag_name !== 'string' || !VERSION.test(r.tag_name)) return null;
  const urls = (Array.isArray(r.assets) ? r.assets : [])
    .map((a: { browser_download_url?: unknown } | null) => a?.browser_download_url)
    .filter((u): u is string => typeof u === 'string' && u.startsWith(FILES_URL));
  const file = (ext: string): string => urls.find((u) => u.endsWith(ext)) ?? '';
  return { version: r.tag_name.replace(/^v/, ''), apk: file('.apk'), ipa: file('.ipa') };
}

export function updateNotice(
  latest: LatestRelease,
  current: string,
  on: InstalledOn,
): UpdateNotice | null {
  const href = on === 'ios' ? latest.ipa : latest.apk;
  if (!href.startsWith(FILES_URL) || !isNewer(latest.version, current)) return null;
  return {
    title: `Kinetic ${latest.version} est disponible`,
    detail:
      on === 'ios'
        ? 'Télécharge le fichier, puis ouvre-le dans AltStore. Tes données restent en place.'
        : 'Télécharge le fichier, puis touche-le pour installer. Tes données restent en place.',
    href,
  };
}

function readMemory(): Memory | null {
  try {
    const m = JSON.parse(localStorage.getItem(STORAGE_KEYS.APP_UPDATE) ?? 'null') as Memory | null;
    const l = m?.latest;
    const ok = [l?.version, l?.apk, l?.ipa].every((v) => typeof v === 'string');
    return m && ok && Number.isFinite(m.at) ? m : null;
  } catch {
    return null;
  }
}

function writeMemory(m: Memory): void {
  try {
    localStorage.setItem(STORAGE_KEYS.APP_UPDATE, JSON.stringify(m));
  } catch {
    /* stockage indisponible : on redemandera */
  }
}

async function fetchLatest(): Promise<LatestRelease | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      signal: abort.signal,
    });
    return res.ok ? parseRelease(await res.json()) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Message à montrer sur l'accueil, ou null (à jour, reporté, hors ligne, site web). */
export async function checkAppUpdate(
  current: string = import.meta.env.VITE_APP_VERSION,
  now: number = Date.now(),
): Promise<UpdateNotice | null> {
  if (!isNativeShell()) return null;
  let memory = readMemory();
  // Horloge reculée : une date dans le futur ne doit pas bloquer la vérification.
  if (!memory || now - memory.at >= DAY_MS || memory.at > now) {
    const latest = await fetchLatest();
    if (latest) {
      memory = { ...memory, at: now, latest };
      writeMemory(memory);
    }
  }
  if (!memory) return null;
  const s = memory.snoozed;
  if (s?.version === memory.latest.version && s.until > now) return null;
  return updateNotice(memory.latest, current, installedPlatform());
}

/** « Plus tard » : revient dans 3 jours, ou dès la version suivante. */
export function snoozeAppUpdate(now: number = Date.now()): void {
  const memory = readMemory();
  if (!memory) return;
  const until = now + SNOOZE_DAYS * DAY_MS;
  writeMemory({ ...memory, snoozed: { version: memory.latest.version, until } });
}
