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
    version: '10.7.0',
    date: '2026-12-23',
    items: [
      "Nutrition : écris ton repas en une phrase, « 2 œufs, 150 g de riz, une banane ». Kinetic propose les aliments et les poids, tu corriges, puis tu ajoutes tout d'un coup.",
      "Les 244 exercices ont leur fiche : placement, geste, erreurs à éviter. Tu peux la lire avant de choisir l'exercice.",
      "Remplacer un exercice propose d'abord le même geste, et garde tes séries déjà faites. La séance générée est mieux équilibrée.",
      "Beaucoup de corrections : records de la semaine, jours d'affilée, poids tapés avec un point, restauration d'une sauvegarde. L'app est plus fluide avec un long historique.",
    ],
  },
  {
    version: '10.6.0',
    date: '2026-12-23',
    items: [
      'Exercices : 244 au catalogue, tous avec leur schéma. Cherche par nom, muscle ou matériel, même avec une faute, et ajoute en une touche.',
      "Exercice absent ? Crée-le sans quitter ta séance : Kinetic propose le muscle et le matériel d'après le nom.",
      'Nutrition : 578 aliments, les tiens compris dans la recherche, les produits de marque à la demande, et la saisie « Pour ce que je mange ».',
    ],
  },
  {
    version: '10.5.0',
    date: '2026-12-23',
    items: [
      "Un exercice se fait un bras ou une jambe après l'autre ? Touche « Un côté à la fois » pendant la séance ou dans ton modèle.",
      "Tu notes les reps par côté. Le volume compte les deux côtés, et l'historique, les records et le coach restent séparés de la version à deux bras.",
      'La première fois, à la poulie ou à la machine, la charge proposée est divisée par deux.',
    ],
  },
  {
    version: '10.4.0',
    date: '2026-12-23',
    items: [
      "Bilan de l'année : à chaque page, un disque tombe avec ta statistique écrite dessus, puis se charge sur la barre.",
      'À la fin, un athlète soulève la barre et chaque disque est rappelé avec son chiffre : séances, tonnage, records.',
      'Pareil pour le bilan du mois : Bilan, puis « Voir en histoire ».',
    ],
  },
  {
    version: '10.3.0',
    date: '2026-12-23',
    items: [
      "Séance : la série que tu viens de faire est reproposée, une rep de moins si tu étais à l'échec. Souvent, un seul appui suffit.",
      'Exercice terminé ? « Suivant : … » ouvre le prochain, et « + Série » reste toujours au même endroit, au-dessus du minuteur.',
      "Sur le site, la proposition d'installer Kinetic ne recouvre plus la séance en cours.",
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
