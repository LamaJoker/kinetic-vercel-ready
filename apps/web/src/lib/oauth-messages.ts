/**
 * Messages d'échec de connexion OAuth / lien magique, en français, avec ce
 * qu'il faut vérifier. Module à part : chargé seulement quand ça échoue.
 */
import type { OAuthProvider } from './oauth-feedback';

const PROVIDER_LABELS: Record<OAuthProvider, string> = { github: 'GitHub', google: 'Google' };

/** Ce qu'il faut vérifier, selon le message renvoyé par GitHub, Google ou Supabase. */
function hintFor(detail: string, label: string): string | null {
  const d = detail.toLowerCase();
  if (/provider is not enabled|unsupported provider|provider.*disabled/.test(d)) {
    return `${label} n'est pas activé dans Supabase (Authentication → Providers → ${label}, avec Client ID et Client Secret).`;
  }
  if (/redirect|callback url|redirect_uri/.test(d)) {
    return "l'adresse de retour n'est pas autorisée. Vérifie Supabase (Authentication → URL Configuration → Redirect URLs) et l'Authorization callback URL de l'OAuth App GitHub (https://<projet>.supabase.co/auth/v1/callback).";
  }
  if (/code verifier|flow state|code challenge|auth code|invalid.*grant|already used/.test(d)) {
    return "la demande de connexion a expiré ou a été terminée dans un autre navigateur. Relance la connexion depuis l'application, et termine-la dans la fenêtre qui s'ouvre.";
  }
  if (/email link|otp_expired|otp.*(expired|invalid)/.test(d)) {
    return "le lien reçu par e-mail a expiré ou a déjà servi. Demande un nouveau lien depuis l'écran de connexion, puis ouvre-le sur ce même appareil.";
  }
  if (/access[_ ]denied|denied|cancel/.test(d)) {
    return `l'accès a été refusé ou annulé sur la page ${label}.`;
  }
  if (/email/.test(d)) {
    return `${label} n'a pas transmis d'adresse e-mail vérifiée (vérifie qu'une adresse e-mail est confirmée sur ton compte ${label}).`;
  }
  if (/client.?id|client.?secret|bad_verification_code|incorrect_client_credentials/.test(d)) {
    return `le Client ID ou le Client Secret ${label} enregistré dans Supabase est incorrect.`;
  }
  if (/délai|timeout|network|fetch/.test(d)) {
    return 'le réseau ne répond pas. Vérifie la connexion internet puis réessaie.';
  }
  return null;
}

/**
 * Message affiché quand la connexion échoue, par ex.
 * « La connexion GitHub n'a pas abouti : l'adresse de retour n'est pas autorisée… ».
 */
export function oauthFailureMessage(provider: OAuthProvider | null, detail: string): string {
  const label = provider ? PROVIDER_LABELS[provider] : null;
  const head = label ? `La connexion ${label} n'a pas abouti` : "La connexion n'a pas abouti";
  const clean = detail.trim();
  const hint = hintFor(clean, label ?? 'GitHub ou Google');
  if (hint) return clean ? `${head} : ${hint} (${clean})` : `${head} : ${hint}`;
  return clean ? `${head} : ${clean}` : `${head}.`;
}
