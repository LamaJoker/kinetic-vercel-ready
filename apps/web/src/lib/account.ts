/**
 * Suppression définitive du compte (Edge Function `delete-account`).
 * Efface toutes les données serveur puis les données locales de l'appareil.
 */
import { STORAGE_KEYS } from '@kinetic/core';

type SessionClient = {
  auth: { getSession: () => Promise<{ data: { session: { access_token: string } | null } }> };
};

export interface DeleteAccountDeps {
  supabaseUrl: string;
  anonKey: string;
  client: SessionClient | null;
  fetchImpl?: typeof fetch;
}

/**
 * Suppression refusée par le serveur faute de connexion récente (audit SEC-11) :
 * l'utilisateur doit se reconnecter, puis recommencer dans les 10 minutes.
 */
export class ReauthRequiredError extends Error {
  constructor() {
    super(
      'Pour ta sécurité, reconnecte-toi (lien par e-mail, Google ou Apple), puis recommence dans les 10 minutes. Tes données sont intactes.',
    );
    this.name = 'ReauthRequiredError';
  }
}

export async function deleteAccount(deps: DeleteAccountDeps): Promise<void> {
  if (!deps.client || !deps.supabaseUrl) throw new Error('Aucun compte connecté.');
  const { data } = await deps.client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Session expirée : reconnecte-toi puis réessaie.');

  const resp = await (deps.fetchImpl ?? fetch)(
    `${deps.supabaseUrl.replace(/\/$/, '')}/functions/v1/delete-account`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${token}`,
        apikey: deps.anonKey,
      },
      body: JSON.stringify({ confirm: 'SUPPRIMER' }),
    },
  );
  if (resp.status === 403) {
    const code = await resp
      .json()
      .then((b: { error?: unknown }) => b?.error)
      .catch(() => null);
    if (code === 'reauth_required') throw new ReauthRequiredError();
  }
  if (!resp.ok) {
    throw new Error(
      resp.status === 401
        ? 'Session expirée : reconnecte-toi puis réessaie.'
        : resp.status === 429
          ? 'Trop de tentatives : réessaie dans une heure. Tes données sont intactes.'
          : `La suppression a échoué (HTTP ${resp.status}). Tes données sont intactes.`,
    );
  }
}

/** Clé utilisée pour afficher un message sur l'écran de connexion après suppression. */
export const ACCOUNT_DELETED_FLAG = STORAGE_KEYS.ACCOUNT_DELETED;

/** Durée pendant laquelle la feuille de suppression se rouvre après la reconnexion. */
export const DELETE_RESUME_MS = 30 * 60_000;

/** Note qu'une reconnexion est demandée pour supprimer le compte (rouvert au retour). */
export function rememberDeleteResume(now = Date.now()): void {
  try {
    localStorage.setItem(STORAGE_KEYS.DELETE_ACCOUNT_RESUME, String(now));
  } catch {
    /* stockage indisponible : l'utilisateur rouvrira la feuille lui-même */
  }
}

/** Vrai (une seule fois) si la feuille de suppression doit se rouvrir. */
export function takeDeleteResume(now = Date.now()): boolean {
  try {
    const at = Number(localStorage.getItem(STORAGE_KEYS.DELETE_ACCOUNT_RESUME));
    localStorage.removeItem(STORAGE_KEYS.DELETE_ACCOUNT_RESUME);
    return Number.isFinite(at) && at > 0 && now - at >= 0 && now - at <= DELETE_RESUME_MS;
  } catch {
    return false;
  }
}
