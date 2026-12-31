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
    version: '10.23.0',
    date: '2026-12-31',
    items: [
      "« Série en cours » avance aussi quand tu t'entraînes : une séance ou une routine de mobilité fait compter ta journée, comme une tâche cochée. Tes jours passés sont recomptés, et ton record ne baisse jamais.",
      "Récup : « Atteindre ton objectif de protéines » se coche toute seule quand tes repas du jour y arrivent, et se décoche si tu retires l'aliment. Ce que tu coches toi-même ne bouge pas.",
      "La tâche de l'eau affiche ton objectif à toi, le même sur l'accueil et en Nutrition. À partir du niveau 5, le message d'une tâche annonce tes XP avec le bonus.",
      "Nouvel an : Progression garde le bilan de ton année jusqu'à ta première séance de 2027, et les dates s'écrivent « 1er janvier », plus « 1 janvier ».",
    ],
  },
  {
    version: '10.22.0',
    date: '2026-12-30',
    items: [
      'Kinetic parle français partout : « Push », « Pull » et « Legs » deviennent « Poussée », « Tirage » et « Jambes », « Full Body » devient « Tout le corps ». Coach, succès, minuteurs et raccourcis aussi.',
      'Tes séances déjà enregistrées ne changent pas : elles gardent leur nom et restent reliées à leur modèle (courbes, « Dernière fois », filtres, coach). Un nom que tu as choisi reste le tien.',
      'Glossaire : chaque définition se lit en entier dans la liste, avant même de toucher le terme.',
      'En séance et dans les calculateurs, une charge comme « 101,25 » se lit en entier, même sur un petit écran. Plus de mot ni de nombre coupé non plus dans « Générer une séance » et les scores de force de Records.',
    ],
  },
  {
    version: '10.21.0',
    date: '2026-12-30',
    items: [
      "Un seul logo, corail partout : bienvenue, connexion, onglet du navigateur, écran d'accueil. Sur Android, le widget prend aussi les couleurs de l'app.",
      "Compte : moins de déconnexions surprises. Si le serveur refuse un instant de prolonger ta connexion, elle reste ouverte tant qu'elle est valable.",
      "Android et iPhone : le moteur de l'app est à jour, avec des protections renforcées autour de tes fichiers (sauvegardes, photos, partages). Tes données ne changent pas.",
      "Première séance : « Commencer la séance » ne bouge plus à l'ouverture de la page. Lecteur d'écran : les cartes de l'accueil et les réactions de tes amis se lisent en entier.",
    ],
  },
  {
    version: '10.20.0',
    date: '2026-12-30',
    items: [
      "Mets ta photo de profil : dans Profil, touche ton avatar, choisis une photo ou prends-la, puis cadre-la du doigt. Elle s'affiche aussi sur l'accueil.",
      'Elle reste privée : tes amis ne la voient que si tu actives « Montrer à mes amis ». Cachée ou retirée, elle disparaît aussi chez eux.',
      'Les derniers emojis deviennent des dessins, les mêmes sur tous les téléphones : avatars et réactions des amis, médailles, Bilan, récompenses de niveau, tâches de Récup.',
      'Amis sur petit écran ou en grand texte : noms, chiffres et boutons se lisent en entier.',
      '« Supprimer toutes mes données » efface aussi ce que voient tes amis : stats, séances et photo.',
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
