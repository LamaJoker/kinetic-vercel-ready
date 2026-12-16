/**
 * Page « Tout Kinetic » (/explorer) : toutes les fonctionnalités par thème, avec où les
 * trouver d'habitude (onglet, accueil, profil) et une recherche. Ouverte depuis l'accueil
 * (bouton en haut) et le profil. Données : APP_MAP (core/domain/app-map.domain.ts).
 */
import { STORAGE_KEYS, appMapCount, searchAppMap, type AppSection } from '@kinetic/core';
import { navigate } from '../router';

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
