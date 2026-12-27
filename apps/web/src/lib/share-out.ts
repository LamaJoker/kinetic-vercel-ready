/**
 * Partager un lien ou un texte : feuille de partage du téléphone, celle du navigateur, sinon
 * copie. Séance (Séances), profil (Profil), invitation (Amis), retour (« Une idée ? »).
 */
import { Capacitor } from '@capacitor/core';
import { shareAppLink, shareWebLink, type ShareKind } from '@kinetic/core';
import { isNativeApp, isPublicHttpsUrl } from '@kinetic/adapters-web';
import { notify } from './notify';

export interface ShareTarget {
  title: string;
  text: string;
  url: string;
}

export type ShareOutcome = 'shared' | 'copied' | 'failed';

interface ShareEnv {
  native: boolean;
  nativeShare(t: ShareTarget): Promise<void>;
  webShare: ((t: ShareTarget) => Promise<void>) | null;
  copy: ((text: string) => Promise<void>) | null;
}

function realEnv(): ShareEnv {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { share?: (d: ShareTarget) => Promise<void> })
      : null;
  return {
    native: Capacitor.isNativePlatform(),
    nativeShare: async (t) => {
      const { Share } = await import('@capacitor/share');
      await Share.share({
        title: t.title,
        text: t.text,
        ...(t.url ? { url: t.url } : {}),
        dialogTitle: t.title,
      });
    },
    // Sans lien (message seul) : pas de `url` vide, que le navigateur prendrait pour la page.
    webShare:
      typeof nav?.share === 'function'
        ? (t) => nav.share!(t.url ? t : ({ title: t.title, text: t.text } as ShareTarget))
        : null,
    copy:
      typeof nav?.clipboard?.writeText === 'function'
        ? (text) => nav.clipboard.writeText(text)
        : null,
  };
}

const isCancel = (err: unknown): boolean =>
  /abort|cancel/i.test(err instanceof Error ? `${err.name} ${err.message}` : String(err));

/** Partage ; une annulation par l'utilisateur compte comme un partage (rien à signaler). */
export async function shareLink(
  target: ShareTarget,
  env: ShareEnv = realEnv(),
): Promise<ShareOutcome> {
  try {
    if (env.native) {
      await env.nativeShare(target);
      return 'shared';
    }
    if (env.webShare) {
      await env.webShare(target);
      return 'shared';
    }
  } catch (err) {
    if (isCancel(err)) return 'shared';
  }
  // Repli : le lien, ou le message lui-même s'il n'y a pas de lien.
  return copyText(target.url || target.text, env);
}

export async function copyText(text: string, env: ShareEnv = realEnv()): Promise<ShareOutcome> {
  try {
    if (!env.copy) return 'failed';
    await env.copy(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

const PUBLIC_SITE_URL = import.meta.env['VITE_PUBLIC_SITE_URL'] as string | undefined;

/**
 * Site public pour les liens envoyés : VITE_PUBLIC_SITE_URL, sinon l'origine courante si
 * elle est publique (web). Dans l'app sans site configuré : null (lien de l'app seulement).
 */
export function publicSiteUrl(
  configured: string | undefined = PUBLIC_SITE_URL,
  origin: string = typeof window !== 'undefined' ? window.location.origin : '',
  native: boolean = isNativeApp(),
): string | null {
  const site = configured?.trim().replace(/\/+$/, '');
  if (site && isPublicHttpsUrl(site)) return site;
  if (!native && isPublicHttpsUrl(origin)) return origin;
  return null;
}

/**
 * Envoie une séance ou un profil, et dit si le lien est copié. L'adresse de la page ne convient
 * que sur le site : dans l'app installée, c'est « localhost », qui n'ouvre rien chez l'autre.
 * Renvoie le lien si rien n'a marché, pour l'afficher.
 */
export async function sendShare(
  kind: ShareKind,
  token: string,
  title: string,
  text: string,
): Promise<string> {
  const site = publicSiteUrl() ?? (isNativeApp() ? null : window.location.origin);
  const url = site ? shareWebLink(site, kind, token) : shareAppLink(kind, token);
  const outcome = await shareLink({ title, text, url });
  if (outcome === 'copied') notify('success', 'Lien copié : colle-le dans un message.');
  if (outcome === 'failed') notify('error', 'Ton appareil refuse le partage et la copie.');
  return outcome === 'failed' ? url : '';
}
