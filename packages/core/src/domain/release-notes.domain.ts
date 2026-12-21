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
    version: '9.85.0',
    date: '2026-12-21',
    items: [
      "Le bouton qui lance la recherche d'un code-barres s'annonce « Chercher ce code-barres » : un lecteur d'écran ne le confond plus avec l'onglet Chercher.",
      'Les parcours sur iPhone (moteur de Safari) sont désormais rejoués en entier avant chaque version, et huit tests instables ont été corrigés à la source.',
      "La synchronisation entre deux téléphones est vérifiée aussi quand la synchro automatique récupère une séance plus tôt que prévu : rien n'est perdu.",
    ],
  },
  {
    version: '9.84.0',
    date: '2026-12-21',
    items: [
      "Les champs de saisie portent désormais un nom : le navigateur peut mieux proposer la saisie automatique et les lecteurs d'écran s'y retrouvent.",
      "Chrome ne signale plus aucune alerte sur les pages de l'application, et un contrôle automatique sur onze pages empêche d'en réintroduire.",
      "En pause, le décompte de la routine mobilité et du minuteur se fige à la seconde près, au lieu de bouger encore d'une seconde.",
    ],
  },
  {
    version: '9.83.0',
    date: '2026-12-21',
    items: [
      "Séances et Progression s'ouvrent sans à-coup : l'historique et les onglets ne préparent plus en cachette ce que tu n'as pas ouvert.",
      "« + Mesures » amène toujours le premier champ à l'écran, même tapé dès l'arrivée sur la page.",
      'Une page ouverte ne revient plus en haut toute seule si tu as déjà commencé à la faire défiler.',
    ],
  },
  {
    version: '9.82.0',
    date: '2026-12-21',
    items: [
      "Mobilité : chaque mouvement, routine et test indique s'il a été relu par un professionnel de santé, avec son nom, sa profession et la date.",
      "Si un texte change après sa relecture, il repasse en attente : Kinetic ne présente jamais comme validé un contenu qui ne l'est pas.",
      'Une fiche de relecture des 80 éléments est prête pour un kinésithérapeute : choix, consignes, dose et contre-indications de chaque mouvement.',
    ],
  },
  {
    version: '9.81.0',
    date: '2026-12-21',
    items: [
      'Synchronisation vérifiée entre deux téléphones : une séance faite sur chacun en même temps, les deux sont gardées.',
      'Scan alimentaire vérifié : produit trouvé et pré-rempli, produit inconnu, réseau coupé ou code trop court, avec un message clair.',
      'Notifications vérifiées : accordées, refusées ou déjà bloquées, ton profil se crée toujours sans erreur.',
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
