/**
 * Choisir un exercice : recherche tolérante, filtre par muscle, déjà faits d'abord, et
 * création en deux touches de ce qui manque au catalogue.
 *
 * Utilisé par Séances (séance en cours, séance passée) et l'éditeur de modèles, avec le même
 * gabarit (pages/shared/exercise-picker.html). La page reçoit l'événement `exercise-picked`
 * `{ exercise, created }` et l'ajoute chez elle ; `exercise-menu` (appui long) est facultatif.
 */
import {
  cleanLabel,
  customExerciseId,
  exerciseMeta,
  guessExercise,
  normalizeCustomExercise,
  pickExercises,
  recentExerciseIds,
  usualIncrement,
  validateCustomExercise,
  EQUIPMENT_OPTIONS,
  MUSCLE_OPTIONS,
  PICK_GROUPS,
  type ExerciseEquipment,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { hasIllustration } from '../lib/exercise-drawings';
import { notify } from '../lib/notify';
import { rawOf } from '../lib/reactive-raw';
import { loadCustomExercises, saveCustomExercises } from '../lib/training/storage';
import type { Exercise, WorkoutSession } from '../lib/training/types';

/** Lignes montrées d'abord, puis à chaque « Voir plus ». */
const PAGE = 25;

export interface ExercisePick {
  exercise: Exercise;
  created: boolean;
}

/** `$dispatch` est ajouté par Alpine : absent du type de l'objet. */
function dispatch(host: object, name: string, detail: unknown): void {
  (host as { $dispatch: (name: string, detail: unknown) => void }).$dispatch(name, detail);
}

export function exercisePicker() {
  return {
    query: '',
    group: '',
    open: false,
    /** Éditeur de modèles : la liste reste ouverte pour enchaîner les ajouts. */
    keepOpen: false,
    shown: PAGE,
    /** Fiche dépliée sous une ligne : voir le geste avant d'ajouter. */
    guideFor: '',
    groups: [{ key: '', label: 'Tous' }, ...PICK_GROUPS.map(({ key, label }) => ({ key, label }))],
    muscles: MUSCLE_OPTIONS,
    equipments: EQUIPMENT_OPTIONS,

    creating: false,
    saving: false,
    muscle: '',
    equipment: 'other' as ExerciseEquipment,
    error: '',

    _list: [] as Exercise[],
    _exclude: [] as string[],
    _recent: [] as string[],

    init(this: { keepOpen: boolean; open: boolean; $el: HTMLElement }): void {
      this.keepOpen = this.$el.dataset['keepOpen'] === 'true';
      this.open = this.keepOpen;
    },

    /** Liste, séances et exercices déjà présents : relus à chaque changement (x-effect). */
    sync(list: Exercise[], sessions: WorkoutSession[], exclude: string[]): void {
      this._list = list;
      this._recent = recentExerciseIds(rawOf(sessions ?? []));
      this._exclude = exclude;
    },

    /** Fermé : rien à chercher ni à afficher (la liste suit chaque série enregistrée). */
    get matches(): Exercise[] {
      if (!this.open) return [];
      return pickExercises(this._list, this.query, {
        group: this.group,
        exclude: this._exclude,
        recent: this._recent,
      });
    },
    get rows(): Array<{ id: string; name: string; meta: string; guide: boolean }> {
      return this.matches.slice(0, this.shown).map((e) => ({
        id: e.id,
        name: e.name,
        meta: exerciseMeta(e),
        guide: hasIllustration(e.id),
      }));
    },
    get hasMore(): boolean {
      return this.matches.length > this.shown;
    },
    get noMatch(): boolean {
      return this.matches.length === 0;
    },
    get cleanQuery(): string {
      return cleanLabel(this.query);
    },
    get canCreate(): boolean {
      const q = this.cleanQuery.toLowerCase();
      return q.length > 1 && !this._list.some((e) => e.name.toLowerCase() === q);
    },
    get createLabel(): string {
      return `Créer « ${this.cleanQuery} »`;
    },

    openList(): void {
      this.open = true;
    },
    close(): void {
      this.creating = false;
      this.query = '';
      this.group = '';
      this.shown = PAGE;
      this.guideFor = '';
      this.error = '';
      this.open = this.keepOpen;
    },
    typed(): void {
      this.open = true;
      this.creating = false;
      this.guideFor = '';
      this.shown = PAGE;
    },
    isGuide(id: string): boolean {
      return this.guideFor === id;
    },
    toggleGuide(id: string): void {
      this.guideFor = this.guideFor === id ? '' : id;
    },
    more(): void {
      this.shown += PAGE;
    },
    isGroup(key: string): boolean {
      return this.group === key;
    },
    setGroup(key: string): void {
      this.group = key;
      this.shown = PAGE;
      this.open = true;
    },

    pick(id: string): void {
      const exercise = this._list.find((e) => e.id === id);
      if (exercise) this._send({ exercise, created: false });
    },
    _send(detail: ExercisePick): void {
      dispatch(this, 'exercise-picked', detail);
      this.close();
    },
    /** Appui long : la page qui écoute `exercise-menu` propose ses actions. */
    menu(menu: unknown, id: string): void {
      dispatch(this, 'exercise-menu', { menu, id });
    },

    // ─── Création rapide ─────────────────────────────────────────
    startCreate(): void {
      const g = guessExercise(this.query);
      this.muscle = g.muscle;
      this.equipment = g.equipment;
      this.error = '';
      this.creating = true;
    },
    cancelCreate(): void {
      this.creating = false;
    },
    isMuscle(key: string): boolean {
      return this.muscle === key;
    },
    setMuscle(key: string): void {
      this.muscle = key;
      this.error = '';
    },
    isEquipment(key: string): boolean {
      return this.equipment === key;
    },
    setEquipment(key: ExerciseEquipment): void {
      this.equipment = key;
    },
    async create(): Promise<void> {
      if (this.saving) return;
      const input = normalizeCustomExercise({
        name: this.cleanQuery,
        muscles: this.muscle ? [this.muscle] : [],
        equipment: this.equipment,
        incrementKg: usualIncrement(this.equipment),
      });
      const error = validateCustomExercise(
        input,
        this._list.map((e) => e.name),
      );
      this.error = error ?? '';
      if (error) return;
      this.saving = true;
      try {
        const { storage } = await getDeps();
        const customs = await loadCustomExercises(storage);
        const id = customExerciseId(
          input.name,
          [...this._list, ...customs].map((e) => e.id),
        );
        const exercise: Exercise = { ...input, id, custom: true };
        await saveCustomExercises(storage, [...customs, exercise]);
        this._send({ exercise, created: true });
        notify('success', 'Exercice créé et ajouté.');
      } catch (err) {
        console.error('[exercise-picker] create failed:', err);
        this.error = 'Enregistrement impossible. Réessaie.';
      } finally {
        this.saving = false;
      }
    },
  };
}
