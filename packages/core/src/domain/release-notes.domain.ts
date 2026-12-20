/**
 * Nouveautés montrées au premier lancement après une mise à jour (lib/whats-new.ts).
 *
 * `RELEASE_NOTES` va de la plus récente à la plus ancienne ; sa première entrée est la
 * version de l'app (apps/web/package.json, vérifié par un test : pas de version publiée
 * sans ses nouveautés). Textes courts, du point de vue de l'utilisateur, sans jargon.
 *
 * Seules les `WHATS_NEW_MAX_VERSIONS` dernières sont montrées : on n'en garde que
 * `RELEASE_NOTES_KEPT` (les plus anciennes restent dans ROADMAP.md et l'historique git),
 * pour que l'app ne grossisse pas à chaque version.
 *
 * Module pur, chargé à la demande (LAZY_CORE_MODULES, apps/web/vite.config.ts).
 */

export interface ReleaseNote {
  /** « 9.43.0 » */
  version: string;
  /** AAAA-MM-JJ */
  date: string;
  items: readonly string[];
}

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: '9.73.0',
    date: '2026-12-20',
    items: [
      "Séance démarrée : si tu touches déjà un bouton, l'écran ne te ramène plus de force sur le titre.",
      "L'app est un peu plus légère : seules les nouveautés des dernières versions sont embarquées.",
      'Contrôles automatiques plus fiables avant chaque version (hors connexion, objectifs de séance).',
    ],
  },
  {
    version: '9.72.0',
    date: '2026-12-19',
    items: [
      "Sur iPhone, Kinetic ajouté à l'écran d'accueil : connecte-toi avec le code reçu par mail, sans passer par Safari.",
      "Bannière « Installer Kinetic » aussi sur iPad et dans Chrome ou Firefox sur iPhone, avec le conseil d'ouvrir Safari si besoin.",
      "Profil sur iPhone (site) : un encadré Rappels explique ce que le site peut faire et comment l'ouvrir d'un geste.",
    ],
  },
  {
    version: '9.71.0',
    date: '2026-12-19',
    items: [
      'Amis : réagis aux séances de tes amis avec 💪, 🔥 ou 👏, une réaction par séance ; touche-la à nouveau pour la retirer, ou choisis-en une autre.',
      "Fil et fiche d'un ami affichent le nombre de chaque réaction.",
      "Nécessite la mise à jour du serveur (migration 013) ; d'ici là, le 💪 reste disponible comme avant.",
    ],
  },
  {
    version: '9.70.0',
    date: '2026-12-19',
    items: [
      'Amis : « Défi de la semaine », le classement au nombre de séances depuis lundi, départagé par le tonnage, avec 🥇🥈🥉 et toi dedans.',
      "Calculé sur ton téléphone à partir des séances que tes amis partagent déjà : rien de nouveau n'est envoyé.",
      'Les amis qui ne partagent pas leurs séances ne sont pas classés ; le nombre de jours restants est affiché.',
    ],
  },
  {
    version: '9.69.0',
    date: '2026-12-19',
    items: [
      "Accueil : une carte « Tes données » apparaît seulement s'il faut agir : reconnexion, éléments non synchronisés, synchro interrompue ou modifications en attente hors ligne.",
      'Sans compte : rappel « Sauvegarde tes données » après 30 jours sans export, qui mène à Profil › Données ; « Plus tard » le repousse de 7 jours.',
      'Tests e2e : parcours de la démo rendus stables avec la date figée (minuit, restauration, reprise de séance).',
    ],
  },
];

/** Au plus autant de versions affichées après une longue absence. */
export const WHATS_NEW_MAX_VERSIONS = 3;

/** Nombre d'entrées gardées dans RELEASE_NOTES (marge au-delà de celles montrées). */
export const RELEASE_NOTES_KEPT = 5;

/** Version « 9.43.0 » → [9, 43, 0] ; null si mal formée. */
export function parseVersion(v: unknown): [number, number, number] | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** < 0 si a < b, 0 si égales, > 0 si a > b (versions mal formées : 0). */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  return 0;
}

export interface WhatsNewContext {
  /** Dernière version dont les nouveautés ont été vues sur cet appareil (null : jamais). */
  seen: string | null;
  /** Version de l'app qui tourne. */
  current: string;
  /** Visite guidée en attente : première installation, elle suffit. */
  tourQueued: boolean;
  /** Build E2E ou parcours automatique : rien sans version vue explicitement plus ancienne. */
  automated: boolean;
}

export interface WhatsNewDecision {
  /** Notes à montrer (vide : rien à afficher). */
  notes: ReleaseNote[];
  /** Enregistrer `current` comme vue (même sans rien afficher). */
  record: boolean;
}

/**
 * Que montrer au lancement :
 * - version déjà vue : rien ;
 * - première installation (visite en attente) : rien, version notée ;
 * - jamais vue (appareil d'avant cette fonction, ou nouvelle connexion) : les nouveautés
 *   de la version actuelle seulement ;
 * - mise à jour : les nouveautés des versions plus récentes que la dernière vue, au plus
 *   `WHATS_NEW_MAX_VERSIONS` ;
 * - retour à une version plus ancienne : rien, version notée.
 */
export function whatsNewDecision(
  ctx: WhatsNewContext,
  notes: readonly ReleaseNote[] = RELEASE_NOTES,
): WhatsNewDecision {
  const current = ctx.current;
  if (!parseVersion(current)) return { notes: [], record: false };
  const seen = parseVersion(ctx.seen) ? ctx.seen : null;
  if (seen !== null && compareVersions(seen, current) === 0) return { notes: [], record: false };
  if (ctx.tourQueued) return { notes: [], record: true };
  if (seen === null) {
    if (ctx.automated) return { notes: [], record: true };
    return { notes: notes.filter((n) => compareVersions(n.version, current) === 0), record: true };
  }
  if (compareVersions(seen, current) > 0) return { notes: [], record: true };
  const shown = notes
    .filter((n) => compareVersions(n.version, seen) > 0 && compareVersions(n.version, current) <= 0)
    .slice(0, WHATS_NEW_MAX_VERSIONS);
  return { notes: shown, record: true };
}

/** Titre de la fenêtre : « Nouveautés de la version 9.43.0 ». */
export function whatsNewTitle(current: string): string {
  return `Nouveautés de la version ${current}`;
}
