/**
 * Page Achievements — vue catalogue + état (débloqués / verrouillés).
 * L'état vient du store `achievements` (recalculé au démarrage et après chaque
 * session). Cette page ne fait que filtrer/afficher.
 */
import type { Achievement } from '@kinetic/core';
import {
  achievementProgress,
  isNextTier,
  type AchievementMetrics,
  type AchievementProgress,
} from '../lib/achievement-progress';
import { loadChallengesPanel } from '../lib/lazy-component';

type CategoryFilter = 'all' | 'milestone' | 'strength' | 'streak' | 'volume' | 'pr';

interface AchievementsStore {
  catalog: Achievement[];
  isUnlocked: (id: string) => boolean;
  progressPercent?: number;
  unlockedCount?: number;
  totalCount?: number;
  metrics?: AchievementMetrics | null;
  /** Vrai jusqu'à la fin du premier calcul. */
  loading?: boolean;
}

interface AchievementsAlpine {
  filter: CategoryFilter;
  categories: Array<{ key: CategoryFilter; label: string }>;
  $store: { achievements: AchievementsStore };
  // Alpine attache $watch dynamiquement — typage minimal
  $watch: ((path: string, cb: () => void) => void) | undefined;
  /** « 20 sur 39 débloqués », sous le titre. */
  readonly countLine: string;
  readonly filteredCatalog: Achievement[];
  /** Médailles affichées : les premières, puis toutes à la demande. */
  readonly shownCatalog: Achievement[];
  allShown: boolean;
  readonly hiddenCount: number;
  showAll: () => void;
  readonly ringStyle: string;
  medalClass: (id: string) => string;
  showProgress: (id: string) => boolean;
  progressLabel: (id: string) => string;
  progressStyle: (id: string) => string;
  _progress: (id: string) => AchievementProgress | null;
  tierDotClass: (id: string, i: number, tier: number) => string;
  /** Section « Défis » (components/challenges.ts, chargée à la demande). */
  challengesReady: boolean;
  init: () => Promise<void>;
}

/** Médailles montrées d'abord : 4 à portée, puis les 4 plus belles déjà gagnées. */
const FIRST_MEDALS = 8;
const FIRST_NEXT = 4;

/** « Tout afficher » gardé pendant la visite : « Retour » retrouve la même hauteur. */
let expanded = false;

export function achievements(): AchievementsAlpine {
  return {
    filter: 'all',
    allShown: expanded,
    categories: [
      { key: 'all', label: 'Tout' },
      { key: 'milestone', label: 'Séances' },
      { key: 'streak', label: 'Séries' },
      { key: 'pr', label: 'PR' },
      { key: 'volume', label: 'Volume' },
      { key: 'strength', label: 'Force' },
    ],
    $store: { achievements: { catalog: [], isUnlocked: () => false } },
    $watch: undefined,
    challengesReady: false,

    get countLine(): string {
      const { unlockedCount, totalCount } = this.$store.achievements;
      return `${unlockedCount} sur ${totalCount} débloqués`;
    },

    get filteredCatalog(): Achievement[] {
      const catalog = this.$store.achievements.catalog;
      const list =
        this.filter === 'all' ? catalog : catalog.filter((a) => a.category === this.filter);
      const store = this.$store.achievements;
      const ids = store.metrics ? catalog.map((a) => a.id) : [];
      const isUnlocked = (id: string): boolean => store.isUnlocked(id);
      const ratio = (a: Achievement): number => this._progress(a.id)?.ratio ?? 0;
      const next = list
        .filter((a) => ids.length > 0 && isNextTier(a.id, ids, isUnlocked))
        .sort((a, b) => ratio(b) - ratio(a))
        .slice(0, FIRST_NEXT);
      const rest = list.filter((a) => !next.includes(a));
      return [
        ...next,
        ...rest.filter((a) => isUnlocked(a.id)).sort((a, b) => b.tier - a.tier),
        ...rest.filter((a) => !isUnlocked(a.id)).sort((a, b) => a.tier - b.tier),
      ];
    },

    get shownCatalog(): Achievement[] {
      return this.allShown ? this.filteredCatalog : this.filteredCatalog.slice(0, FIRST_MEDALS);
    },

    get hiddenCount(): number {
      return this.filteredCatalog.length - this.shownCatalog.length;
    },

    showAll(): void {
      this.allShown = expanded = true;
    },

    /** Variable CSS de l'anneau héros (lue par .k-ring-value). */
    get ringStyle(): string {
      const p = this.$store.achievements.progressPercent ?? 0;
      return `--p: ${Math.max(0, Math.min(100, p))}`;
    },

    /**
     * Médaillon (styles/finitions.css § 6) : la couleur vient de la catégorie
     * (data-cat) et le métal du rang (data-tier) ; verrouillé = silhouette grise.
     */
    medalClass(id: string): string {
      return this.$store.achievements.isUnlocked(id) ? 'k-medal is-unlocked' : 'k-medal is-locked';
    },

    _progress(id: string): AchievementProgress | null {
      return achievementProgress(id, this.$store.achievements.metrics);
    },

    /** Barre de progression : seulement sur le prochain palier de chaque série. */
    showProgress(id: string): boolean {
      const store = this.$store.achievements;
      if (!store.metrics) return false;
      const ids = store.catalog.map((a) => a.id);
      return isNextTier(id, ids, (x) => store.isUnlocked(x)) && this._progress(id) !== null;
    },

    progressLabel(id: string): string {
      return this._progress(id)?.label ?? '';
    },

    progressStyle(id: string): string {
      const r = this._progress(id)?.ratio ?? 0;
      return `transform: scaleX(${Math.max(0.02, Math.min(1, r)).toFixed(3)})`;
    },

    /** Point de difficulté : plein (or ou gris) jusqu'au niveau, estompé au-delà. */
    tierDotClass(id: string, i: number, tier: number): string {
      if (i > tier) return 'bg-gray-400 opacity-25';
      return this.$store.achievements.isUnlocked(id) ? 'bg-kinetic-gold' : 'bg-gray-400';
    },

    async init(): Promise<void> {
      // L'init du store est faite globalement dans main.ts ; ici, seulement les défis.
      void loadChallengesPanel().then(
        () => {
          this.challengesReady = true;
        },
        (err: unknown) => console.warn('[succès] défis indisponibles :', err),
      );
      // App ouverte sur cette page : elle se montre une fois les succès calculés.
      const { $store, $watch } = this;
      if ($store.achievements.loading && $watch)
        await new Promise<void>((done) => $watch('$store.achievements.loading', () => done()));
    },
  };
}
