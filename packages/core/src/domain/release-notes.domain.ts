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
    version: '10.10.0',
    date: '2026-12-25',
    items: [
      "Carte des muscles en 3D : de face et de dos, ce que tu as travaillé et ce qui récupère, sur l'accueil, dans Progression et dans le bilan.",
      "Touche un muscle sur le corps : lui seul garde sa couleur, et ses séries s'affichent.",
      'Corps, légende et barres ont maintenant exactement les mêmes couleurs.',
      'Grand texte : dans la liste des muscles, chaque barre reste visible.',
    ],
  },
  {
    version: '10.9.0',
    date: '2026-12-25',
    items: [
      "Mobilité en 3D : le mannequin montre les 53 mouvements et les 8 tests d'amplitude, et le côté en cours en routine guidée.",
      'Exercices en 3D : 52 gestes plus justes, mains, coudes et genoux à leur place.',
      "Petits téléphones et grand texte : charge, RPE, noms d'exercices et boutons toujours entiers à l'écran.",
      'Textes plus lisibles : gris plus contrasté, et plus de « : » ni de « kg » seul en début de ligne.',
      "iPhone : plus de carte « Installer Kinetic » dans l'application ; anneaux, onglets et barres corrects sous iOS 15 à 17.",
    ],
  },
  {
    version: '10.8.0',
    date: '2026-12-24',
    items: [
      'Les 244 exercices sont montrés en 3D : un mannequin fait le geste avec son matériel, les muscles travaillés en couleur.',
      'Fais glisser le doigt pour tourner le mannequin, ou mets-le en pause pour regarder une position.',
      "Il est dans chaque fiche d'exercice : pendant la recherche, avant d'ajouter, et en séance. Il marche aussi sans réseau.",
      'Mode salle : une charge comme 102,5 kg ne cache plus le bouton +. En grand texte, plus rien ne dépasse pendant une séance.',
    ],
  },
  {
    version: '10.7.3',
    date: '2026-12-24',
    items: [
      "Android : l'app pèse 4 Mo au lieu de 12, avec les mêmes fonctions.",
      "Moins de données à télécharger : dessins d'exercices et lettres rares allégés.",
      "Site sur Safari : si le réseau coupe pendant une mise à jour, la visite suivante recopie l'app entière pour le mode hors ligne.",
    ],
  },
  {
    version: '10.7.2',
    date: '2026-12-24',
    items: [
      'Import Strong et Hevy : la durée des séances est gardée, et les fichiers des téléphones en français sont bien lus.',
      'Minuteurs : « Effort », « Repos » et « Tours » se lisent en entier sur les petits téléphones ; plus de textes coupés en grand texte.',
      'Programmes : descriptions réécrites en français clair.',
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
