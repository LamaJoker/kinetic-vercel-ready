/**
 * Éditeur de modèle de séance (/modele) et exercices personnalisés (/exercices).
 * Logique pure : @kinetic/core (template-editor.domain). Ici, l'état d'écran et le stockage.
 */
import {
  STORAGE_KEYS,
  EQUIPMENT_OPTIONS,
  MUSCLE_OPTIONS,
  addTemplateLine,
  chosenName,
  clampTemplateLine,
  cleanLabel,
  customExerciseId,
  isExerciseInUse,
  isOneSided,
  otherSidesId,
  isKnownMuscleTag,
  moveItem,
  MAX_EXERCISE_MUSCLES,
  muscleOptionLabel,
  normalizeCustomExercise,
  orderMuscles,
  splitMuscles,
  upsertById,
  validateCustomExercise,
  validateTemplateDraft,
  canLinkWithNext,
  exerciseMeasure,
  exerciseKind,
  exerciseTension,
  equipmentLabel,
  exerciseUses,
  guessTension,
  targetFromLine,
  targetRpeFor,
  linkWithNext,
  normalizeSupersets,
  supersetLabel,
  tensionGaps,
  unlinkSuperset,
  MEASURE_OPTIONS,
  TENSION_LABEL,
  type ExerciseEquipment,
  type ExerciseMeasure,
  type TemplateLine,
  type Tension,
  type TensionGap,
} from '@kinetic/core';
import type { ContextMenuAction, ContextMenuRequest } from '../lib/context-menu';
import { getDeps } from '../deps';
import { navigate } from '../router';
import { currentHistoryIdx } from '../lib/nav-motion';
import { loadActiveSession } from '../lib/training/active-session';
import { readEditedTemplateId } from '../lib/training/template-editor-nav';
import {
  loadCustomExercises,
  loadExercises,
  loadSessions,
  loadTemplates,
  saveCustomExercises,
  saveTemplates,
} from '../lib/training/storage';
import type { Exercise, WorkoutSession, WorkoutTemplate } from '../lib/training/types';
import type { ExercisePick } from '../components/exercise-picker';
import { canChooseSides, switchSides } from '../lib/training/one-side';
import { plain } from '../lib/plain';
import { notify } from '../lib/notify';
import { rawOf } from '../lib/reactive-raw';
import { readCoachGoalKey } from '../lib/exercise-contexts';
import { tensionTag, type TensionTag } from '../lib/tension-tag';

const EDIT_KEY = STORAGE_KEYS.TEMPLATE_EDITOR_ID;

type View = 'template' | 'exercises' | 'exercise';
type LineField = 'sets' | 'targetReps' | 'targetRpe';

function blankForm() {
  return {
    id: '',
    name: '',
    /** Muscle principal (muscles[0] stocké) et secondaires (½ série sur la carte). */
    primary: '',
    secondaries: [] as string[],
    /** Clés stockées hors formulaire (posterior, lats…) : montrées en puces en plus. */
    extras: [] as string[],
    equipment: 'other' as ExerciseEquipment,
    incrementKg: 2.5,
    measure: 'reps' as ExerciseMeasure,
    tension: null as Tension | null,
  };
}

export function templateEditor() {
  /** Exercices manquants (`gaps`), recherchés quand la liste du modèle change. */
  let missing: TensionGap[] = [];
  let missingFor = '';
  return {
    view: 'template' as View,
    backView: 'exercises' as View,
    /** Ouvert par un lien direct (/exercices?modifier=<id>, depuis Séances) : on y revient. */
    fromLink: false,
    loading: true,
    saving: false,
    templateId: '',
    name: '',
    lines: [] as TemplateLine[],
    error: '',
    picking: false,
    exercises: [] as Exercise[],
    customs: [] as Exercise[],
    templates: [] as WorkoutTemplate[],
    /** Pour proposer d'abord les exercices déjà faits. */
    sessions: [] as WorkoutSession[],
    usedIds: [] as string[],
    form: blankForm(),
    formError: '',
    /** Limite des secondaires, affichée sous leur rangée. */
    muscleError: '',
    equipmentOptions: EQUIPMENT_OPTIONS,
    incrementOptions: [0.5, 1, 1.25, 2, 2.5, 5],
    measureOptions: MEASURE_OPTIONS,
    tensionOptions: (['stretch', 'contraction'] as const).map((key) => ({
      key,
      label: TENSION_LABEL[key],
    })),
    _measureChosen: false,
    _tensionChosen: false,

    async init(): Promise<void> {
      // Écran et modèle connus d'avance : sinon « Nouveau modèle » s'affichait un instant.
      const listing = window.location.pathname.startsWith('/exercices');
      if (listing) this.view = 'exercises';
      else this.templateId = readEditedTemplateId();
      try {
        const deps = await getDeps();
        const [exercises, customs, templates, sessions] = await Promise.all([
          loadExercises(deps.storage),
          loadCustomExercises(deps.storage),
          loadTemplates(deps.storage),
          loadSessions(deps.storage),
        ]);
        this.sessions = sessions;
        this.exercises = exercises;
        this.customs = customs;
        this.templates = templates;
        if (listing) {
          await this.refreshUsage();
          // « Modifier l'exercice » depuis Séances (ligne de séance, feuille Historique).
          const id = new URLSearchParams(window.location.search).get('modifier');
          if (id && this.isCustom(id)) {
            this.editExercise(id);
            this.fromLink = true;
          }
        } else {
          const t = templates.find((x) => x.id === this.templateId);
          this.templateId = t?.id ?? '';
          if (t) {
            this.name = t.name;
            this.lines = normalizeSupersets(t.exercises.map((e) => clampTemplateLine({ ...e })));
          }
          this.picking = this.lines.length === 0;
        }
      } catch (err) {
        this.templateId = ''; // modèle non lu : un brouillon ne doit pas le remplacer
        console.error('[template-editor] init failed:', err);
      } finally {
        this.loading = false;
      }
    },

    get title(): string {
      if (this.view === 'exercises') return 'Mes exercices';
      if (this.view === 'exercise') return this.form.id ? 'Modifier l’exercice' : 'Nouvel exercice';
      return this.templateId ? 'Modifier le modèle' : 'Nouveau modèle';
    },
    get isTemplateView(): boolean {
      return this.view === 'template';
    },
    get isExercisesView(): boolean {
      return this.view === 'exercises';
    },
    get isExerciseView(): boolean {
      return this.view === 'exercise';
    },

    /** Exercice perso (modifiable : muscles, matériel… ; même id, historique gardé). */
    isCustom(id: string): boolean {
      return this.customs.some((c) => c.id === id);
    },
    canChooseSides(id: string): boolean {
      return canChooseSides(this.exercises, id);
    },
    isOneSided(id: string): boolean {
      return isOneSided(id);
    },
    /** Un côté à la fois ↔ les deux : le poids visé, propre à chaque façon, est retiré. */
    async toggleSides(i: number): Promise<void> {
      const line = this.lines[i];
      if (!line) return;
      const next = otherSidesId(line.exerciseId);
      if (this.lines.some((l) => l.exerciseId === next)) {
        notify('warning', 'Cet exercice est déjà dans ce modèle.');
        return;
      }
      try {
        const { storage } = await getDeps();
        this.exercises = await switchSides(storage, plain(this.exercises), line.exerciseId);
        this.customs = await loadCustomExercises(storage);
      } catch {
        notify('error', 'Enregistrement impossible. Réessaie.');
        return;
      }
      const swapped = { ...line, exerciseId: next };
      delete swapped.targetWeightKg;
      this.lines = this.lines.map((l, j) => (j === i ? swapped : l));
    },

    exerciseName(id: string): string {
      return this.exercises.find((e) => e.id === id)?.name ?? id;
    },
    /** Libellé du champ « Poids visé » d'une ligne (facultatif, vide = aucun objectif). */
    weightAria(id: string): string {
      return `Poids visé pour ${this.exerciseName(id)} (kg, facultatif)`;
    },

    // ─── Modèle ─────────────────────────────────────────────────
    /** Sélecteur absent de la page tant qu'il ne sert pas (Mes exercices, liste repliée). */
    get pickerShown(): boolean {
      return this.picking && this.view === 'template';
    },
    get lineIds(): string[] {
      return this.lines.map((l) => l.exerciseId);
    },
    /** Exercice choisi, ou créé à l'instant, dans le sélecteur (components/exercise-picker). */
    addPicked({ exercise, created }: ExercisePick): void {
      if (created) {
        this.exercises = [...this.exercises, exercise];
        this.customs = [...this.customs, exercise];
      }
      this.addLine(exercise.id);
    },
    togglePicker(): void {
      this.picking = !this.picking;
    },
    addLine(id: string): void {
      this.lines = addTemplateLine(this.lines, id);
      this.error = '';
    },
    /** Appui long sur un exercice du choix (lib/context-menu.ts). */
    pickerMenu(menu: ContextMenuRequest, id: string): void {
      const actions: ContextMenuAction[] = [
        { label: 'Ajouter au modèle', icon: 'plus', run: () => this.addLine(id) },
      ];
      if (this.lines.length > 0) {
        actions.push({
          label: 'Ajouter en superset',
          icon: 'link',
          run: () => this.addLineLinked(id),
        });
      }
      menu.show(actions);
    },
    /** Ajoute l'exercice et le lie en superset avec le précédent (si possible). */
    addLineLinked(id: string): void {
      this.addLine(id);
      const i = this.lines.length - 2;
      if (canLinkWithNext(this.lines, i)) this.lines = linkWithNext(this.lines, i);
    },
    removeLine(i: number): void {
      this.lines = normalizeSupersets(this.lines.filter((_, j) => j !== i));
    },
    moveUp(i: number): void {
      this.lines = normalizeSupersets(moveItem(this.lines, i, -1));
    },
    moveDown(i: number): void {
      this.lines = normalizeSupersets(moveItem(this.lines, i, 1));
    },

    // ─── Étirement et contraction ───────────────────────────────
    tag(id: string): TensionTag {
      return tensionTag(this.exercises.find((e) => e.id === id));
    },
    /** Muscles du modèle sans exercice en étirement, ou en contraction : lequel ajouter. */
    get gaps(): Array<{ id: string; name: string; why: string }> {
      const exercises = rawOf(this.exercises);
      const key = this.lineIds.join();
      if (key !== missingFor) {
        missingFor = key;
        const uses = exerciseUses(rawOf(this.sessions));
        missing = tensionGaps(this.lines, readCoachGoalKey(), { exercises, uses });
      }
      return missing.map(({ muscle, tension, line }) => ({
        id: line.exerciseId,
        name: this.exerciseName(line.exerciseId),
        why: `${muscleOptionLabel(muscle)} · ${TENSION_LABEL[tension].toLowerCase()}`,
      }));
    },
    /** Ajoute l'exercice proposé (tous, sans `id`) à la suite de ceux du même muscle. */
    fillGaps(id = ''): void {
      for (const { line, after } of missing.filter((g) => !id || g.line.exerciseId === id)) {
        let end = this.lineIds.indexOf(after);
        while (this.linkedWithNext(end)) end++; // jamais au milieu d'un superset
        this.lines = [
          ...this.lines.slice(0, end + 1),
          clampTemplateLine(line),
          ...this.lines.slice(end + 1),
        ];
      }
    },

    // ─── Supersets (2 ou 3 lignes consécutives) ─────────────────
    /** « A1 », « A2 »… ; vide hors superset. */
    lineTag(i: number): string {
      const line = this.lines[i];
      return line ? supersetLabel(this.lines, line.exerciseId) : '';
    },
    /** La ligne et la suivante sont dans le même superset. */
    linkedWithNext(i: number): boolean {
      const a = this.lines[i];
      const b = this.lines[i + 1];
      return !!a?.group && a.group === b?.group && !!this.lineTag(i) && !!this.lineTag(i + 1);
    },
    canLink(i: number): boolean {
      return canLinkWithNext(this.lines, i);
    },
    linkNext(i: number): void {
      this.lines = linkWithNext(this.lines, i);
    },
    unlinkAt(i: number): void {
      this.lines = unlinkSuperset(this.lines, i);
    },
    lineCardClass(i: number): string {
      return this.lineTag(i) ? 'k-card ring-1 ring-inset ring-kinetic-purple/40' : 'k-card';
    },
    step(i: number, field: LineField, delta: number): void {
      const line = this.lines[i];
      if (!line) return;
      const next = [...this.lines];
      const rpe = field === 'targetRpe';
      const from = rpe ? this.lineRpe(line) : line[field];
      next[i] = clampTemplateLine({
        ...line,
        [field]: from + delta,
        ...(rpe ? { rpeChosen: true } : {}),
      });
      this.lines = next;
    },
    /** RPE appliquée en séance : réglée ici, sinon celle du type d'exercice. */
    lineRpe(line: TemplateLine): number {
      const ex = this.exercises.find((e) => e.id === line.exerciseId);
      const timed = ex?.measure && ex.measure !== 'reps';
      const goal = readCoachGoalKey();
      return timed || goal !== 'hypertrophie'
        ? line.targetRpe
        : targetRpeFor(
            targetFromLine(line),
            exerciseKind({ ...ex, id: line.exerciseId }),
            goal,
            line.targetRpe,
          );
    },
    isLast(i: number): boolean {
      return i === this.lines.length - 1;
    },
    decimal(v: number): string {
      return String(v).replace('.', ',');
    },

    async saveTemplate(): Promise<void> {
      const error = validateTemplateDraft(this.name, this.lines);
      this.error = error ?? '';
      if (error || this.saving) return;
      this.saving = true;
      try {
        const deps = await getDeps();
        const current = await loadTemplates(deps.storage);
        const previous = current.find((t) => t.id === this.templateId);
        const now = new Date().toISOString();
        const template: WorkoutTemplate = {
          id: previous?.id ?? `tpl_${Date.now().toString(36)}`,
          ...chosenName(cleanLabel(this.name)),
          createdAt: previous?.createdAt ?? now,
          updatedAt: now,
          exercises: normalizeSupersets(this.lines.map((l) => clampTemplateLine(l))),
        };
        await saveTemplates(deps.storage, upsertById(current, template));
        notify('success', previous ? 'Modèle mis à jour.' : 'Modèle créé.');
        try {
          sessionStorage.removeItem(EDIT_KEY);
        } catch {
          /* ignore */
        }
        navigate('/seances');
      } catch (err) {
        console.error('[template-editor] save failed:', err);
        this.error = 'Enregistrement impossible. Réessaie.';
      } finally {
        this.saving = false;
      }
    },

    // ─── Exercices perso ────────────────────────────────────────
    async refreshUsage(): Promise<void> {
      const deps = await getDeps();
      const [sessions, active] = await Promise.all([
        loadSessions(deps.storage),
        loadActiveSession(deps.storage),
      ]);
      const all = active ? [...sessions, active.session] : sessions;
      this.usedIds = this.customs
        .filter((c) => isExerciseInUse(c.id, all, this.templates))
        .map((c) => c.id);
    },
    isUsed(id: string): boolean {
      return this.usedIds.includes(id);
    },
    /** « Pectoraux (+ Triceps, Épaules) · Barre » : principal, secondaires entre parenthèses. */
    customMeta(ex: Exercise): string {
      const [first, ...rest] = ex.muscles.map(muscleOptionLabel);
      const muscles = rest.length ? `${first} (+ ${rest.join(', ')})` : first;
      const m = exerciseMeasure(ex);
      const measure = m === 'reps' ? '' : (MEASURE_OPTIONS.find((o) => o.key === m)?.label ?? '');
      const tension = tensionTag(ex).text;
      const hidden = ex.hidden ? 'masqué' : '';
      return [muscles, equipmentLabel(ex.equipment), measure, tension, hidden]
        .filter(Boolean)
        .join(' · ');
    },
    /** Formulaire complet : muscles secondaires, mesure, incrément. */
    newExercise(): void {
      this._measureChosen = false;
      this._tensionChosen = false;
      this.backView = this.view;
      this.form = blankForm();
      this.formError = '';
      this.muscleError = '';
      this.view = 'exercise';
    },
    /**
     * Mesure (nouvel exercice) et tension suivent le nom tapé : « Gainage » → temps, « Curl
     * incliné » → en étirement. Un choix fait à la main reste.
     */
    nameTyped(): void {
      const { id, name } = this.form;
      if (!this._tensionChosen) this.form.tension = guessTension(name);
      if (!id && !this._measureChosen) this.form.measure = exerciseMeasure({ id: '', name });
    },
    editExercise(id: string): void {
      const ex = this.customs.find((c) => c.id === id);
      if (!ex) return;
      // Depuis « Mes exercices » ou une ligne du modèle : retour au même écran.
      this.backView = this.view;
      const { primary, secondaries } = splitMuscles(ex.muscles);
      this.form = {
        id: ex.id,
        name: ex.name,
        primary: primary ?? '',
        secondaries,
        // Clés connues de la carte seulement (normalizeCustomExercise retire les autres).
        extras: ex.muscles.filter(
          (m) => isKnownMuscleTag(m) && !MUSCLE_OPTIONS.some((o) => o.key === m),
        ),
        equipment: ex.equipment,
        incrementKg: ex.incrementKg,
        measure: exerciseMeasure(ex),
        tension: exerciseTension(ex),
      };
      this._tensionChosen = !!ex.tension;
      this.formError = '';
      this.muscleError = '';
      this.view = 'exercise';
    },
    cancelExercise(): void {
      this._leaveForm();
    },
    /** Retour à l'écran d'avant le formulaire (Séances si ouvert par un lien direct). */
    _leaveForm(): void {
      if (!this.fromLink) this.view = this.backView;
      else if (currentHistoryIdx() > 0) window.history.back();
      else navigate('/seances', true);
    },
    /** Options du formulaire, plus les clés stockées hors formulaire (Chaîne postérieure…). */
    get primaryOptions() {
      return [
        ...MUSCLE_OPTIONS,
        ...this.form.extras.map((key) => ({ key, label: muscleOptionLabel(key) })),
      ];
    },
    isPrimary(key: string): boolean {
      return this.form.primary === key;
    },
    /** Choix unique ; un muscle secondaire choisi comme principal quitte les secondaires. */
    setPrimary(key: string): void {
      this.form.primary = key;
      this.form.secondaries = this.form.secondaries.filter((m) => m !== key);
      this.muscleError = '';
    },
    /** Muscles proposés en secondaires : tous sauf le principal. */
    get secondaryOptions() {
      return this.primaryOptions.filter((o) => o.key !== this.form.primary);
    },
    isSecondary(key: string): boolean {
      return this.form.secondaries.includes(key);
    },
    toggleSecondary(key: string): void {
      const m = this.form.secondaries;
      const add = !m.includes(key);
      // 1 principal + 5 secondaires au plus à l'ajout ; décocher reste toujours possible
      // (un ancien exercice peut en avoir plus : rien n'est coupé à l'enregistrement).
      this.muscleError =
        add && m.length >= MAX_EXERCISE_MUSCLES - 1 ? 'Au plus 5 muscles secondaires.' : '';
      if (this.muscleError) return;
      this.form.secondaries = add ? [...m, key] : m.filter((x) => x !== key);
    },
    setEquipment(key: ExerciseEquipment): void {
      this.form.equipment = key;
    },
    isEquipment(key: string): boolean {
      return this.form.equipment === key;
    },
    isMeasure(key: string): boolean {
      return this.form.measure === key;
    },
    setMeasure(key: ExerciseMeasure): void {
      this._measureChosen = true;
      this.form.measure = key;
    },
    isTension(key: string): boolean {
      return this.form.tension === key;
    },
    /** Touchée une seconde fois : de nouveau d'après le nom. */
    setTension(key: Tension): void {
      this._tensionChosen = this.form.tension !== key;
      this.form.tension = this._tensionChosen ? key : guessTension(this.form.name);
    },
    isIncrement(kg: number): boolean {
      return this.form.incrementKg === kg;
    },
    setIncrement(kg: number): void {
      this.form.incrementKg = kg;
    },
    kgLabel(kg: number): string {
      return `${this.decimal(kg)} kg`;
    },
    hideLabel(ex: Exercise): string {
      return ex.hidden ? 'Afficher' : 'Masquer';
    },

    async saveExercise(): Promise<void> {
      const { primary, secondaries, tension, ...rest } = this.form;
      const input = normalizeCustomExercise({
        ...rest,
        muscles: orderMuscles(primary || null, secondaries),
        // Devinée d'après le nom : rien à garder, elle le suivra.
        ...(tension && this._tensionChosen ? { tension } : {}),
      });
      const others = this.exercises.filter((e) => e.id !== this.form.id).map((e) => e.name);
      const error = validateCustomExercise(input, others);
      this.formError = error ?? '';
      if (error) return;
      const previous = this.customs.find((c) => c.id === this.form.id);
      const exercise: Exercise = {
        ...previous,
        ...input,
        id:
          previous?.id ??
          customExerciseId(
            input.name,
            this.exercises.map((e) => e.id),
          ),
        custom: true,
      };
      // Revenir à « Reps × charge » efface la mesure enregistrée auparavant.
      if (!input.measure) exercise.measure = 'reps';
      await this.writeCustoms(upsertById(this.customs, exercise));
      if (this.backView === 'template' && !previous) {
        this.addLine(exercise.id);
        this.picking = false;
      }
      this._leaveForm();
      notify('success', previous ? 'Exercice mis à jour.' : 'Exercice créé.');
    },

    async toggleHidden(id: string): Promise<void> {
      await this.writeCustoms(
        this.customs.map((c) => (c.id === id ? { ...c, hidden: !c.hidden } : c)),
      );
    },

    async deleteExercise(id: string): Promise<void> {
      await this.refreshUsage();
      if (this.isUsed(id)) {
        notify('error', 'Exercice utilisé : masque-le plutôt.');
        return;
      }
      if (!window.confirm('Supprimer cet exercice ?')) return;
      await this.writeCustoms(this.customs.filter((c) => c.id !== id));
    },

    async writeCustoms(list: Exercise[]): Promise<void> {
      try {
        const deps = await getDeps();
        await saveCustomExercises(deps.storage, list);
        missingFor = ''; // muscle ou tension modifiés : ce qui manque au modèle aussi
        this.customs = list;
        this.exercises = await loadExercises(deps.storage);
      } catch (err) {
        console.error('[template-editor] custom exercises save failed:', err);
        notify('error', 'Enregistrement impossible. Réessaie.');
      }
    },
  };
}
