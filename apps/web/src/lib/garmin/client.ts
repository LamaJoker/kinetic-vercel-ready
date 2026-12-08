/**
 * Client de l'API Personal Garmin (chargé à la demande) : échange de la clé contre un jeton,
 * puis lectures GET. Passe par le HTTP NATIF de Capacitor (`CapacitorHttp`) : depuis la
 * WebView, Garmin refuse la requête préalable du navigateur (CORS). Sur le web : aucun appel.
 *
 * Secrets : la clé est passée par l'appelant (lib/garmin/sync.ts, lue dans le localStorage de
 * l'appareil) ; le jeton (24 h) reste EN MÉMOIRE, jamais écrit. Aucun journal ne cite la clé,
 * le jeton, les en-têtes ni la réponse : chaque échec est réduit à un code (`GarminError`),
 * car le tampon d'erreurs peut être envoyé au serveur (lib/error-reporter.ts).
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import {
  GARMIN_API_BASE,
  GARMIN_TOKEN_PATH,
  GARMIN_TOKEN_TTL_MS,
  garminTokenOk,
  type GarminErrorCode,
} from '@kinetic/core';

/** Échec d'un appel : seulement un code (message = code, jamais de donnée). */
export class GarminError extends Error {
  constructor(readonly code: GarminErrorCode) {
    super(code);
    this.name = 'GarminError';
  }
}

interface Request {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  responseType?: 'text' | 'json';
  connectTimeout?: number;
  readTimeout?: number;
}
type Send = (o: Request) => Promise<{ status: number; data: unknown }>;

/**
 * Build E2E seulement : `window.__kineticTestGarmin` remplace le HTTP natif par des réponses
 * synthétiques (tests/e2e/garmin.spec.ts). Absent du bundle de production.
 */
function testHttp(): Send | null {
  if (import.meta.env.VITE_E2E !== 'true') return null;
  const t = (window as Window & { __kineticTestGarmin?: Send }).__kineticTestGarmin;
  return typeof t === 'function' ? t : null;
}

/** L'API est-elle joignable ici (app iPhone ou Android) ? */
export function garminAvailable(): boolean {
  return Capacitor.isNativePlatform() || testHttp() !== null;
}

let token: { jwt: string; until: number } | null = null;

/** Oublie le jeton (clé supprimée ou changée). */
export function forgetGarminToken(): void {
  token = null;
}

async function send(o: Request): Promise<{ status: number; data: unknown }> {
  if (!garminAvailable()) throw new GarminError('network');
  try {
    const http: Send = testHttp() ?? ((r) => CapacitorHttp.request(r));
    const r = await http({ ...o, connectTimeout: 15_000, readTimeout: 15_000 });
    return { status: typeof r?.status === 'number' ? r.status : 0, data: r?.data };
  } catch {
    throw new GarminError('network');
  }
}

/**
 * Statut HTTP → code (null : réussite). À l'échange, tout refus 4xx (sauf 429) vient de la
 * clé (inconnue : 401 ; tronquée : 400…). Sur un GET, un 403 ne vise que ce point d'accès
 * (`http`) : la clé n'est déclarée refusée qu'après un 401 répété (voir garminGet).
 */
function statusCode(status: number, exchange: boolean): GarminErrorCode | null {
  if (status >= 200 && status < 300) return null;
  if (status === 429) return 'rate';
  if (exchange ? status >= 400 && status < 500 : status === 401) return 'key';
  return 'http';
}

/** Échange la clé contre un jeton (gardé en mémoire 23 h). */
export async function exchangeGarminKey(key: string): Promise<string> {
  token = null;
  const r = await send({
    method: 'POST',
    url: GARMIN_API_BASE + GARMIN_TOKEN_PATH,
    headers: { Authorization: `ApiKey ${key}` },
    responseType: 'text',
  });
  const code = statusCode(r.status, true);
  if (code) throw new GarminError(code);
  const jwt = garminTokenOk(r.data);
  if (!jwt) throw new GarminError('http');
  token = { jwt, until: Date.now() + GARMIN_TOKEN_TTL_MS };
  return jwt;
}

/**
 * GET d'un chemin de la liste blanche (garminPaths, garminHeartRatePath). Jeton refusé
 * (401) : nouvel échange UNE fois, puis la requête est rejouée une fois.
 */
export async function garminGet(path: string, key: string): Promise<unknown> {
  if (!path.startsWith('/') || path.includes('//')) throw new GarminError('http');
  for (let attempt = 0; ; attempt++) {
    const jwt = token && token.until > Date.now() ? token.jwt : await exchangeGarminKey(key);
    const r = await send({
      method: 'GET',
      url: GARMIN_API_BASE + path,
      headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/json' },
      responseType: 'json',
    });
    if (r.status === 401 && attempt === 0) {
      token = null;
      continue;
    }
    const code = statusCode(r.status, false);
    if (code) throw new GarminError(code);
    let data = r.data;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data) as unknown;
      } catch {
        throw new GarminError('http');
      }
    }
    if (!data || typeof data !== 'object') throw new GarminError('http');
    return data;
  }
}
