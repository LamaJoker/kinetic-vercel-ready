import { plural } from '../lib/plural';
import { STORAGE_KEYS, PRESET_SPLITS, splitRankForGoal } from '@kinetic/core';
import { getDeps } from '../deps';
import { navigate } from '../router';
import { loadWeekPlan } from '../lib/lazy-component';
import type { PlanTodayDetail } from '../components/week-plan';
import { notify } from '../lib/notify';
import { openTemplateEditor } from '../lib/training/template-editor-nav';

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
  targetReps: number;
  targetRpe: number;
  done: boolean;
}

interface ExerciseRecord {
  id: string;
  muscles?: string[];
}

interface TrainingTemplate {
  id: string;
  name: string;
  createdAt: string;
  exercises: Array<{
    exerciseId: string;
    sets: number;
    targetReps: number;
    targetRpe: number;
  }>;
}

// PRESET_SPLITS imported from @kinetic/core — single source of truth

const FALLBACK_EXERCISES: Record<string, TodoExercise[]> = {
  push: [
    { id: 'pp1', name: 'Développé couché', sets: 4, targetReps: 8, targetRpe: 8, done: false },
    { id: 'pp2', name: 'Développé incliné', sets: 3, targetReps: 10, targetRpe: 8, done: false },
    { id: 'pp3', name: 'Élévations latérales', sets: 3, targetReps: 15, targetRpe: 8, done: false },
    { id: 'pp4', name: 'Extensions triceps', sets: 3, targetReps: 12, targetRpe: 8, done: false },
  ],
  pull: [
    { id: 'pl1', name: 'Tractions', sets: 4, targetReps: 8, targetRpe: 8, done: false },
    { id: 'pl2', name: 'Rowing barre', sets: 4, targetReps: 8, targetRpe: 8, done: false },
    { id: 'pl3', name: 'Curl biceps', sets: 3, targetReps: 12, targetRpe: 8, done: false },
  ],
  jambes: [
    { id: 'j1', name: 'Squat', sets: 4, targetReps: 6, targetRpe: 8, done: false },
    { id: 'j2', name: 'Leg press', sets: 3, targetReps: 12, targetRpe: 8, done: false },
    {
      id: 'j3',
      name: 'Soulevé de terre roumain',
      sets: 3,
      targetReps: 10,
      targetRpe: 8,
      done: false,
    },
    { id: 'j4', name: 'Mollets assis', sets: 4, targetReps: 15, targetRpe: 8, done: false },
  ],
  'full body': [
    { id: 'fb1', name: 'Squat', sets: 3, targetReps: 8, targetRpe: 7, done: false },
    { id: 'fb2', name: 'Développé couché', sets: 3, targetReps: 8, targetRpe: 7, done: false },
    { id: 'fb3', name: 'Soulevé de terre', sets: 3, targetReps: 6, targetRpe: 8, done: false },
    { id: 'fb4', name: 'Tractions', sets: 3, targetReps: 8, targetRpe: 8, done: false },
  ],
};

const MUSCLE_TO_EXERCISE_IDS: Record<string, string[]> = {
  pectoraux: ['bench_press', 'incline_bench', 'dips', 'cable_fly'],
  épaules: ['shoulder_press', 'lateral_raise', 'front_raise'],
  triceps: ['triceps_pushdown', 'skull_crusher', 'close_grip'],
  dos: ['pull_ups', 'barbell_row', 'lat_pulldown', 'seated_row'],
  biceps: ['barbell_curl', 'hammer_curl', 'preacher_curl'],
  quadriceps: ['squat', 'leg_press', 'leg_extension', 'hack_squat'],
  ischio: ['romanian_deadlift', 'leg_curl', 'good_morning'],
  fessiers: ['hip_thrust', 'bulgarian_split_squat'],
  mollets: ['standing_calf_raise', 'seated_calf_raise'],
  'corps entier': ['squat', 'bench_press', 'barbell_row', 'overhead_press'],
};

export function program() {
  return {
    activeProgram: null as ActiveProgram | null,
    completedDayIds: [] as number[],
    todoStatus: {} as Record<string, boolean>,
    generating: false,
    generatedCount: 0,
    /** Planning de la semaine qui s'adapte (components/week-plan.ts, à la demande). */
    weekPlanReady: false,
    /** Séance prévue aujourd'hui selon le planning (undefined : pas encore connu). */
    planTodayName: undefined as string | null | undefined,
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
        name: 'Push / Pull / Legs',
        description: 'Optimal hypertrophie, 6j/sem',
        daysPerWeek: 6,
        goal: 'hypertrophie',
      },
      {
        type: 'upper_lower',
        name: 'Haut / Bas',
        description: 'Force + masse, 4j/sem',
        daysPerWeek: 4,
        goal: 'force',
      },
      {
        type: 'full_body',
        name: 'Full Body',
        description: 'Fréquence maximale, 3j/sem',
        daysPerWeek: 3,
        goal: 'débutant',
      },
      {
        type: 'bro_split',
        name: 'Bro Split',
        description: '1 muscle / jour, 5j/sem',
        daysPerWeek: 5,
        goal: 'isolation',
      },
    ] as SplitOption[],

    get todayFocus(): ProgramDay | null {
      if (!this.activeProgram) return null;
      // La semaine s'adapte : la séance du jour est celle du planning (déplacée ou non).
      if (this.planTodayName !== undefined) {
        const name = this.planTodayName;
        return this.activeProgram.schedule.find((d) => !d.restDay && d.focus === name) ?? null;
      }
      const day = new Date().getDay();
      return this.activeProgram.schedule.find((d) => d.dayOfWeek === day) ?? null;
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
      const focus = this.todayFocus;
      if (!focus || focus.restDay) return [];
      return this.getExercisesForFocus(focus.focus);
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

    onPlanToday(e: CustomEvent<PlanTodayDetail>): void {
      const d = e.detail;
      if (!d || d.program !== '/program') return;
      this.planTodayName = d.name;
      this.planWeek = { doneCount: d.doneCount, total: d.total };
    },

    /** (Re)crée le planning : au chargement, puis après un changement de programme. */
    async _showWeekPlan(): Promise<void> {
      try {
        this.weekPlanReady = false;
        this.planTodayName = undefined;
        this.planWeek = null;
        await loadWeekPlan();
        requestAnimationFrame(() => {
          this.weekPlanReady = true;
        });
      } catch (err) {
        console.warn('[program] planning indisponible :', err);
      }
    },

    getExercisesForFocus(focus: string): TodoExercise[] {
      const focusLower = focus.toLowerCase();
      for (const [key, exs] of Object.entries(FALLBACK_EXERCISES)) {
        if (focusLower.includes(key)) {
          return exs.map((e) => ({ ...e, done: this.todoStatus[e.id] ?? false }));
        }
      }
      return [];
    },

    async init(): Promise<void> {
      try {
        const deps = await getDeps();
        // Lectures parallèles : 4 round-trips IDB → 1 batch
        const [stored, completed, todo, genCount, profile] = await Promise.all([
          deps.storage.get<ActiveProgram>(STORAGE_KEYS.PROGRAM_ACTIVE),
          deps.storage.get<number[]>(STORAGE_KEYS.PROGRAM_COMPLETED_DAYS(this.weekKey())),
          deps.storage.get<Record<string, boolean>>(
            STORAGE_KEYS.PROGRAM_TODO_STATUS(this.todayKey()),
          ),
          deps.storage.get<number>(STORAGE_KEYS.PROGRAM_GENERATED_COUNT),
          deps.storage.get<{ goal?: string }>(STORAGE_KEYS.USER_PROFILE).catch(() => null),
        ]);
        this.userGoal = profile?.goal ?? null;
        if (stored) this.activeProgram = stored;
        if (completed) this.completedDayIds = completed;
        if (todo) this.todoStatus = todo;
        if (typeof genCount === 'number') this.generatedCount = genCount;
        const catalog = await deps.storage.get(STORAGE_KEYS.ACTIVE_PROGRAM);
        if (stored || catalog) void this._showWeekPlan();
      } catch (err) {
        console.error('[program] init failed:', err);
      }
    },

    async generateTemplates(): Promise<void> {
      if (!this.activeProgram || this.generating) return;
      this.generating = true;
      try {
        const deps = await getDeps();
        const exercises =
          (await deps.storage.get<ExerciseRecord[]>(STORAGE_KEYS.TRAINING_EXERCISES)) ?? [];
        const existingTemplates =
          (await deps.storage.get<TrainingTemplate[]>(STORAGE_KEYS.TRAINING_TEMPLATES)) ?? [];

        const allExIds = exercises.map((e) => e.id);
        const newTemplates: TrainingTemplate[] = [];

        for (const day of this.activeProgram.schedule) {
          if (day.restDay) continue;
          if (existingTemplates.some((t) => t.name === day.focus)) continue;

          const exIds = new Set<string>();
          for (const muscle of day.muscleGroups) {
            const candidates = MUSCLE_TO_EXERCISE_IDS[muscle.toLowerCase()] ?? [];
            for (const c of candidates) {
              if (allExIds.includes(c)) exIds.add(c);
            }
            if (exIds.size === 0) {
              const keyword = muscle.toLowerCase();
              exercises
                .filter((e) => e.muscles?.some((m) => m.toLowerCase().includes(keyword)))
                .slice(0, 4)
                .forEach((e) => exIds.add(e.id));
            }
          }

          if (exIds.size === 0 && exercises.length > 0) {
            exercises.slice(0, 4).forEach((e) => exIds.add(e.id));
          }

          const templateExercises = [...exIds].slice(0, 6).map((id, i) => ({
            exerciseId: id,
            sets: i === 0 ? 4 : 3,
            targetReps: [6, 8, 10, 12][i % 4]!,
            targetRpe: 8,
          }));

          if (templateExercises.length === 0) continue;

          newTemplates.push({
            id: crypto.randomUUID(),
            name: day.focus,
            createdAt: new Date().toISOString(),
            exercises: templateExercises,
          });
        }

        if (newTemplates.length > 0) {
          const merged = [...existingTemplates, ...newTemplates];
          await deps.storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, merged);
          this.generatedCount = newTemplates.length;
          await deps.storage.set(STORAGE_KEYS.PROGRAM_GENERATED_COUNT, this.generatedCount);
          notify('success', plural(newTemplates.length, 'modèle créé', 'modèles créés') + ' ✓');
        } else {
          notify('info', 'Les modèles de ce programme existent déjà');
        }
      } catch (err) {
        console.error('[program] generateTemplates failed:', err);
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
      } catch (err) {
        console.error('[program] selectSplit failed:', err);
        notify('error', 'Échec activation du programme. Réessaie.');
      }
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
            notify('success', 'Séance complète !+50 XP');
          }
        }
      } catch (err) {
        console.error('[program] toggleExercise failed:', err);
      }
    },

    startExercise(_ex: TodoExercise): void {
      navigate('/seances');
    },

    /** Modèle de la séance du jour (même nom que le focus du jour), ou null. */
    async _todayTemplate(): Promise<TrainingTemplate | null> {
      const focus = this.todayFocus;
      if (!focus || focus.restDay) return null;
      const deps = await getDeps();
      const templates =
        (await deps.storage.get<TrainingTemplate[]>(STORAGE_KEYS.TRAINING_TEMPLATES)) ?? [];
      const f = focus.focus.toLowerCase();
      return (
        templates.find((t) => {
          const n = t.name.toLowerCase();
          return n === f || n.includes(f) || f.includes(n);
        }) ?? null
      );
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

    /**
     * Démarre la séance du jour en pré-chargeant le modèle correspondant
     * au focus du jour. Si aucun template n'est encore généré, on redirige
     * simplement vers la page séances en mode libre.
     */
    async startTodaySession(): Promise<void> {
      const focus = this.todayFocus;
      if (!focus || focus.restDay) {
        navigate('/seances');
        return;
      }
      try {
        const match = await this._todayTemplate();
        if (match) {
          // Passe le template ID via sessionStorage — seances.page.ts le récupère dans init().
          // sessionStorage peut throw en mode privé iOS / quota plein → safe wrap.
          try {
            sessionStorage.setItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE, match.id);
          } catch {
            /* on perd le hand-off mais l'utilisateur peut choisir manuellement */
          }
        }
      } catch {
        /* ignore — sessionStorage peut throw en mode privé */
      }
      navigate('/seances');
    },
  };
}
