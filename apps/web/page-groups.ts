/**
 * Pages secondaires livrées ensemble : un groupe = un seul fichier `.txt` (gabarits séparés
 * par PAGE_SEPARATOR). Les pages se ressemblent (icônes, cartes, listes) : compressées
 * ensemble, elles pèsent ~15 KiB gzip de moins, et toutes sont de toute façon préchargées
 * en fond (`prefetchPages`, router.ts).
 *
 * Restent seules les pages vues au démarrage (accueil, bienvenue, connexion, retour de
 * connexion) et les plus lourdes (Séances, Nutrition, Profil) : les grouper retarderait leur
 * ouverture. Une page absente d'ici est émise seule. Groupe : 16 KiB gzip au plus
 * (tests/unit/page-groups.test.ts).
 */
import { PAGE_SEPARATOR } from './src/lib/page-template';

export const PAGE_GROUPS: Record<string, readonly string[]> = {
  corps: ['mensurations', 'bodyweight', 'photos'],
  progres: ['progression', 'records', 'achievements', 'bilan', 'nutrition-history'],
  outils: [
    'tools',
    'plates',
    'timers',
    'glossaire',
    'explorer',
    'programs',
    'program',
    'template-editor',
  ],
  amis: ['friends', 'friend'],
  legal: ['legal-cgu', 'legal-confidentialite'],
  recup: ['vitalite', 'mobility'],
};

/** Fichier émis pour une page : nom, pages contenues, rang de la page dedans. */
export function pageFile(page: string): { name: string; pages: readonly string[]; index: number } {
  for (const [name, pages] of Object.entries(PAGE_GROUPS)) {
    const index = pages.indexOf(page);
    if (index >= 0) return { name, pages, index };
  }
  return { name: page, pages: [page], index: 0 };
}

/** Contenu d'un fichier : une page qui contiendrait le séparateur fait échouer le build. */
export function joinPages(pages: readonly string[]): string {
  if (pages.some((html) => html.includes(PAGE_SEPARATOR))) {
    throw new Error('[page-groups] séparateur de pages présent dans un gabarit');
  }
  return pages.join(PAGE_SEPARATOR);
}
