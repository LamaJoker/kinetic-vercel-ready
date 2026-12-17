/**
 * Amis : partager le lien d'invitation (feuille de partage native, Web Share, sinon
 * copie dans le presse-papiers).
 */
import { Capacitor } from '@capacitor/core';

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
