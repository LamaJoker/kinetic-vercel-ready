import { plural } from '../lib/plural';
import { STORAGE_KEYS, PRESET_SPLITS, splitRankForGoal, withFrenchNames } from '@kinetic/core';
import { getDeps } from '../deps';
import { navigate } from '../router';
import { loadWeekPlan } from '../lib/lazy-component';
import type { PlanTodayDetail } from '../components/week-plan';
import { stopProgram, templateFor, type PlannedSession } from '../lib/program-week';
import { notify } from '../lib/notify';
import {
  lineGoal,
  loadSplitSessions,
  missingTensions,
  prepareSplit,
  toPrepare,
  type SplitSessions,
} from '../lib/split-sessions';
import { tensionTag, type TensionTag } from '../lib/tension-tag';
import { loadTemplates } from '../lib/training/storage';
import { openTemplateEditor } from '../lib/training/template-editor-nav';
import type { WorkoutTemplate } from '../lib/training/types';

interface ProgramDay {
  dayOfWeek: number;
  label: string;
  focus: string;
  muscleGroups: string[];
  restDay: boolean;
}

interface ActiveProgram {
  id: string;
  name: string;
  splitType: 'ppl' | 'upper_lower' | 'full_body' | 'bro_split';
  daysPerWeek: number;
  goal: string;
  schedule: ProgramDay[];
  createdAt: string;
  active: boolean;
}

interface SplitOption {
  type: ActiveProgram['splitType'];
  name: string;
  description: string;
  daysPerWeek: number;
  goal: string;
}

interface TodoExercise {
  id: string;
  name: string;
  sets: number;
  /** « 3×10 reps · RPE 8 ». */
  goal: string;
  /** « En étirement », « En contraction ». */
  tag: TensionTag;
  done: boolean;
}

export function program() {
  /** Exercices et modèles, lus une fois ; hors de l'état d'Alpine (son proxy coûte cher). */
  let sessions: SplitSessions | null = null;
  /** Le planning s'est annoncé (ou n'a rien trouvé). */
  let planned = (): void => undefined;
  return {
    activeProgram: null as ActiveProgram | null,
    /** Programme lu : avant, la liste à choisir s'affichait un instant à sa place. */
    ready: false,
    completedDayIds: [] as number[],
    todoStatus: {} as Record<string, boolean>,
    /** Séance du jour : son modèle, sinon celle que l'app composerait. */
    todayLines: [] as Omit<TodoExercise, 'done'>[],
    /** Modèle du jour, ou nom de la séance composée. */
    todayId: '',
    /** Muscles du jour sans exercice en étirement, ou en contraction. */
    todayMissing: '',
    generating: false,
    /** Séances du programme sans modèle, et modèles sans rapport avec leur séance. */
    missing: 0,
    mismatched: 0,
    /** Planning de la semaine qui s'adapte (components/week-plan.ts, à la demande). */
    weekPlanReady: false,
    /** Séance du jour, ou la prochaine, selon le planning (undefined : pas encore connu). */
    planToday: undefined as PlannedSession | null | undefined,
    /** Séances faites / prévues selon le planning (remplace les jours cochés). */
    planWeek: null as { doneCount: number; total: number } | null,

    /** Objectif du profil (lose_fat, gain_muscle…) : découpages conseillés marqués. */
    userGoal: null as string | null,

    /** « Conseillé pour ton objectif » sur les 2 découpages les mieux adaptés, sinon ''. */
    splitBadge(type: string): string {
      const rank = splitRankForGoal(type as Parameters<typeof splitRankForGoal>[0], this.userGoal);
      return rank >= 0 && rank <= 1 ? 'Conseillé pour ton objectif' : '';
    },

    availableSplits: [
      {
        type: 'ppl',
        name: 'Poussée\u00a0/ Tirage\u00a0/ Jambes',
        description: 'Optimal hypertrophie',
        daysPerWeek: 6,
        goal: 'hypertrophie',
      },
      {
        type: 'upper_lower',
        name: 'Haut / Bas',
        description: 'Force + masse',
        daysPerWeek: 4,
        goal: 'force',
      },
      {
        type: 'full_body',
        name: 'Tout le corps',
        description: 'Fréquence maximale',
        daysPerWeek: 3,
        goal: 'débutant',
      },
      {
        type: 'bro_split',
        name: 'Un muscle par jour',
        description: 'Chacun à fond, une fois par semaine',
        daysPerWeek: 5,
        goal: 'isolation',
      },
    ] as SplitOption[],

    get todayFocus(): ProgramDay | null {
      if (!this.activeProgram) return null;
      // La semaine s'adapte : la séance du jour est celle du planning (déplacée ou non).
      if (this.planToday !== undefined) {
        const name = this.planToday?.name;
        return this.activeProgram.schedule.find((d) => !d.restDay && d.focus === name) ?? null;
      }
      const day = new Date().getDay();
      return this.activeProgram.schedule.find((d) => d.dayOfWeek === day) ?? null;
    },
    /** Jour de repos : la séance montrée est la prochaine, rien à cocher aujourd'hui. */
    get later(): boolean {
      return !!this.planToday?.when;
    },
    get todayKicker(): string {
      return this.later ? `Prochaine séance : ${this.planToday!.when}` : "Aujourd'hui";
    },
    get startLabel(): string {
      return this.later ? 'Démarrer cette séance' : 'Démarrer la séance du jour';
    },

    get weekDays() {
      const days = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
      const today = new Date().getDay();
      return Array.from({ length: 7 }, (_, i) => {
        const pd = this.activeProgram?.schedule.find((d) => d.dayOfWeek === i);
        return {
          short: days[i],
          isToday: i === today,
          rest: pd?.restDay ?? true,
          focus: pd?.focus ?? '—',
          done: this.completedDayIds.includes(i),
        };
      });
    },

    get todayExercises(): TodoExercise[] {
      return this.todayLines.map((e) => ({
        ...e,
        done: !this.later && (this.todoStatus[e.id] ?? false),
      }));
    },

    /** « 6 exercices, 18 séries » */
    get todayDetail(): string {
      const sets = this.todayLines.reduce((n, e) => n + e.sets, 0);
      return `${plural(this.todayLines.length, 'exercice')}, ${plural(sets, 'série')}`;
    },
    get todayNote(): string {
      if (this.todayMissing) return `À compléter : ${this.todayMissing}.`;
      return new Set(this.todayLines.map((e) => e.tag.text)).size > 1
        ? 'Pour chaque muscle : un exercice en étirement, un en contraction.'
        : '';
    },
    /** Corps à côté du nom de la séance : ce qu'elle va travailler. */
    paintFocus(box: HTMLElement): void {
      const lines = this.todayLines.map((e) => ({ exerciseId: e.id, sets: e.sets }));
      const exercises = sessions?.exercises;
      if (!lines.length || !exercises) return;
      // Fichier absent, ou page quittée pendant son chargement : la séance se lit sans l'image.
      import('../components/body-figure').then(
        (m) => m.showSession(box, lines, exercises),
        () => undefined,
      );
    },

    /** Noms des séances du programme. */
    get sessionNames(): string[] {
      return (this.activeProgram?.schedule ?? []).flatMap((d) => (d.restDay ? [] : [d.focus]));
    },

    get totalTrainingDays(): number {
      if (this.planWeek) return this.planWeek.total;
      return this.activeProgram?.schedule.filter((d) => !d.restDay).length ?? 0;
    },

    get completedTrainingDays(): number {
      if (this.planWeek) return this.planWeek.doneCount;
      return this.completedDayIds.filter((d) => {
        const pd = this.activeProgram?.schedule.find((s) => s.dayOfWeek === d);
        return pd && !pd.restDay;
      }).length;
    },

    get weekProgressPct(): number {
      if (this.totalTrainingDays === 0) return 0;
      return Math.round((this.completedTrainingDays / this.totalTrainingDays) * 100);
    },

    /** Anneau de la semaine (style CSP « --p: N »). */
    get weekRingStyle(): string {
      return `--p: ${this.weekProgressPct}`;
    },

    onPlanToday(e: CustomEvent<PlanTodayDetail | null>): void {
      planned();
      const d = e.detail;
      if (!d || d.program !== '/program') return;
      this.planToday = d.session;
      this.planWeek = { doneCount: d.doneCount, total: d.total };
      this._showSessions();
    },

    /**
     * (Re)crée le planning : au chargement, puis après un changement de programme. Finie quand il
     * s'est annoncé : sans lui, « 0 / 4 séances » s'affichait un instant.
     */
    async _showWeekPlan(): Promise<void> {
      try {
        this.weekPlanReady = false;
        this.planToday = undefined;
        this.planWeek = null;
        await loadWeekPlan();
        await new Promise<void>((done) => {
          planned = done;
          this.weekPlanReady = true;
        });
      } catch (err) {
        console.warn('[program] planning indisponible :', err);
      }
    },

    /** Relit exercices et modèles, puis montre la séance du jour. */
    async _readSessions(): Promise<void> {
      try {
        sessions = await loadSplitSessions((await getDeps()).storage);
        this._showSessions();
      } catch (err) {
        console.warn('[program] séances illisibles :', err);
      }
    },

    _showSessions(): void {
      if (!sessions) return;
      const { exercises, templates, compose } = sessions;
      const day = this.todayFocus;
      const session =
        day && !day.restDay ? (templateFor(day.focus, templates) ?? compose(day.focus)) : null;
      this.todayId = session?.id ?? '';
      const lines = session?.exercises ?? [];
      this.todayMissing = missingTensions(lines, exercises);
      this.todayLines = lines.flatMap((line) => {
        const ex = exercises.find((e) => e.id === line.exerciseId);
        if (!ex) return [];
        const { id, name } = ex;
        return [{ id, name, sets: line.sets, goal: lineGoal(line, ex), tag: tensionTag(ex) }];
      });
      const wanted = toPrepare(this.sessionNames, templates);
      this.mismatched = wanted.filter((w) => w.old).length;
      this.missing = wanted.length - this.mismatched;
    },

    async init(): Promise<void> {
      try {
        const deps = await getDeps();
        const [stored, catalog, completed, todo, profile] = await Promise.all([
          deps.storage.get<ActiveProgram>(STORAGE_KEYS.PROGRAM_ACTIVE),
          deps.storage.get(STORAGE_KEYS.ACTIVE_PROGRAM),
          deps.storage.get<number[]>(STORAGE_KEYS.PROGRAM_COMPLETED_DAYS(this.weekKey())),
          deps.storage.get<Record<string, boolean>>(
            STORAGE_KEYS.PROGRAM_TODO_STATUS(this.todayKey()),
          ),
          deps.storage.get<{ goal?: string }>(STORAGE_KEYS.USER_PROFILE).catch(() => null),
        ]);
        this.userGoal = profile?.goal ?? null;
        if (stored) this.activeProgram = withFrenchNames(stored);
        if (completed) this.completedDayIds = completed;
        if (todo) this.todoStatus = todo;
        await Promise.all([
          (stored || catalog) && this._showWeekPlan(),
          stored && this._readSessions(),
        ]);
      } catch (err) {
        console.error('[program] init failed:', err);
      }
      this.ready = true;
    },

    async generateTemplates(): Promise<void> {
      if (this.generating) return;
      this.generating = true;
      try {
        const made = await prepareSplit((await getDeps()).storage, this.sessionNames);
        await this._readSessions();
        notify('success', plural(made.length, 'modèle prêt', 'modèles prêts') + ' ✓');
      } catch (err) {
        console.error('[program] generateTemplates failed:', err);
        notify('error', 'Échec de la création des modèles. Réessaie.');
      } finally {
        this.generating = false;
      }
    },

    weekKey(): string {
      // Clé basée sur le lundi de la semaine ISO — toute la semaine (lun→dim)
      // partage la même clé, peu importe le jour du mois.
      const d = new Date();
      const day = d.getDay(); // 0=dim, 1=lun, ..., 6=sam
      const monday = new Date(d);
      monday.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
      const y = monday.getFullYear();
      const m = String(monday.getMonth() + 1).padStart(2, '0');
      const dd = String(monday.getDate()).padStart(2, '0');
      return `${y}-W${m}-${dd}`;
    },

    todayKey(): string {
      const d = new Date();
      // FIX C2: getMonth() retourne 0-11, on ajoute 1 et on zero-pad
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${d.getFullYear()}-${m}-${day}`;
    },

    async selectSplit(type: ActiveProgram['splitType']): Promise<void> {
      const def = PRESET_SPLITS[type];
      const prog: ActiveProgram = {
        id: crypto.randomUUID(),
        ...def,
        splitType: type, // narrow to ActiveProgram['splitType'] (excludes 'custom')
        createdAt: new Date().toISOString(),
        active: true,
      };
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEYS.PROGRAM_ACTIVE, prog);
        this.activeProgram = prog;
        void this._showWeekPlan();
        notify('success', 'Programme activé ✓');
        await this._readSessions();
      } catch (err) {
        console.error('[program] selectSplit failed:', err);
        notify('error', 'Échec activation du programme. Réessaie.');
      }
    },

    /** Un programme publié choisi depuis reste suivi : son planning reste montré. */
    async stop(): Promise<void> {
      if (!(await stopProgram('/program', this))) return;
      this.activeProgram = null;
      await this._showWeekPlan();
      this._showSessions();
    },

    async toggleExercise(exId: string): Promise<void> {
      try {
        const deps = await getDeps();
        this.todoStatus = { ...this.todoStatus, [exId]: !(this.todoStatus[exId] ?? false) };
        await deps.storage.set(STORAGE_KEYS.PROGRAM_TODO_STATUS(this.todayKey()), this.todoStatus);

        const exs = this.todayExercises;
        if (exs.length > 0 && exs.every((e) => this.todoStatus[e.id])) {
          const today = new Date().getDay();
          if (!this.completedDayIds.includes(today)) {
            this.completedDayIds = [...this.completedDayIds, today];
            await deps.storage.set(
              STORAGE_KEYS.PROGRAM_COMPLETED_DAYS(this.weekKey()),
              this.completedDayIds,
            );
            notify('success', 'Séance du jour faite ✓');
          }
        }
      } catch (err) {
        console.error('[program] toggleExercise failed:', err);
      }
    },

    /** Modèle de la séance du jour, créé s'il manque ; null : repos, ou séance inconnue. */
    async _todayTemplate(): Promise<WorkoutTemplate | null> {
      const day = this.todayFocus;
      if (!day || day.restDay) return null;
      const { storage } = await getDeps();
      const found = templateFor(day.focus, await loadTemplates(storage));
      return found ?? (await prepareSplit(storage, [day.focus]))[0] ?? null;
    },

    /** Objectifs (séries, reps, poids, RPE) de la séance du jour : éditeur du modèle. */
    async editTodayTargets(): Promise<void> {
      try {
        const match = await this._todayTemplate();
        if (match) openTemplateEditor(match.id);
        else notify('info', 'Crée d’abord les modèles du programme pour régler leurs objectifs.');
      } catch {
        notify('error', 'Modèle du jour introuvable. Réessaie.');
      }
    },

    /** Démarre la séance affichée : Séances la reçoit, et crée son modèle s'il manque. */
    startTodaySession(): void {
      try {
        if (this.todayId) sessionStorage.setItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE, this.todayId);
      } catch {
        /* sessionStorage indisponible (navigation privée) : la séance se choisit dans Séances */
      }
      navigate('/seances');
    },
  };
}
