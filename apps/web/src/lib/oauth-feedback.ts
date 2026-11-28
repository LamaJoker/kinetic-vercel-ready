/**
 * Retour de connexion OAuth (GitHub, Google) et lien magique : fournisseur en
 * cours et journal de diagnostic sans jeton. Les messages d'échec sont dans
 * oauth-messages.ts (chargé seulement en cas d'échec).
 */

import { STORAGE_KEYS } from '@kinetic/core';

export type OAuthProvider = 'github' | 'google';

/** sessionStorage : fournisseur de la dernière connexion lancée (pour nommer l'échec). */
const PROVIDER_KEY = STORAGE_KEYS.OAUTH_PROVIDER;

function sessionMemory(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

/** Mémorise le fournisseur avant de quitter la page (ou d'ouvrir le navigateur). */
export function rememberOAuthProvider(provider: OAuthProvider | null): void {
  try {
    const memory = sessionMemory();
    if (!memory) return;
    if (provider) memory.setItem(PROVIDER_KEY, provider);
    else memory.removeItem(PROVIDER_KEY);
  } catch {
    /* stockage indisponible : message générique */
  }
}

/** Fournisseur de la dernière connexion lancée dans cette session, sinon null. */
export function recallOAuthProvider(): OAuthProvider | null {
  try {
    const value = sessionMemory()?.getItem(PROVIDER_KEY);
    return value === 'github' || value === 'google' ? value : null;
  } catch {
    return null;
  }
}

/** Paramètres d'URL qui portent un secret (code PKCE, jetons). */
const SECRET_PARAMS =
  /([?#&](?:access_token|refresh_token|provider_token|provider_refresh_token|id_token|code|token|token_hash)=)[^&#\s]*/gi;

/** URL lisible dans le journal de diagnostic : chaque secret est remplacé par « *** ». */
export function redactAuthUrl(url: string): string {
  return url.replace(SECRET_PARAMS, '$1***');
}

/** Décode un `error_description` d'URL (`+` = espace), sans lever d'erreur. */
export function decodeOAuthParam(value: string): string {
  const spaced = value.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}
