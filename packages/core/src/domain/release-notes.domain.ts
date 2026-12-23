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
    version: '10.1.0',
    date: '2026-12-23',
    items: [
      "L'effort et le repos conseillés dépendent de l'exercice : plus de marge au squat, plus près de l'échec au curl. Si tu règles la RPE toi-même, elle est gardée.",
      'La semaine allégée garde tes charges et retire un tiers à la moitié des séries. Les séries en plus arrivent par petits paliers.',
      "Quand un exercice stagne, le coach regarde d'abord ton sommeil, ton poids, ton effort et ta fréquence avant de te proposer autre chose.",
    ],
  },
  {
    version: '10.0.0',
    date: '2026-12-22',
    items: [
      'Kinetic 10 : chaque jour, le coach te dit quoi faire (séance normale, allégée ou repos) et pourquoi. L’accueil, Séances et ta séance suivent la même décision.',
      'En fin de séance, tu vois tes progrès et la charge prévue la prochaine fois. Et ton année se revoit en histoire animée, page par page.',
      'Rien ne change pour tes données : séances, records, réglages et même une séance en cours sont gardés.',
    ],
  },
  {
    version: '9.99.7',
    date: '2026-12-22',
    items: [
      'Séance terminée : tu vois ce qui a progressé, exercice par exercice, et la charge que le coach prévoit la prochaine fois.',
      'Séances s’ouvre sur ta séance du jour, avec le même conseil que l’accueil. Les autres façons de commencer sont juste en dessous.',
      'iPhone : ajoute une fois la source Kinetic dans AltStore, et les nouvelles versions s’y proposent toutes seules. Bilan est aussi plus court, sans rien perdre.',
    ],
  },
  {
    version: '9.99.6',
    date: '2026-12-22',
    items: [
      'Coach du jour : sur l’accueil, une décision claire (séance normale, allégée ou repos) avec le pourquoi. La séance la suit toute seule, et tu peux toujours garder la version normale.',
      'Ton année en mouvement : ton récapitulatif animé, page par page. Charge la plus lourde, séance préférée, muscle le plus travaillé, records… Ouvre-le depuis l’accueil ou Bilan.',
      'Conseils plus fins : la semaine allégée arrive quand tes charges montrent de la fatigue, et les pistes en cas de blocage tiennent compte de ton nombre de séries par semaine.',
    ],
  },
  {
    version: '9.99.5',
    date: '2026-12-22',
    items: [
      'Le coach ne se contredit plus : charge proposée et alerte de plateau viennent d’une seule décision, la même dans Séances et Progression.',
      'Reps en recul deux séances de suite : il propose une séance plus légère, puis le retour à ta charge.',
      'Même charge devenue plus facile : c’est compté comme un progrès. « Pourquoi ? » dit aussi ce qui ferait changer l’avis.',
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
