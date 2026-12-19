/**
 * Nouveautés montrées au premier lancement après une mise à jour (lib/whats-new.ts).
 *
 * `RELEASE_NOTES` va de la plus récente à la plus ancienne ; sa première entrée est la
 * version de l'app (apps/web/package.json, vérifié par un test : pas de version publiée
 * sans ses nouveautés). Textes courts, du point de vue de l'utilisateur, sans jargon.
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
  {
    version: '9.68.0',
    date: '2026-12-19',
    items: [
      "Historique d'un exercice : chaque séance affiche son volume (kg × reps) ou le total de reps pour le poids du corps.",
      'En haut de la liste, cette semaine contre la semaine dernière, avec le pourcentage quand la comparaison est juste.',
      'Tests : la démo e2e tourne à une date fixe pour ne plus dépendre du jour où la CI passe.',
    ],
  },
  {
    version: '9.67.0',
    date: '2026-12-19',
    items: [
      "Charge max disponible : dans « Pourquoi ? », touche « Je n'ai pas plus lourd » (tes haltères à 64 kg) : le coach ne propose plus au-dessus.",
      'À ta charge max, il te fait progresser en reps, puis avec une descente lente, une pause ou une série de plus.',
      "Réglable d'un pas avec − et +, ou « Retirer » ; synchronisée entre tes appareils.",
    ],
  },
  {
    version: '9.66.0',
    date: '2026-12-19',
    items: [
      'Monté à une charge bien plus lourde (dips 112,5 kg × 3) ? Le coach te fait progresser sur cette charge de 6 à 10 reps, au lieu de viser 15.',
      'À 10 reps sur cette charge, il te propose le pas suivant.',
      "Une série d'une ou deux reps (test de force) ne change pas tes charges proposées.",
    ],
  },
  {
    version: '9.65.0',
    date: '2026-12-18',
    items: [
      "Tu vas souvent jusqu'à l'échec ? Le coach juge maintenant tes progrès aux reps et aux charges : fini les « semaines légères » proposées en série.",
      'Passé à plus lourd avec moins de reps ? Le coach suit ta plage réelle et te propose de mettre à jour ton modèle.',
      'Poulies et machines : charges proposées calées sur les plaques que tu as déjà utilisées (27 kg plutôt que 30 kg).',
    ],
  },
  {
    version: '9.64.0',
    date: '2026-12-17',
    items: [
      'App plus légère : environ 13 Ko de moins à télécharger, démarrage un peu plus rapide, sans rien retirer.',
      "Kinetic peut maintenant être servi par un site web gratuit : sur iPhone, Safari › Partager › Sur l'écran d'accueil, sans réinstaller tous les 7 jours.",
      'Coulisses : de la marge pour les prochaines fonctions.',
    ],
  },
  {
    version: '9.63.0',
    date: '2026-12-17',
    items: [
      "Évolution d'un modèle : choisis « Volume » et chaque exercice affiche son tonnage, ex. 546 kg → 574 kg · +5,1 %, même quand ta charge max ne bouge pas.",
      '« Reps » montre les répétitions totales par exercice, « RPE » le ressenti moyen ; « Force » garde la meilleure série.',
      'Au poids du corps, le volume se lit en répétitions totales.',
    ],
  },
  {
    version: '9.62.1',
    date: '2026-12-17',
    items: [
      'Coach : plus de −10 % « reprise après une pause » quand tu suis simplement ta rotation (exercice revu tous les 10 jours environ).',
      "La reprise allégée se déclenche quand l'écart dépasse d'au moins une semaine ton rythme habituel sur l'exercice (et toujours 10 jours minimum).",
      "Sans historique suffisant (moins de 3 séances), la règle reste celle d'avant : 10 jours.",
    ],
  },
  {
    version: '9.62.0',
    date: '2026-12-17',
    items: [
      'Plateau : « Semaine plus légère » propose −10 % de la charge de ta dernière séance (ex. 30 kg au lieu de 32 kg), et plus jamais une charge plus lourde que celle que tu fais.',
      "Historique d'un exercice : à meilleure série égale, la flèche compare le travail total (14×15 · 14×14 · 14×12 affiche ↑ face à 14×15 · 14×12 · 14×12).",
      'Serveur : les fonctions Supabase se redéploient depuis GitHub (Actions › Fonctions Supabase), sans terminal.',
    ],
  },
  {
    version: '9.61.0',
    date: '2026-12-17',
    items: [
      'Coulisses : six calculs parmi les plus longs (synchro, charge proposée, bilans, planning) sont découpés en étapes plus simples.',
      'Rien ne change à l’usage : mêmes propositions, mêmes bilans, mêmes données.',
      'Moins de risques d’erreur lors des prochaines évolutions de ces calculs.',
    ],
  },
  {
    version: '9.60.0',
    date: '2026-12-17',
    items: [
      'Après 6 semaines d’entraînement d’affilée, Séances te propose une semaine allégée pour laisser passer la fatigue.',
      'Pendant 7 jours, chaque séance part à −10 % avec une série de moins par exercice ; ces séances ne servent pas de référence.',
      'Tu peux la repousser (« Plus tard ») ou l’arrêter à tout moment.',
    ],
  },
  {
    version: '9.59.0',
    date: '2026-12-17',
    items: [
      'Bilan 16 semaines : un bouton ajoute une série au bon exercice de ton modèle quand un muscle manque de volume.',
      'Un exercice stagne depuis des semaines ? Le bilan propose une variante et la met dans ton modèle en un geste, annulable.',
      'Après un changement, le bilan te laisse 2 semaines pour le tester avant de proposer autre chose.',
    ],
  },
  {
    version: '9.58.0',
    date: '2026-12-17',
    items: [
      'Coulisses : la mise en page de l’écran Séances est rangée en cinq blocs (mode salle, exercices, historique, fenêtres, progression).',
      'Rien ne change à l’écran : le contenu affiché est exactement le même.',
      'Les prochaines nouveautés des séances seront plus simples à ajouter sans rien casser.',
    ],
  },
  {
    version: '9.57.0',
    date: '2026-12-17',
    items: [
      'Coulisses : messages, copies de données et détection de l’app installée passent chacun par un seul endroit.',
      'Rien ne change à l’usage : mêmes messages, mêmes données.',
      'Moins de code en double, donc moins de risques d’écart entre deux écrans.',
    ],
  },
  {
    version: '9.56.0',
    date: '2026-12-17',
    items: [
      'Téléphone plein pendant une séance ? Un encart montre la place prise, les photos à exporter et propose un nettoyage sans risque.',
      'Si tes aliments récents ne peuvent pas être enregistrés, un message te prévient (une seule fois).',
      'Après une restauration de sauvegarde, l’historique des séances affiché est toujours à jour.',
    ],
  },
  {
    version: '9.55.0',
    date: '2026-12-17',
    items: [
      'Coulisses : l’écran Séances, le plus gros de l’app, est réorganisé en 13 parties claires.',
      'Rien ne change à l’usage : mêmes boutons, mêmes calculs, mêmes données.',
      'Les prochaines améliorations des séances seront plus rapides à faire et à vérifier.',
    ],
  },
  {
    version: '9.54.0',
    date: '2026-12-17',
    items: [
      'Fiabilité : tous les tests automatiques de Kinetic sont maintenant vérifiés par TypeScript, comme l’app elle-même.',
      'Un test mal écrit ne peut plus passer à tort : plusieurs centaines de données de test corrigées.',
      'Aucun changement visible : cette version rend les prochaines plus sûres.',
    ],
  },
  {
    version: '9.53.0',
    date: '2026-12-17',
    items: [
      'Nouveau « Bilan 16 semaines » (Progression › Volume) : les exercices qui stagnent vraiment, selon ton ancienneté.',
      'Kinetic compare les charges qu’il t’a proposées à ce que tu as soulevé, et dit si elles sont trop prudentes ou trop dures.',
      'Par muscle : ajouter des séries, changer de variante ou en retirer, selon ton volume et tes progrès.',
    ],
  },
  {
    version: '9.52.0',
    date: '2026-12-17',
    items: [
      'Le coach fait son bilan (Récup › Lecture croisée) : conseils suivis ou non, et comment s’est passée la séance d’après.',
      'Moins d’alertes : la ligne du coach n’apparaît sur l’accueil que quand elle propose quelque chose.',
      '« Une idée, un souci ? » peut joindre ce bilan, sans date ni exercice, pour aider à régler le coach.',
    ],
  },
  {
    version: '9.51.0',
    date: '2026-12-17',
    items: [
      'Accueil plus court : objectifs, tonnage et série sont réunis dans « Cette semaine », et les raccourcis tiennent dans une seule carte.',
      'Tu suis un programme de 4 séances ? L’objectif de la semaine affiche maintenant 4, pas 3, et le bonus suit.',
      'Le haut de l’accueil parle de ta journée : séance, forme, coach, programme et semaine. Rien n’a été retiré.',
    ],
  },
  {
    version: '9.50.0',
    date: '2026-12-17',
    items: [
      'Restaurer une sauvegarde ne fait plus perdre les pesées, mensurations, photos et repas notés depuis : tout est fusionné.',
      'Pour supprimer ton compte, Kinetic te demande de te reconnecter juste avant : personne ne peut le faire à ta place.',
      'Une suppression faite depuis la sauvegarde reste supprimée, et l’annulation de la restauration marche toujours.',
    ],
  },
  {
    version: '9.49.0',
    date: '2026-12-17',
    items: [
      'Nouveau : « Séries par muscle » (Progression › Volume) compare tes séries de la semaine à la plage de ton objectif.',
      'Ton objectif se change dans Profil ; après une pause de 10 jours, les charges proposées repartent 10 % plus bas.',
      '« Une idée, un souci ? » dans Profil : envoie ton retour par SMS ou mail. Et 4 schémas d’exercices de plus.',
    ],
  },
  {
    version: '9.48.0',
    date: '2026-12-16',
    items: [
      'Accueil plus léger : « Personnaliser l’accueil », tout en bas, masque les cartes dont tu ne te sers pas (eau, muscles, défi…).',
      'Moins de doublons : le niveau est dans l’anneau « Cette semaine », la série tient sur une ligne.',
      'Profil rangé : « Explorer » en tête, récompenses repliées, couleur d’accent dans Préférences.',
    ],
  },
  {
    version: '9.47.0',
    date: '2026-12-16',
    items: [
      'Nouveau : « Tout Kinetic », le bouton en haut de l’accueil. Toutes les fonctionnalités, où les trouver, et une recherche.',
      '« Retour » te ramène maintenant à l’écran d’où tu viens.',
      'La visite guidée présente les fonctionnalités phares, onglet par onglet (Profil › Revoir la visite).',
    ],
  },
  {
    version: '9.46.0',
    date: '2026-12-16',
    items: [
      'Nutrition : un repas pris dehors ? Touche « Journée impossible à noter » : la journée ne compte plus dans tes moyennes.',
      'Près de 200 plats ajoutés (boulangerie, restaurant, fast-food, desserts, apéro, boissons) pour estimer tes calories quand tu manges dehors.',
      'Recherche plus simple : sans accents, en plusieurs mots, et les calories d’une portion sous chaque résultat.',
    ],
  },
  {
    version: '9.45.0',
    date: '2026-12-15',
    items: [
      'Routine : touche « Modifier » puis une tâche pour changer son titre, son icône, ses XP, ou la retirer de ta routine.',
      'Routine : la carte « Régularité » montre combien de jours tu as fait chaque tâche.',
      'Mobilité : nouvel écran « Historique et progrès » (minutes par semaine, plus longue série, toutes tes routines) et une courbe sur chaque test d’amplitude.',
    ],
  },
  {
    version: '9.44.0',
    date: '2026-12-15',
    items: [
      'Nutrition : tes favoris sont rangés par repas. L’huile épinglée au dîner n’encombre plus le petit-déjeuner.',
      'Un favori apparaît dans les repas où tu l’as épinglé ou ajouté. Les autres restent à un toucher : « Voir les favoris des autres repas ».',
    ],
  },
  {
    version: '9.43.0',
    date: '2026-12-15',
    items: [
      'Nouveautés : à chaque mise à jour, cette fenêtre te montre ce qui a changé.',
      'Mensurations : sous chaque mesure, où placer le ruban exactement, pour mesurer pareil à chaque fois.',
    ],
  },
  {
    version: '9.42.0',
    date: '2026-12-15',
    items: [
      'Nutrition : viandes et poissons existent en version cuite (valeurs CIQUAL). Si tu pèses cuit, choisis « … cuit ».',
      'Les versions crues sont maintenant indiquées « cru ». Tes repas déjà notés ne changent pas.',
    ],
  },
  {
    version: '9.41.0',
    date: '2026-12-15',
    items: [
      'Nutrition : si ton poids ne bouge pas pendant 3 à 4 semaines (en perte comme en prise), Kinetic propose un nouvel objectif calculé sur tes repas et tes pesées.',
    ],
  },
  {
    version: '9.40.0',
    date: '2026-12-14',
    items: [
      'Mobilité : deux tests mesurés avec le téléphone (angle du tibia en fente, bras levé), comparés à des repères publiés.',
    ],
  },
];

/** Au plus autant de versions affichées après une longue absence. */
export const WHATS_NEW_MAX_VERSIONS = 3;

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
