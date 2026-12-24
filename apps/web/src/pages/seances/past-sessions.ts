/**
 * Page Séances — corriger une série, séance passée, ajout.
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { _afterShow, defaultSessionName, newId } from './shared';
import {
  STORAGE_KEYS,
  buildPastSession,
  defaultPastTiming,
  forgottenSet,
  formatDistance,
  formatDuration,
  insertSessionSet,
  intensityKindOf,
  intensityLabel,
  isTimedSet,
  isWarmupSet,
  localDateTime,
  nextIntensityKind,
  normalizeSupersets,
  parseDistance,
  parseDuration,
  parseLocalDateTime,
  pastSessionEntries,
  removeSessionSet,
  retimeSession,
  toLocalInputValue,
  updateSessionSet,
  upsertSessionByDate,
  validatePastMove,
  validatePastTiming,
  validateSetInput,
  workAvgRpe,
} from '@kinetic/core';
import {
  type SessionExerciseEntry,
  type SetEntry,
  type WorkoutSession,
} from '../../lib/training/types';
import { estimateE1rmKg } from '../../lib/training/rpe';
import { estimateStrengthWorkoutCaloriesKcal } from '../../lib/training/calories';
import { getDeps } from '../../deps';
import { hapticLight, hapticMedium, hapticSuccess } from '../../lib/haptics';
import { notify } from '../../lib/notify';
import { rawOf } from '../../lib/reactive-raw';
import { saveSession } from '../../lib/training/storage';
import { plain } from '../../lib/plain';
import type { ExercisePick } from '../../components/exercise-picker';

/** Suppression annulable : une série, ou un exercice (`before` : exercices d'avant le retrait). */
export interface Undo {
  scope: 'current' | 'history';
  sessionId: string;
  exerciseId: string;
  set?: SetEntry;
  before?: readonly SessionExerciseEntry[];
}

export interface PastSessionsSlice {
  _scopeSession(this: SeancesPage, scope: 'current' | 'history'): WorkoutSession | null;
  _setScopeSession(this: SeancesPage, scope: 'current' | 'history', session: WorkoutSession): void;
  _openSetEditor(
    this: SeancesPage,
    scope: 'current' | 'history',
    exerciseId: string,
    setIndex: number,
    isNew?: boolean,
  ): void;
  openSetEditor(this: SeancesPage, exerciseId: string, setIndex: number): void;
  openPastSetEditor(
    this: SeancesPage,
    sessionId: string,
    exerciseId: string,
    setIndex: number,
  ): void;
  setEditorTitle(this: SeancesPage): string;
  setFormWork(this: SeancesPage): void;
  setFormWarmup(this: SeancesPage): void;
  cycleSetFormIntensity(this: SeancesPage): void;
  setFormIntensityLabel(this: SeancesPage): string;
  closeSetEditor(this: SeancesPage): void;
  saveSetEditor(this: SeancesPage): void;
  deleteEditedSet(this: SeancesPage): void;
  _offerUndoSet(this: SeancesPage, undo: Undo): void;
  undoLabel(this: SeancesPage): string;
  swipeDeleteSet(this: SeancesPage, exerciseId: string, setIndex: number): void;
  undoDeleteSet(this: SeancesPage): void;
  isEditingSession(this: SeancesPage, id: string): boolean;
  _endQuickSetEdit(this: SeancesPage): void;
  pastSetLocked(this: SeancesPage, sessionId: string): boolean;
  pastSetClass(this: SeancesPage, sessionId: string, set: SetEntry): string;
  detailEntries(this: SeancesPage, session: WorkoutSession): readonly SessionExerciseEntry[];
  startEditSession(this: SeancesPage, id: string): void;
  cancelEditSession(this: SeancesPage): void;
  addPastSet(this: SeancesPage, exerciseId: string): void;
  saveEditedSession(this: SeancesPage): Promise<void>;
  openPastSession(this: SeancesPage): void;
  closePastSession(this: SeancesPage): void;
  pastMaxDate(this: SeancesPage): string;
  pastMaxDateTime(this: SeancesPage): string;
  createPastSession(this: SeancesPage): void;
  editingExerciseIds(this: SeancesPage): string[];
  addPastPicked(this: SeancesPage, pick: ExercisePick): void;
  addPastExercise(this: SeancesPage): void;
  exerciseNameOf(this: SeancesPage, id: string): string;
  setE1rm(this: SeancesPage, weightKg: number, reps: number): number;
}

export function pastSessionsSlice(): PastSessionsSlice {
  return {
    _scopeSession(scope: 'current' | 'history'): WorkoutSession | null {
      return scope === 'current' ? this.currentSession : this.editingSession;
    },

    _setScopeSession(scope: 'current' | 'history', session: WorkoutSession): void {
      if (scope === 'current') this.currentSession = session;
      else this.editingSession = session;
    },

    _openSetEditor(
      scope: 'current' | 'history',
      exerciseId: string,
      setIndex: number,
      isNew = false,
    ): void {
      const entry = this._scopeSession(scope)?.entries.find((e) => e.exerciseId === exerciseId);
      const set = entry?.sets.find((s) => s.setIndex === setIndex);
      if (!set) return;
      // Virgule décimale à la française (« 62,5 ») : la saisie l'accepte aussi.
      const fr = (v: number): string => String(v).replace('.', ',');
      const timed = isTimedSet(set) || this.isTimed(exerciseId);
      this.setForm = {
        weightKg: fr(set.weightKg),
        reps: set.reps,
        rpe: fr(set.rpe),
        note: set.note ?? '',
        warmup: isWarmupSet(set),
        intensity: intensityKindOf(set),
        timed,
        distanceOn: timed && (this.isDistance(exerciseId) || Number(set.distanceM) > 0),
        duration: Number(set.durationSec) > 0 ? formatDuration(Number(set.durationSec)) : '',
        distance: Number(set.distanceM) > 0 ? formatDistance(Number(set.distanceM)) : '',
      };
      this.setFormError = '';
      this.setEditor = { scope, exerciseId, setIndex, isNew };
      hapticLight();
    },

    /** Toucher une série validée de la séance en cours. */
    openSetEditor(exerciseId: string, setIndex: number): void {
      this._openSetEditor('current', exerciseId, setIndex);
    },

    /**
     * Toucher une série d'une séance passée. En mode « Modifier » : brouillon habituel.
     * Sinon, correction rapide (64 × 10 → 64 × 6) : la séance est enregistrée dès
     * « Enregistrer » dans la feuille, sans passer par « Modifier ».
     */
    openPastSetEditor(sessionId: string, exerciseId: string, setIndex: number): void {
      if (this.editingSession && this.editingSession.id !== sessionId) return;
      if (!this.editingSession) {
        const s = this.sessions.find((x) => x.id === sessionId);
        if (!s) return;
        this.editingIsNew = false;
        this.editingSession = plain(s);
        this.editName = s.name;
        this.editStart = '';
        this.quickSetEdit = true;
      }
      this._openSetEditor('history', exerciseId, setIndex);
      if (!this.setEditor) this._endQuickSetEdit();
    },

    _endQuickSetEdit(): void {
      if (!this.quickSetEdit) return;
      this.quickSetEdit = false;
      this.editingSession = null;
    },

    /** Une autre séance est en modification : ses séries restent inertes. */
    pastSetLocked(sessionId: string): boolean {
      return !!this.editingSession && this.editingSession.id !== sessionId;
    },

    setEditorTitle(): string {
      const ed = this.setEditor;
      if (!ed) return '';
      const kind = ed.isNew ? 'Série ajoutée' : 'Modifier la série';
      return `${kind} · ${this.exerciseName(ed.exerciseId)}`;
    },

    setFormWork(): void {
      this.setForm.warmup = false;
    },

    setFormWarmup(): void {
      this.setForm.warmup = true;
    },

    cycleSetFormIntensity(): void {
      this.setForm.intensity = nextIntensityKind(this.setForm.intensity);
    },

    setFormIntensityLabel(): string {
      const k = this.setForm.intensity;
      return k ? `Technique : ${intensityLabel(k).toLowerCase()} ✓` : 'Technique : aucune';
    },

    /** Ferme sans enregistrer (une série oubliée tout juste ajoutée est retirée). */
    closeSetEditor(): void {
      const ed = this.setEditor;
      this.setEditor = null;
      this._endQuickSetEdit();
      if (!ed?.isNew) return;
      const session = this._scopeSession(ed.scope);
      if (session) {
        this._setScopeSession(ed.scope, removeSessionSet(session, ed.exerciseId, ed.setIndex));
      }
    },

    saveSetEditor(): void {
      const ed = this.setEditor;
      const session = ed ? this._scopeSession(ed.scope) : null;
      if (!ed || !session) return;
      // Champ vide = invalide (Number('') vaudrait 0) ; virgule décimale acceptée.
      const num = (v: string | number): number => {
        const t = String(v ?? '')
          .trim()
          .replace(',', '.');
        return t === '' ? Number.NaN : Number(t);
      };
      const timed = this.setForm.timed === true;
      const input = {
        weightKg:
          timed && String(this.setForm.weightKg).trim() === '' ? 0 : num(this.setForm.weightKg),
        reps: timed ? 0 : num(this.setForm.reps),
        rpe: num(this.setForm.rpe),
        note: String(this.setForm.note ?? ''),
        warmup: this.setForm.warmup === true,
        intensity: timed ? null : this.setForm.intensity,
        ...(timed
          ? {
              durationSec: parseDuration(this.setForm.duration),
              distanceM: this.setForm.distanceOn ? parseDistance(this.setForm.distance, 'm') : 0,
            }
          : {}),
      };
      const error = validateSetInput(input);
      if (error) {
        this.setFormError = error;
        return;
      }
      this._setScopeSession(ed.scope, updateSessionSet(session, ed.exerciseId, ed.setIndex, input));
      this.setEditor = null;
      if (ed.scope === 'history' && this.quickSetEdit) {
        void this.saveEditedSession();
        return;
      }
      hapticSuccess();
    },

    deleteEditedSet(): void {
      const ed = this.setEditor;
      const session = ed ? this._scopeSession(ed.scope) : null;
      if (!ed || !session) return;
      const set = session.entries
        .find((e) => e.exerciseId === ed.exerciseId)
        ?.sets.find((s) => s.setIndex === ed.setIndex);
      this._setScopeSession(ed.scope, removeSessionSet(session, ed.exerciseId, ed.setIndex));
      this.setEditor = null;
      hapticMedium();
      if (!set || ed.isNew) return;
      this._offerUndoSet({
        scope: ed.scope,
        sessionId: session.id,
        exerciseId: ed.exerciseId,
        set: { ...set },
      });
    },

    undoLabel(): string {
      return this.undoSet?.before ? 'Exercice retiré' : 'Série supprimée';
    },

    /** « Série supprimée · Annuler » (ou « Exercice retiré ») pendant 6 s. */
    _offerUndoSet(undo: Undo): void {
      this.undoSet = undo;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      this._undoTimer = setTimeout(() => {
        this.undoSet = null;
        this._undoTimer = null;
      }, 6000);
    },

    /** Série validée glissée vers la gauche (séance en cours) : supprimée, « Annuler » proposé. */
    swipeDeleteSet(exerciseId: string, setIndex: number): void {
      const session = this.currentSession;
      const set = session?.entries
        .find((e) => e.exerciseId === exerciseId)
        ?.sets.find((x) => x.setIndex === setIndex);
      if (!session || !set) return;
      if (this.setEditor) this.setEditor = null;
      this._setScopeSession('current', removeSessionSet(session, exerciseId, setIndex));
      hapticMedium();
      this._offerUndoSet({
        scope: 'current',
        sessionId: session.id,
        exerciseId,
        set: { ...set },
      });
    },

    /** « Annuler » : la série, ou l'exercice avec ses séries et son superset, revient à sa place. */
    undoDeleteSet(): void {
      const u = this.undoSet;
      this.undoSet = null;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      this._undoTimer = null;
      const session = u ? this._scopeSession(u.scope) : null;
      if (!u || !session || session.id !== u.sessionId) return;
      const { exerciseId, set, before } = u;
      const now = (id: string) => session.entries.find((e) => e.exerciseId === id);
      if (before) {
        const entries = before.flatMap((b) => {
          const e = b.exerciseId === exerciseId ? b : now(b.exerciseId);
          return e ? [b.group ? { ...e, group: b.group } : e] : [];
        });
        const added = session.entries.filter(
          (e) => !before.some((b) => b.exerciseId === e.exerciseId),
        );
        this._setScopeSession(u.scope, {
          ...session,
          entries: normalizeSupersets([...entries, ...added]),
        });
      } else if (set && now(exerciseId)) {
        this._setScopeSession(u.scope, insertSessionSet(session, exerciseId, set));
      } else return;
      hapticLight();
    },

    // ── Séance passée ──

    isEditingSession(id: string): boolean {
      return !this.quickSetEdit && this.editingSession?.id === id;
    },

    /** Ligne de série de l'historique : atténuée si échauffement, touchable pour la corriger. */
    pastSetClass(sessionId: string, set: SetEntry): string {
      const warm = isWarmupSet(set) ? 'opacity-50 ' : '';
      if (this.pastSetLocked(sessionId)) return warm;
      // Toujours touchable (correction rapide) ; fond marqué en mode « Modifier ».
      return this.isEditingSession(sessionId)
        ? `${warm}min-h-10 px-2 -mx-2 bg-kinetic-raised/60 active:bg-kinetic-raised`
        : `${warm}min-h-10 px-2 -mx-2 active:bg-kinetic-raised`;
    },

    /** Exercices affichés dans le détail : le brouillon si la séance est en modification. */
    detailEntries(session: WorkoutSession): readonly SessionExerciseEntry[] {
      if (this.editingSession?.id === session.id) return this.editingSession.entries;
      // Relue dans `sessions` : juste après un enregistrement, Alpine peut évaluer cette
      // liste avant de rafraîchir la variable `s` de la boucle (séries corrigées
      // affichées avec leurs anciennes valeurs jusqu'au rechargement).
      return (this.sessions.find((x) => x.id === session.id) ?? session).entries;
    },

    startEditSession(id: string): void {
      const s = this.sessions.find((x) => x.id === id);
      if (!s) return;
      this.quickSetEdit = false;
      this.editingIsNew = false;
      this.editingSession = plain(s);
      this.editName = s.name;
      this.editStart = toLocalInputValue(s.startedAt);
      this.confirmDeleteId = null;
      this.expandedSessionId = id;
    },

    cancelEditSession(): void {
      if (this.editingIsNew) this.expandedSessionId = null;
      this.quickSetEdit = false;
      this.editingIsNew = false;
      this.editingSession = null;
      this.setEditor = null;
      if (this.undoSet?.scope === 'history') this.undoSet = null;
    },

    /** Ajoute une série oubliée (copie de la dernière) et ouvre son édition. */
    addPastSet(exerciseId: string): void {
      const session = this.editingSession;
      const entry = session?.entries.find((e) => e.exerciseId === exerciseId);
      if (!session || !entry) return;
      const set = forgottenSet(entry.sets, session.startedAt);
      this.editingSession = insertSessionSet(session, exerciseId, set as SetEntry);
      this._openSetEditor('history', exerciseId, entry.sets.length, true);
    },

    async saveEditedSession(): Promise<void> {
      const draft = this.editingSession;
      if (!draft || this.savingEdit) return;
      const isNew = this.editingIsNew;
      const quick = this.quickSetEdit;
      const warn = (message: string): void => {
        notify('warning', message);
        this._endQuickSetEdit();
      };
      const entries = normalizeSupersets(draft.entries.filter((e) => e.sets.length > 0));
      if (entries.length === 0) {
        warn(
          isNew
            ? 'Ajoute au moins un exercice et une série.'
            : 'Plus aucune série : supprime plutôt la séance.',
        );
        return;
      }
      let next: WorkoutSession = {
        ...draft,
        name: this.editName.trim().slice(0, 80) || draft.name,
        entries,
      };
      // Date et heure en heure locale : jamais dans le futur ni avant 2000.
      const start = this.editStart ? parseLocalDateTime(this.editStart) : null;
      const moved = !!start && start.getTime() !== Date.parse(draft.startedAt);
      if (this.editStart && !start) {
        warn('Date ou heure invalide.');
        return;
      }
      const timingError =
        start && isNew
          ? validatePastTiming(start, Number(draft.durationMin) || 1, new Date())
          : start && moved
            ? validatePastMove(
                start,
                Date.parse(draft.endedAt ?? '') - Date.parse(draft.startedAt),
                new Date(),
              )
            : null;
      if (timingError) {
        warn(timingError);
        return;
      }
      if (start && moved) next = retimeSession(next, start.toISOString());
      // Champs dérivés stockés : RPE moyen et calories recalculés.
      const avgRpe = workAvgRpe(next);
      const caloriesKcal = estimateStrengthWorkoutCaloriesKcal({
        durationMin: Number(next.durationMin) || 0,
        avgRpe,
        profile: this.userProfile,
      });
      const hadCalories = isNew || next.caloriesKcal != null;
      next = { ...next };
      delete next.avgRpe;
      delete next.caloriesKcal;
      if (avgRpe != null) next.avgRpe = avgRpe;
      if (hadCalories && caloriesKcal != null) next.caloriesKcal = caloriesKcal;
      this.savingEdit = true;
      try {
        const deps = await getDeps();
        await saveSession(deps.storage, next);
        // Insérée (séance passée, id neuf) ou remplacée à sa date : aucune autre séance touchée.
        this.sessions = upsertSessionByDate(this.sessions, next);
        // Caches « la dernière fois » / progression : la séance a pu changer sans changer la longueur.
        this._lastCacheVersion = '';
        this._suggestionCacheVersion = '';
        this.editingSession = null;
        this.editingIsNew = false;
        this.quickSetEdit = false;
        this.setEditor = null;
        if (this.undoSet?.scope === 'history') this.undoSet = null;
        hapticSuccess();
        // Séance passée enregistrée : suivie jusqu'à sa date (filtre, rendu progressif).
        if (isNew) this._revealHistorySession(next.id);
        notify(
          'success',
          isNew
            ? `Séance ajoutée au ${this.formatDateLong(next.startedAt)}.`
            : quick
              ? 'Série corrigée.'
              : 'Séance modifiée.',
        );
        // Objectifs (remplacement par id), succès et progression se recalculent.
        window.dispatchEvent(
          new CustomEvent(STORAGE_KEYS.EVENT_SESSION_SAVED, { detail: { session: next } }),
        );
      } catch (err) {
        console.error('[seances] saveEditedSession failed:', err);
        notify('error', 'Échec de l’enregistrement. Réessaie.');
        this._endQuickSetEdit();
      } finally {
        this.savingEdit = false;
      }
    },

    // ── Ajouter une séance passée ──

    /** Feuille : date (aujourd'hui par défaut), heure de début, durée, modèle ou séance libre. */
    openPastSession(): void {
      const d = defaultPastTiming(new Date());
      this.pastSheet = {
        date: d.date,
        time: d.time,
        duration: d.durationMin,
        templateId: '',
        error: '',
      };
    },

    closePastSession(): void {
      this.pastSheet = null;
    },

    /** Bornes des champs date (« AAAA-MM-JJ ») et date-heure (« …THH:mm »), heure locale. */
    pastMaxDate(): string {
      return toLocalInputValue(new Date().toISOString()).slice(0, 10);
    },
    pastMaxDateTime(): string {
      return toLocalInputValue(new Date().toISOString());
    },

    /**
     * Crée le brouillon (id neuf) et l'ouvre en modification dans l'historique :
     * séries du modèle pré-remplies (charges de la dernière fois avant cette date).
     */
    createPastSession(): void {
      const f = this.pastSheet;
      if (!f) return;
      const start = localDateTime(f.date, f.time);
      const durationMin = Number(f.duration);
      const error = validatePastTiming(start, durationMin, new Date());
      if (error || !start) {
        f.error = error ?? 'Date ou heure invalide.';
        return;
      }
      const t = this.templates.find((x) => x.id === f.templateId);
      const entries = t
        ? normalizeSupersets(
            pastSessionEntries(t.exercises, rawOf(this.sessions), start, durationMin),
          )
        : [];
      const draft: WorkoutSession = buildPastSession({
        id: newId(),
        name: t ? t.name : defaultSessionName(start),
        ...(t ? { templateId: t.id } : {}),
        start,
        durationMin,
        entries,
      });
      this.cancelEditSession();
      this.editingSession = draft;
      this.editingIsNew = true;
      this.editName = draft.name;
      this.editStart = toLocalInputValue(draft.startedAt);
      this.pastExerciseId = '';
      this.confirmDeleteId = null;
      this.historyView = 'list';
      this.expandedSessionId = draft.id;
      this.pastSheet = null;
      hapticLight();
      _afterShow(() => {
        document
          .getElementById(`history-${draft.id}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },

    editingExerciseIds(): string[] {
      return this.editingSession?.entries.map((e) => e.exerciseId) ?? [];
    },

    addPastPicked({ exercise, created }: ExercisePick): void {
      if (created) this.exercises = [...this.exercises, exercise];
      this.pastExerciseId = exercise.id;
      this.addPastExercise();
    },

    /** Ajoute un exercice au brouillon avec une première série à corriger. */
    addPastExercise(): void {
      const session = this.editingSession;
      const id = this.pastExerciseId;
      this.pastExerciseId = '';
      if (!session || !id || session.entries.some((e) => e.exerciseId === id)) return;
      const start = new Date(session.startedAt);
      const [entry] = pastSessionEntries(
        [{ exerciseId: id, sets: 1, targetReps: 8, targetRpe: 8 }],
        rawOf(this.sessions),
        start,
        Number(session.durationMin) || 60,
      );
      if (!entry) return;
      this.editingSession = { ...session, entries: [...session.entries, entry] };
      this._openSetEditor('history', id, 0, true);
    },

    /** Retourne le nom de l'exercice à partir de son id. */
    exerciseNameOf(id: string): string {
      return this.exercises.find((e) => e.id === id)?.name ?? id;
    },

    /** e1RM Epley pour un set donné. */
    setE1rm(weightKg: number, reps: number): number {
      return Math.round(estimateE1rmKg(weightKg, reps) * 10) / 10;
    },
  };
}
