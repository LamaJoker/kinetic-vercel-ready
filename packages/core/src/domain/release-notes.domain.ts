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
    version: '10.15.3',
    date: '2026-12-28',
    items: [
      "Android : un lien reçu (séance, profil, invitation d'un ami) s'ouvre directement dans l'app, plus dans le navigateur. Séance ou profil : il faut que l'autre ait aussi cette version.",
      "« Reprendre la dernière séance » et « Refaire » reprennent aussi les charges du programme que tu suis, celles d'aujourd'hui.",
      "Safari : un lien ouvert dans un onglet où Kinetic est déjà là s'affiche à chaque fois. Lien coupé par une messagerie : Kinetic te le dit.",
      "Android : si le téléphone a fermé l'app, la rouvrir ne rejoue plus le raccourci ou le lien d'avant (un verre d'eau pouvait être compté deux fois).",
    ],
  },
  {
    version: '10.15.2',
    date: '2026-12-28',
    items: [
      "Programmes : « Arrêter ce programme », sans devoir en choisir un autre. L'accueil revient à tes modèles, tes séances et tes 1RM sont gardés.",
      "« Coller un lien reçu » (Séances, Modèles) ouvre la séance ou le profil qu'on t'a envoyés. Utile sur iPhone quand le site est sur ton écran d'accueil.",
      'Fin de séance : la page remonte à ton résumé, et tous les succès débloqués tiennent dans un seul message.',
      'Petit écran ou texte « Très grand » : pendant la séance, charge et répétitions tiennent sur une ligne.',
      "Téléphone lent : l'accueil et Séances ne bougent plus sous ton doigt. Hors ligne, le bandeau ne bloque plus les boutons.",
    ],
  },
  {
    version: '10.15.1',
    date: '2026-12-28',
    items: [
      "« Partager ce modèle » marche enfin depuis l'app : le lien s'ouvre chez l'autre, qui voit la séance avant de l'ajouter à ses modèles.",
      'Tes exercices créés, les supersets et les poids visés partent avec la séance.',
      '« Partager » ton profil : en ouvrant le lien, on voit ton niveau, ta série et tes trois meilleures charges.',
      "Lien reçu sur ton téléphone : « Ouvrir dans l'app Kinetic » l'amène dans ton app.",
      "iPhone : un verre d'eau ajouté par un raccourci n'est plus compté deux fois si l'app se recharge.",
    ],
  },
  {
    version: '10.15.0',
    date: '2026-12-26',
    items: [
      "Tu suis un programme (5/3/1, GZCLP, nSuns…) ? L'accueil et Séances lancent enfin sa séance du jour, avec ses exercices, ses séries et ses charges.",
      "Les charges montent d'une séance à l'autre selon les règles du programme. Répétitions manquées : même charge, ou un peu moins.",
      'Madcow et nSuns sont comme les originaux : le vendredi de Madcow, et le deuxième exercice de chaque jour de nSuns.',
      'Programmes : « Commencer » lance une séance de la semaine, « Faite ✓ » marque les autres. Case 1RM vide : il est estimé avec tes séances.',
      'Petit écran : le volume de la séance se lit en entier.',
    ],
  },
];

/** Au plus autant de versions affichées après une longue absence. */
export const WHATS_NEW_MAX_VERSIONS = 3;

/** Nombre d'entrées gardées dans RELEASE_NOTES (marge au-delà de celles montrées). */
export const RELEASE_NOTES_KEPT = 4;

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
