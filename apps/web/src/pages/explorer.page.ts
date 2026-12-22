/**
 * Page « Tout Kinetic » (/explorer) : toutes les fonctionnalités par thème, avec où les
 * trouver d'habitude (onglet, accueil, profil) et une recherche. Ouverte depuis l'accueil
 * (bouton en haut) et le profil. Données : APP_MAP (core/domain/app-map.domain.ts).
 */
import { STORAGE_KEYS, appMapCount, searchAppMap, type AppSection } from '@kinetic/core';
import { navigate } from '../router';

/** Thèmes ouverts, gardés pendant la visite : « Retour » retrouve la même hauteur. */
const opened = new Set<string>();

export function explorerPage() {
  return {
    query: '',

    init(): void {
      // données statiques
    },

    get sections(): AppSection[] {
      return searchAppMap(this.query);
    },

    get count(): number {
      return appMapCount(this.sections);
    },

    /** « 21 fonctionnalités », « Aucun résultat ». */
    get countText(): string {
      const n = this.count;
      if (n === 0) return 'Aucun résultat';
      return n >= 2 ? `${n} fonctionnalités` : '1 fonctionnalité';
    },

    /** Une recherche ouvre tous les thèmes trouvés. */
    isOpen(id: string): boolean {
      return this.query.trim() !== '' || opened.has(id);
    },

    /** Thème ouvert ou refermé à la main (pas par la recherche). */
    remember(id: string, open: boolean): void {
      if (this.query.trim() !== '') return;
      if (open) opened.add(id);
      else opened.delete(id);
    },

    /** « Séances, Programmes, Records… » sous le nom du thème fermé. */
    contents(section: AppSection): string {
      return section.features.map((f) => f.title).join(', ');
    },

    clearQuery(): void {
      this.query = '';
    },

    /** « Revoir la visite » : relancée sur l'accueil (lib/first-run-tour.ts). */
    replayTour(): void {
      try {
        localStorage.setItem(STORAGE_KEYS.FIRST_RUN_TOUR, 'replay');
      } catch {
        /* localStorage indisponible : pas de visite */
      }
      navigate('/');
    },
  };
}
