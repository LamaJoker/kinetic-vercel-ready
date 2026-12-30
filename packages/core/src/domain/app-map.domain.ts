/**
 * Plan de l'app (page « Tout Kinetic », /explorer) : chaque fonctionnalité, ce qu'elle
 * fait, où elle se trouve d'habitude (onglet, accueil, profil) et son lien. Une seule
 * source pour retrouver un écran ajouté au fil des versions, avec une recherche
 * insensible aux accents et aux mots-clés courants (« 1RM », « HIIT », « cardio »…).
 *
 * Pur — aucune I/O. Les liens sont des routes de l'app (apps/web/src/router.ts).
 */

export interface AppFeature {
  id: string;
  title: string;
  /** Ce qu'on y fait, en une ligne. */
  hint: string;
  href: string;
  /** Où on la trouve sans cette page : « Onglet Séances », « Accueil »… */
  where: string;
  /** Synonymes de recherche (jamais affichés). */
  keywords: readonly string[];
}

export interface AppSection {
  id: string;
  title: string;
  features: readonly AppFeature[];
}

export const APP_MAP: readonly AppSection[] = [
  {
    id: 'training',
    title: 'Entraînement',
    features: [
      {
        id: 'seances',
        title: 'Séances',
        hint: 'Lancer la séance du jour, historique, modèles',
        href: '/seances',
        where: 'Onglet Séances',
        keywords: [
          'entrainement',
          'musculation',
          'historique',
          'workout',
          'demarrer',
          'echauffement',
          'repos',
          'coller un lien',
        ],
      },
      {
        id: 'programs',
        title: 'Programmes',
        hint: 'Programmes complets : 5/3/1, Push Pull Legs, débutant…',
        href: '/programs',
        where: 'Séances › Programmes',
        keywords: ['programme', 'plan', 'ppl', '531', 'gzclp', 'full body', 'split'],
      },
      {
        id: 'exercises',
        title: 'Mes exercices',
        hint: 'Créer ou modifier tes propres exercices',
        href: '/exercices',
        where: 'Séances › Mes exercices',
        keywords: ['exercice', 'personnalise', 'mouvement', 'creer'],
      },
      {
        id: 'weekly-volume',
        title: 'Séries par muscle',
        hint: 'Ton volume de la semaine face à la plage visée pour ton objectif',
        href: '/progression?tab=volume',
        where: 'Progression › Volume',
        keywords: ['volume', 'series', 'muscle', 'semaine', 'hypertrophie', 'assez', 'trop'],
      },
      {
        id: 'progression',
        title: 'Progression',
        hint: 'Courbes de force et de volume, carte des muscles, objectifs',
        href: '/progression',
        where: 'Séances › Progression',
        keywords: ['courbe', 'force', 'volume', 'muscles', 'objectif', 'graphique', 'evolution'],
      },
      {
        id: 'records',
        title: 'Records',
        hint: 'Tes meilleures charges et répétitions',
        href: '/records',
        where: 'Séances › Records',
        keywords: ['record', 'pr', 'max', 'meilleure'],
      },
      {
        id: 'bilan',
        title: 'Bilan du mois',
        hint: 'Le résumé de ton mois, à partager',
        href: '/bilan',
        where: 'Accueil (sous la séance du jour)',
        keywords: ['bilan', 'mois', 'resume', 'recap', 'partager'],
      },
      {
        id: 'timers',
        title: 'Minuteurs',
        hint: 'EMOM, AMRAP, Tabata, intervalles',
        href: '/minuteurs',
        where: 'Séances › Minuteurs',
        keywords: ['minuteur', 'chrono', 'hiit', 'tabata', 'emom', 'amrap', 'cardio', 'timer'],
      },
      {
        id: 'plates',
        title: 'Chargement de barre',
        hint: 'Quels disques mettre de chaque côté',
        href: '/plates',
        where: 'Séances › Chargement',
        keywords: ['disque', 'barre', 'charge', 'plaque'],
      },
      {
        id: 'tools',
        title: 'Outils de calcul',
        hint: '1RM, table de pourcentages, table RPE',
        href: '/outils',
        where: 'Séances › Outils',
        keywords: ['1rm', 'calcul', 'pourcentage', 'rpe', 'calculatrice', 'outil'],
      },
    ],
  },
  {
    id: 'nutrition',
    title: 'Nutrition',
    features: [
      {
        id: 'nutrition',
        title: 'Journal de nutrition',
        hint: 'Repas du jour, calories, macros, code-barres',
        href: '/nutrition',
        where: 'Onglet Nutrition',
        keywords: [
          'repas',
          'calories',
          'kcal',
          'macros',
          'proteines',
          'aliment',
          'manger',
          'code barre',
          'scanner',
          'recettes',
          'favoris',
        ],
      },
      {
        id: 'nutrition-history',
        title: 'Historique nutrition',
        hint: 'Moyennes, calories et poids, maintenance estimée',
        href: '/nutrition-historique',
        where: 'Nutrition › Historique',
        keywords: ['moyenne', 'maintenance', 'tdee', 'historique', 'semaine'],
      },
    ],
  },
  {
    id: 'body',
    title: 'Corps',
    features: [
      {
        id: 'bodyweight',
        title: 'Poids',
        hint: 'Pesées, tendance lissée, objectif',
        href: '/bodyweight',
        where: 'Onglet Corps',
        keywords: ['poids', 'pesee', 'balance', 'kg', 'tendance'],
      },
      {
        id: 'measurements',
        title: 'Mensurations',
        hint: 'Tour de taille, de bras… et où placer le ruban',
        href: '/mensurations',
        where: 'Onglet Corps',
        keywords: ['mensuration', 'tour', 'taille', 'ruban', 'mesure', 'masse grasse'],
      },
      {
        id: 'photos',
        title: 'Photos de progrès',
        hint: 'Avant / après, côte à côte',
        href: '/photos',
        where: 'Onglet Corps',
        keywords: ['photo', 'avant', 'apres', 'comparer'],
      },
    ],
  },
  {
    id: 'recovery',
    title: 'Récupération',
    features: [
      {
        id: 'checkin',
        title: 'Forme du jour',
        hint: 'Sommeil, énergie, courbatures : trois touches le matin',
        href: '/',
        where: 'Accueil',
        keywords: ['check-in', 'checkin', 'coach', 'fatigue'],
      },
      {
        id: 'routine',
        title: 'Routine du jour',
        hint: 'Tâches de récupération modifiables, régularité',
        href: '/vitalite',
        where: 'Onglet Récup',
        keywords: ['routine', 'tache', 'habitude', 'hydratation', 'recuperation'],
      },
      {
        id: 'mobility',
        title: 'Mobilité',
        hint: 'Routines guidées et tests d’amplitude au téléphone',
        href: '/mobilite',
        where: 'Onglet Récup › Mobilité',
        keywords: ['mobilite', 'etirement', 'souplesse', 'amplitude', 'stretching'],
      },
      {
        id: 'mobility-history',
        title: 'Historique de mobilité',
        hint: 'Minutes par semaine, séries, progrès des tests',
        href: '/mobilite?historique=1',
        where: 'Mobilité › Historique et progrès',
        keywords: ['mobilite', 'historique', 'progres', 'suivi'],
      },
    ],
  },
  {
    id: 'social',
    title: 'Motivation et amis',
    features: [
      {
        id: 'achievements',
        title: 'Succès et défis',
        hint: 'Badges, défis du mois, niveaux',
        href: '/achievements',
        where: 'Accueil',
        keywords: ['succes', 'badge', 'defi', 'niveau', 'xp', 'recompense'],
      },
      {
        id: 'friends',
        title: 'Amis',
        hint: 'Suivre tes amis et partager tes progrès',
        href: '/amis',
        where: 'Profil › Amis',
        keywords: ['ami', 'partage', 'social', 'fil'],
      },
    ],
  },
  {
    id: 'settings',
    title: 'Profil et aide',
    features: [
      {
        id: 'profile',
        title: 'Profil et réglages',
        hint: 'Photo de profil, compte, thème, taille du texte, sauvegarde',
        href: '/profile',
        where: 'Onglet Profil',
        keywords: [
          'avatar',
          'reglage',
          'parametre',
          'rappels',
          'notifications',
          'importer',
          'exporter',
          'strong',
          'hevy',
          'restaurer',
          'effacer',
          'synchronisation',
          'apple sante',
          'health connect',
          'garmin',
        ],
      },
      {
        id: 'goal',
        title: 'Ton objectif',
        hint: 'Perte de gras, muscle, recomposition ou force : séries, volume, protéines',
        href: '/profile',
        where: 'Profil › Ton objectif',
        keywords: [
          'objectif',
          'seche',
          'masse',
          'prise de muscle',
          'perte de poids',
          'force',
          'but',
        ],
      },
      {
        id: 'home-cards',
        title: 'Personnaliser l’accueil',
        hint: 'Masquer les cartes dont tu ne te sers pas (eau, muscles, défi…)',
        href: '/?personnaliser=1',
        where: 'Bas de l’accueil, ou Profil › Réglages',
        keywords: ['accueil', 'cartes', 'masquer', 'cacher', 'tableau de bord', 'simplifier'],
      },
      {
        id: 'feedback',
        title: 'Une idée, un souci ?',
        hint: 'Envoyer un retour par SMS ou mail ; compter ses écrans (anonyme, facultatif)',
        href: '/profile',
        where: 'Profil › Une idée, un souci ?',
        keywords: ['retour', 'bug', 'souci', 'probleme', 'idee', 'suggestion', 'avis', 'contact'],
      },
      {
        id: 'glossary',
        title: 'Glossaire',
        hint: 'RPE, e1RM, deload… expliqués simplement',
        href: '/glossaire',
        where: 'Profil › Explorer',
        keywords: ['glossaire', 'definition', 'terme', 'aide', 'rpe', 'e1rm'],
      },
    ],
  },
];

/** Texte comparable : minuscules, sans accents, ponctuation en espaces. */
function searchable(s: string): string {
  return s
    .toLocaleLowerCase('fr-FR')
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Sections dont au moins une fonctionnalité contient tous les mots cherchés (titre,
 * description, emplacement ou mots-clés) ; recherche vide : tout le plan.
 */
export function searchAppMap(query: string, map: readonly AppSection[] = APP_MAP): AppSection[] {
  const q = searchable(query);
  if (!q) return map.map((s) => ({ ...s, features: [...s.features] }));
  const terms = q.split(' ');
  const out: AppSection[] = [];
  for (const section of map) {
    const features = section.features.filter((f) => {
      const hay = searchable([f.title, f.hint, f.where, section.title, ...f.keywords].join(' '));
      return terms.every((t) => hay.includes(t));
    });
    if (features.length) out.push({ ...section, features });
  }
  return out;
}

/** Nombre de fonctionnalités d'une liste de sections. */
export function appMapCount(sections: readonly AppSection[]): number {
  return sections.reduce((n, s) => n + s.features.length, 0);
}
