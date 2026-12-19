/**
 * Code de connexion reçu par e-mail (Supabase : même envoi que le lien, longueur
 * 6 à 10 chiffres selon le réglage du projet). Sur iPhone, quand Kinetic est
 * installé sur l'écran d'accueil, le lien s'ouvre dans Safari : le code permet
 * de se connecter directement dans l'app installée.
 */

/** Chiffres du code (espaces et tirets collés depuis le mail ignorés), ou null. */
export function normalizeEmailCode(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '');
  return /^\d{6,10}$/.test(digits) ? digits : null;
}

/** Message en français pour un échec de vérification du code. */
export function emailCodeError(message: string): string {
  if (/expired|invalid/i.test(message)) {
    return 'Code incorrect ou expiré. Vérifie le dernier mail reçu ou demande un nouveau lien.';
  }
  if (/rate|too many/i.test(message)) return 'Trop de tentatives. Attends un moment.';
  return message || 'Connexion impossible. Réessaie.';
}
