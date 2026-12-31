import {
  frDate,
  DEFAULT_WATER_GOAL_ML,
  STORAGE_KEYS,
  applyRoutineTaskEdit,
  awardXp,
  completeTask_usecase,
  createTask,
  routineEditChanges,
  routineRegularity,
  routineTaskEdit,
  sanitizeRoutineTaskEdits,
  syncDailyLog,
  undoTask_usecase,
  frNumber,
  localIsoDay,
  waterTaskTitle,
} from '@kinetic/core';
import type { RoutineRegularity, RoutineTaskEdit, Task } from '@kinetic/core';
import { getDeps } from '../deps';
import { cleanUserText, decodeLegacyEntities } from '../lib/security';
import { syncWidget } from '../lib/widget';
import { syncRoutineReminder } from '../lib/reminders';
import { readHealthToday, SLEEP_GOAL_MIN, STEPS_GOAL } from '../lib/health';
import { healthShortcutsAvailable } from '../lib/health-shortcut-gate';
import { deviceHealthDue, garminKeySet } from '../lib/device-health-gate';
import { hapticSuccess } from '../lib/haptics';
import { announceLevelUp, celebrate, highestLevelUp, routineCelebration } from '../lib/celebration';
import { notify } from '../lib/notify';
import { readWaterGoal } from '../lib/water-goal';

const PRIORITY_LABEL = { high: 'haute', med: 'moyenne', low: 'faible' } as const;
const STEPS_TASK = 'evening-walk';
const SLEEP_TASK = 'sleep-routine';
const WATER_TASK = 'hydration';

function formatSleep(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`;
}

interface DefaultTaskSpec {
  id: string;
  title: string;
  icon: string;
  xp: number;
  priority: 'high' | 'med' | 'low';
  /** If set, the task only appears every N days (not daily). */
  intervalDays?: number;
}

/**
 * Routine de récupération : ce qui fait progresser entre deux séances.
 * Les ids historiques (morning-stretch, sleep-routine, hydration, evening-walk,
 * journaling) sont conservés pour garder l'historique des jours passés.
 */
const DEFAULT_TASKS_SPEC: DefaultTaskSpec[] = [
  { id: 'sleep-routine', title: 'Dormir 7 h ou plus', icon: '', xp: 50, priority: 'high' as const },
  {
    id: 'protein-target',
    title: 'Atteindre ton objectif de protéines',
    icon: '',
    xp: 50,
    priority: 'high' as const,
  },
  {
    id: 'morning-stretch',
    title: 'Mobilité 10 minutes',
    icon: '',
    xp: 40,
    priority: 'med' as const,
  },
  {
    id: WATER_TASK,
    title: waterTaskTitle(DEFAULT_WATER_GOAL_ML), // montrée avec l'objectif de la personne (_spec)
    icon: '',
    xp: 40,
    priority: 'med' as const,
  },
  { id: 'evening-walk', title: 'Marcher 8 000 pas', icon: '', xp: 40, priority: 'med' as const },
  {
    id: 'journaling',
    title: 'Noter ton énergie et tes courbatures',
    icon: '',
    xp: 30,
    priority: 'low' as const,
  },
  {
    id: 'screen-off',
    title: "Pas d'écran 30 min avant de dormir",
    icon: '',
    xp: 30,
    priority: 'low' as const,
  },
];

export interface CustomTaskSpec {
  id: string;
  title: string;
  icon: string;
  xp: number;
  priority: 'high' | 'med' | 'low';
  /** Dernière modification (ISO) : départage deux appareils lors de la synchro. */
  updatedAt?: string;
}

/**
 * Tâches par défaut cochées automatiquement : leur titre décrit le déclencheur, il reste
 * fixe (icône, XP et priorité se modifient). Texte montré dans la fiche de modification.
 */
export const AUTO_TASK_HINTS: Readonly<Record<string, string>> = {
  'sleep-routine': 'Cochée toute seule quand ta nuit atteint 7 h (montre ou forme du jour).',
  'protein-target':
    'Cochée toute seule quand ton journal du jour atteint ton objectif de protéines.',
  'evening-walk': 'Cochée toute seule à 8 000 pas (Santé, Health Connect ou Garmin).',
  hydration: 'Cochée toute seule quand ton objectif d’eau du jour est atteint.',
  journaling: 'Cochée toute seule quand tu notes ta forme du jour.',
  'morning-stretch': 'Cochée toute seule dès 8 minutes de mobilité dans la journée.',
};

/** Ligne de régularité (historique) : tâche, jours cochés, part des jours. */
export interface RegularityRow extends RoutineRegularity {
  title: string;
  label: string;
  barStyle: string;
}

export interface HistoryDay {
  date: string;
  label: string;
  doneIds: string[];
  tasks: { id: string; title: string; icon: string }[];
}

const KEY_CUSTOM_TASKS = STORAGE_KEYS.VITALITE_CUSTOM_TASKS;
const KEY_HIDDEN_TASKS = STORAGE_KEYS.VITALITE_HIDDEN_TASKS;
const KEY_INTERVAL_LAST_DONE = STORAGE_KEYS.VITALITE_INTERVAL_LAST_DONE;
const KEY_TASK_EDITS = STORAGE_KEYS.VITALITE_TASK_EDITS;

/**
 * Cochée automatiquement, sauf renommée : « protéines » l'est depuis la 10.23 seulement, et le
 * titre choisi avant peut vouloir dire autre chose. Il est gardé, elle se coche à la main.
 */
function isAuto(id: string, edits: Record<string, RoutineTaskEdit>): boolean {
  return id in AUTO_TASK_HINTS && !edits[id]?.title;
}

function daysBetween(isoA: string, isoB: string): number {
  return Math.floor(
    Math.abs(new Date(isoB).getTime() - new Date(isoA).getTime()) / (1000 * 60 * 60 * 24),
  );
}

/** Module Santé (raccourci iPhone, tâches décochées à la main), chargé à la demande. */
const healthShortcut = () => import('../lib/health-shortcut');

function dateIso(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return localIsoDay(d);
}

function dateLabel(iso: string): string {
  try {
    return frDate(new Date(`${iso}T12:00`), { weekday: 'short', day: 'numeric', month: 'short' });
  } catch {
    return iso;
  }
}

function buildTasks(specs: ReadonlyArray<DefaultTaskSpec | CustomTaskSpec>): Task[] {
  const today = localIsoDay();
  return specs.map((spec) =>
    createTask({
      id: spec.id,
      title: spec.title,
      icon: spec.icon,
      xp: spec.xp,
      priority: spec.priority,
      type: 'recurring',
      createdAt: today,
    }),
  );
}

type Storage = Awaited<ReturnType<typeof getDeps>>['storage'];

/*
 * Listes relues juste avant d'être modifiées. Celles du store restent vides quand la lecture
 * de départ échoue ou dépasse 3 s (voir init) : les réécrire effacerait les tâches de la
 * personne. Une lecture impossible ici rejette, et rien n'est écrit.
 */
async function storedSpecs(storage: Storage): Promise<CustomTaskSpec[]> {
  const list = await storage.get<CustomTaskSpec[]>(KEY_CUSTOM_TASKS);
  // Titres d'avant v9.37.1 encodés en entités HTML (« &amp; ») : décodés à la lecture.
  return (list ?? []).map((spec) => ({ ...spec, title: decodeLegacyEntities(spec.title) }));
}
async function storedHidden(storage: Storage): Promise<string[]> {
  return (await storage.get<string[]>(KEY_HIDDEN_TASKS)) ?? [];
}
async function storedEdits(storage: Storage): Promise<ReturnType<typeof sanitizeRoutineTaskEdits>> {
  return sanitizeRoutineTaskEdits(await storage.get<unknown>(KEY_TASK_EDITS));
}

export function vitaliteStore() {
  return {
    tasks: [] as Task[],
    customSpecs: [] as CustomTaskSpec[],
    loading: true,
    healthSteps: null as number | null,
    healthSleep: null as number | null,
    /** Objectif d'eau de la personne (ml), nommé par la tâche et par la page Nutrition. */
    waterMl: DEFAULT_WATER_GOAL_ML,
    _intervalLastDone: {} as Record<string, string>,
    completingId: null as string | null,
    _pendingIds: [] as string[],

    showAddForm: false,
    newTaskTitle: '',
    newTaskIcon: '⭐',
    newTaskXp: 40,
    newTaskPriority: 'med' as 'high' | 'med' | 'low',
    addFormError: '',

    showHistory: false,
    historyDays: [] as HistoryDay[],
    historyLoading: false,
    detailDay: null as HistoryDay | null,

    // Liste des IDs de tâches par défaut que l'utilisateur a choisi de masquer.
    // Les tâches custom ne sont JAMAIS dans cette liste (elles sont supprimées
    // via deleteCustomTask). Persisté dans IDB sous KEY_HIDDEN_TASKS.
    hiddenIds: [] as string[],
    // Pré-calculé à chaque mutation de hiddenIds. Évite un appel de méthode
    // dans le x-for du panel "Masquées" — Alpine CSP préfère les properties
    // directes plutôt que les invocations dans les expressions de boucle.
    hiddenSpecsList: [] as { id: string; title: string; icon: string; xp: number }[],
    showHidden: false,
    /** Mode « Modifier » (bouton de l'en-tête) : toucher une tâche ouvre sa fiche. */
    editing: false,

    /** Modifications des tâches par défaut (VITALITE_TASK_EDITS). */
    taskEdits: {} as Record<string, RoutineTaskEdit>,
    /** Fiche « Modifier la tâche » : id de la tâche ouverte, ou null. */
    editTaskId: null as string | null,
    editTitle: '',
    editIcon: '',
    editXp: 40,
    editPriority: 'med' as 'high' | 'med' | 'low',
    editError: '',
    /** Régularité de chaque tâche sur la période de l'historique. */
    regularity: [] as RegularityRow[],

    emojiSuggestions: [
      '⭐',
      '🏋️',
      '🧘',
      '🚶',
      '🥗',
      '💧',
      '📚',
      '📝',
      '🎯',
      '🔥',
      '💪',
      '🏃',
      '🧠',
      '😴',
      '🚴',
      '🤸',
      '🥦',
      '🫁',
      '⚡',
      '🎸',
    ],

    /**
     * `withHealth` : false quand le store est relu après une synchro (lib/store-refresh) :
     * la lecture Santé n'y est pas relancée (elle peut écrire, et cette écriture
     * repartirait vers les autres appareils).
     */
    async init(withHealth = true): Promise<void> {
      // Helper: race a storage read against a timeout so a hung IDB connection
      // doesn't block the UI indefinitely. We observed WebKit (mobile-safari)
      // CI sporadically leaving IDB reads pending for >90 s. With this fallback
      // the store renders default tasks after 3 s, keeping the page usable.
      const withTimeout = <T>(p: Promise<T>): Promise<T | null> =>
        Promise.race([
          p.then((v) => v ?? null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
        ]);
      // Nouveau jour, app restée ouverte : la nuit et les pas de la veille ne valent plus.
      if (withHealth) this.healthSteps = this.healthSleep = null;
      try {
        const deps = await getDeps();
        const today = localIsoDay();
        // Lectures en parallèle (l'anneau « Récupération » de l'accueil en dépend).
        const [specs, doneIdsRaw, hiddenIds, intervalLastDone, edits, water] = await Promise.all([
          withTimeout(storedSpecs(deps.storage)),
          withTimeout(deps.storage.get<string[]>(STORAGE_KEYS.VITALITE_DONE(today))),
          withTimeout(deps.storage.get<string[]>(KEY_HIDDEN_TASKS)),
          withTimeout(deps.storage.get<Record<string, string>>(KEY_INTERVAL_LAST_DONE)),
          withTimeout(deps.storage.get<unknown>(KEY_TASK_EDITS)),
          withTimeout(readWaterGoal(deps.storage)),
        ]);
        if (water) this.waterMl = water.ml;
        this.taskEdits = sanitizeRoutineTaskEdits(edits);
        this.customSpecs = specs ?? [];
        const doneIds = doneIdsRaw ?? [];
        this.hiddenIds = hiddenIds ?? [];
        this._intervalLastDone = intervalLastDone ?? {};
        this._recomputeHiddenSpecsList();
        this.tasks = this._visibleTasks(doneIds);
        this._staleHistory(); // nouveau jour ou synchro
      } catch (err) {
        console.error('[vitalite] init failed:', err);
        this.tasks = buildTasks(DEFAULT_TASKS_SPEC);
      } finally {
        this.loading = false;
        this._syncNative();
        if (withHealth) void this.syncHealth();
      }
    },

    /** Historique déjà lu, plus à jour : relu s'il est montré, sinon à la prochaine ouverture. */
    _staleHistory(): void {
      if (this.showHistory) void this.loadHistory();
      else this.historyDays = [];
    },

    /** Tâche par défaut telle que montrée : objectif d'eau de la personne, puis ses modifications
     *  (titre fixe si cochée automatiquement). */
    _spec(spec: DefaultTaskSpec): DefaultTaskSpec {
      const base = spec.id === WATER_TASK ? { ...spec, title: waterTaskTitle(this.waterMl) } : spec;
      return applyRoutineTaskEdit(base, this.taskEdits[spec.id], isAuto(spec.id, this.taskEdits));
    },

    /** « Eau par jour » de la page Nutrition : « 2,75 ». */
    get waterLitres(): string {
      return frNumber(this.waterMl / 1000);
    },

    /** Objectif d'eau changé (réglage, pesée) : la tâche est renommée partout où elle est citée. */
    setWaterGoal(ml: number): void {
      if (ml === this.waterMl) return;
      this.waterMl = ml;
      const spec = DEFAULT_TASKS_SPEC.find((s) => s.id === WATER_TASK)!;
      this._replaceTask(WATER_TASK, this._spec(spec));
      this._recomputeHiddenSpecsList();
      this._staleHistory();
    },

    /** Page affichée : l'objectif a pu changer depuis l'ouverture de l'app (pesée, réglage). */
    async readWater(): Promise<void> {
      try {
        this.setWaterGoal((await readWaterGoal((await getDeps()).storage)).ml);
      } catch (err) {
        console.warn('[vitalite] objectif d’eau illisible :', err);
      }
    },

    /** `byUser` : coche faite au doigt (vibration de succès) ; false pour Health Connect. */
    async complete(taskId: string, byUser = true): Promise<void> {
      if (this._pendingIds.includes(taskId)) return;
      const task = this.tasks.find((entry) => entry.id === taskId);
      if (!task || task.done) return;

      this._pendingIds = [...this._pendingIds, taskId];
      this.completingId = taskId;

      try {
        const deps = await getDeps();
        const today = localIsoDay();
        const bonusXp = this._bonusXp(task);
        const result = await completeTask_usecase(
          { storage: deps.storage, clock: deps.clock, notifier: deps.notifier },
          { task, idempotencyKey: `vitalite:${taskId}:${today}`, bonusXp },
        );

        if (!result.ok) {
          if (result.reason === 'already_completed_today' || result.reason === 'already_done') {
            this.tasks = this.tasks.map((entry) =>
              entry.id === taskId
                ? {
                    ...entry,
                    done: true,
                    completedAt: today,
                    completionCount: entry.completionCount + 1,
                  }
                : entry,
            );
          }
          return;
        }

        this.tasks = this.tasks.map((entry) =>
          entry.id === taskId
            ? {
                ...entry,
                done: true,
                completedAt: today,
                completionCount: entry.completionCount + 1,
              }
            : entry,
        );

        if (byUser === true) hapticSuccess(); // tâche cochée
        // Dernière tâche cochée à la main : routine du jour à 100 %.
        if (byUser === true && this.allDone) celebrate(routineCelebration(this.totalCount));

        const doneKey = STORAGE_KEYS.VITALITE_DONE(today);
        const doneIds = (await deps.storage.get<string[]>(doneKey)) ?? [];
        if (!doneIds.includes(taskId)) {
          await deps.storage.set(doneKey, [...doneIds, taskId]);
        }

        const defaultSpec = DEFAULT_TASKS_SPEC.find((s) => s.id === taskId);
        if (defaultSpec?.intervalDays) {
          const saved = await deps.storage.get<Record<string, string>>(KEY_INTERVAL_LAST_DONE);
          const updated = { ...saved, [taskId]: today };
          await deps.storage.set(KEY_INTERVAL_LAST_DONE, updated);
          this._intervalLastDone = updated;
        }

        // Le bonus +20 % peut, à lui seul, faire passer un niveau : il est
        // célébré comme les autres (une seule carte, le plus haut niveau).
        let bonusResult: Awaited<ReturnType<typeof awardXp>> | null = null;
        if (bonusXp > 0) {
          try {
            bonusResult = await awardXp(
              { storage: deps.storage, notifier: deps.notifier },
              {
                amount: bonusXp,
                idempotencyKey: `vitalite:bonus:${taskId}:${today}`,
                silent: true,
              },
            );
          } catch (bonusErr) {
            // Bonus non bloquant : on garde la complétion principale réussie.
            console.warn('[vitalite] bonus XP failed (non-bloquant):', bonusErr);
          }
        }

        await this._refreshXpStore();
        void syncDailyLog({
          storage: deps.storage,
          clock: deps.clock,
          dailyLogSync: deps.dailyLogSync,
        }).catch((err) => console.warn('[vitalite] sync failed:', err));

        announceLevelUp(highestLevelUp([result, bonusResult]));
      } catch (err) {
        console.error('[vitalite] complete failed:', err);
        notify('error', 'Impossible de valider la tâche. Réessaie.');
      } finally {
        this._pendingIds = this._pendingIds.filter((id) => id !== taskId);
        this.completingId = null;
        this._syncNative();
      }
    },

    async undo(taskId: string): Promise<void> {
      if (this._pendingIds.includes(taskId)) return;
      const task = this.tasks.find((entry) => entry.id === taskId);
      if (!task || !task.done) return;

      this._pendingIds = [...this._pendingIds, taskId];
      this.completingId = taskId;

      try {
        const deps = await getDeps();
        const today = localIsoDay();
        const bonusXp = this._bonusXp(task);
        const undoInput = {
          task,
          idempotencyKey: `vitalite:${taskId}:${today}`,
          bonusXp,
          ...(bonusXp > 0 ? { bonusIdempotencyKey: `vitalite:bonus:${taskId}:${today}` } : {}),
        };
        const result = await undoTask_usecase(
          { storage: deps.storage, clock: deps.clock, notifier: deps.notifier },
          undoInput,
        );

        if (!result.ok) {
          notify('error', "Impossible d'annuler. Réessaie.");
          return;
        }
        if (!result.undone) {
          notify('info', "Cette tâche n'était plus validée.");
          return;
        }

        this.tasks = this.tasks.map((entry) =>
          entry.id === taskId
            ? {
                ...entry,
                done: false,
                completedAt: null,
                completionCount: Math.max(0, entry.completionCount - 1),
              }
            : entry,
        );

        // Décochée à la main : Santé ne la recoche plus aujourd'hui (pas d'XP en boucle).
        if (taskId === STEPS_TASK || taskId === SLEEP_TASK)
          await healthShortcut().then(
            (m) => m.rememberAutoOff(today, taskId),
            () => undefined,
          );

        await this._refreshXpStore();
        void syncDailyLog({
          storage: deps.storage,
          clock: deps.clock,
          dailyLogSync: deps.dailyLogSync,
        }).catch((err) => console.warn('[vitalite] sync failed after undo:', err));
      } catch (err) {
        console.error('[vitalite] undo failed:', err);
        notify('error', "Impossible d'annuler. Réessaie.");
      } finally {
        this._pendingIds = this._pendingIds.filter((id) => id !== taskId);
        this.completingId = null;
        this._syncNative();
      }
    },

    closeAddForm(): void {
      this.showAddForm = false;
      this.addFormError = '';
    },

    async addCustomTask(): Promise<void> {
      this.addFormError = '';
      // Texte brut (affiché par x-text) : « Pain & beurre » reste « Pain & beurre ».
      const title = cleanUserText(this.newTaskTitle, 60);
      if (!title) {
        this.addFormError = 'Le titre est requis.';
        return;
      }

      const spec: CustomTaskSpec = {
        id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        icon: this.newTaskIcon || '⭐',
        xp: Math.max(10, Math.min(200, Number(this.newTaskXp) || 40)),
        priority: this.newTaskPriority,
        updatedAt: new Date().toISOString(),
      };

      try {
        const deps = await getDeps();
        const updatedSpecs = [...(await storedSpecs(deps.storage)), spec];
        await deps.storage.set(KEY_CUSTOM_TASKS, updatedSpecs);
        // Mutate in-memory only after storage succeeds to keep state consistent
        this.customSpecs = updatedSpecs;

        const newTask = createTask({
          id: spec.id,
          title: spec.title,
          icon: spec.icon,
          xp: spec.xp,
          priority: spec.priority,
          type: 'recurring',
          createdAt: localIsoDay(),
        });
        this.tasks = [...this.tasks, newTask];
        this._syncNative();

        this.newTaskTitle = '';
        this.newTaskIcon = '⭐';
        this.newTaskXp = 40;
        this.newTaskPriority = 'med';
        this.showAddForm = false;
        notify('success', `Tâche « ${spec.title} » ajoutée`);
      } catch (err) {
        console.error('[vitalite] addCustomTask failed:', err);
        notify('error', "Impossible d'ajouter la tâche.");
      }
    },

    async deleteCustomTask(id: string): Promise<void> {
      if (this._pendingIds.includes(id)) return;
      this._pendingIds = [...this._pendingIds, id];
      try {
        const deps = await getDeps();
        const updatedSpecs = (await storedSpecs(deps.storage)).filter((entry) => entry.id !== id);
        await deps.storage.set(KEY_CUSTOM_TASKS, updatedSpecs);
        // Mutate in-memory only after storage succeeds
        this.customSpecs = updatedSpecs;
        this.tasks = this.tasks.filter((entry) => entry.id !== id);
        this._syncNative();
        notify('info', 'Tâche supprimée');
      } catch (err) {
        console.error('[vitalite] deleteCustomTask failed:', err);
        notify('error', 'Impossible de supprimer la tâche.');
      } finally {
        this._pendingIds = this._pendingIds.filter((pendingId) => pendingId !== id);
      }
    },

    /** Tâches du jour : défauts modifiés puis tâches perso, sans les masquées ni celles à
     *  intervalle pas encore dues ; cochées d'après les ids faits aujourd'hui. */
    _visibleTasks(doneIds: readonly string[]): Task[] {
      const today = localIsoDay();
      return buildTasks([...DEFAULT_TASKS_SPEC.map((s) => this._spec(s)), ...this.customSpecs])
        .filter((task) => {
          if (this.hiddenIds.includes(task.id)) return false;
          const spec = DEFAULT_TASKS_SPEC.find((s) => s.id === task.id);
          if (spec?.intervalDays) {
            const lastDone = this._intervalLastDone[task.id];
            return !lastDone || daysBetween(lastDone, today) >= spec.intervalDays;
          }
          return true;
        })
        .map((task) =>
          doneIds.includes(task.id)
            ? { ...task, done: true, completedAt: today, completionCount: 1 }
            : task,
        );
    },

    /** Toucher une tâche : en mode Modifier, ouvre sa fiche ; sinon la coche. */
    tapTask(task: Task): void {
      if (this.editing) {
        this.openEdit(task.id);
        return;
      }
      if (!task.done) void this.complete(task.id);
    },

    /** Ligne désactivée : en mode Modifier, jamais (la fiche s'ouvre) ; sinon une fois cochée. */
    tapDisabled(task: Task): boolean {
      if (this.editing) return false;
      return task.done || this.isLocked(task.id);
    },

    openEdit(id: string): void {
      const task = this.tasks.find((entry) => entry.id === id);
      if (!task) return;
      this.editTaskId = id;
      this.editTitle = task.title;
      this.editIcon = task.icon;
      this.editXp = task.xp;
      this.editPriority = task.priority;
      this.editError = '';
    },

    closeEdit(): void {
      this.editTaskId = null;
      this.editError = '';
    },

    /** Tâche cochée automatiquement : titre fixe (voir AUTO_TASK_HINTS). */
    get editAutoHint(): string {
      const id = this.editTaskId ?? '';
      return isAuto(id, this.taskEdits) ? AUTO_TASK_HINTS[id]! : '';
    },

    get editIsCustom(): boolean {
      return !!this.editTaskId && this.isCustom(this.editTaskId);
    },

    /** Tâche par défaut déjà modifiée : « Revenir à la tâche d'origine » proposé. */
    get editCanReset(): boolean {
      return (
        !!this.editTaskId &&
        !this.editIsCustom &&
        routineEditChanges(this.taskEdits[this.editTaskId])
      );
    },

    get editRemoveLabel(): string {
      return this.editIsCustom ? 'Supprimer la tâche' : 'Retirer de ma routine';
    },

    /** Remplace la tâche affichée par ses nouveaux champs (état coché conservé). */
    _replaceTask(id: string, fields: Pick<Task, 'title' | 'icon' | 'xp' | 'priority'>): void {
      this.tasks = this.tasks.map((entry) => (entry.id === id ? { ...entry, ...fields } : entry));
    },

    async saveEdit(): Promise<void> {
      const id = this.editTaskId;
      if (!id) return;
      this.editError = '';
      const locked = isAuto(id, this.taskEdits);
      // Texte brut (affiché par x-text), comme à l'ajout.
      const title = locked ? '' : cleanUserText(this.editTitle, 60);
      if (!locked && !title) {
        this.editError = 'Le titre est requis.';
        return;
      }
      const xp = Math.max(10, Math.min(200, Math.round(Number(this.editXp) || 40)));
      const icon = (this.editIcon ?? '').trim().slice(0, 4);
      const priority = this.editPriority;
      const now = new Date().toISOString();
      try {
        const deps = await getDeps();
        if (this.isCustom(id)) {
          const updatedSpecs = (await storedSpecs(deps.storage)).map((spec) =>
            spec.id === id ? { ...spec, title, icon, xp, priority, updatedAt: now } : spec,
          );
          await deps.storage.set(KEY_CUSTOM_TASKS, updatedSpecs);
          this.customSpecs = updatedSpecs;
          this._replaceTask(id, { title, icon, xp, priority });
        } else {
          const base = DEFAULT_TASKS_SPEC.find((spec) => spec.id === id);
          if (!base) return;
          const edit = routineTaskEdit(base, { title, icon, xp, priority }, now, locked);
          const updated = { ...(await storedEdits(deps.storage)), [id]: edit };
          await deps.storage.set(KEY_TASK_EDITS, updated);
          this.taskEdits = updated;
          this._replaceTask(id, this._spec(base));
        }
        this._syncNative();
        this.editTaskId = null;
        notify('success', 'Tâche modifiée');
      } catch (err) {
        console.error('[vitalite] saveEdit failed:', err);
        notify('error', 'Impossible de modifier la tâche.');
      }
    },

    /** Tâche par défaut : retire la modification (surcouche vide, gagne aussi en synchro). */
    async resetEdit(): Promise<void> {
      const id = this.editTaskId;
      const base = DEFAULT_TASKS_SPEC.find((spec) => spec.id === id);
      if (!id || !base) return;
      try {
        const deps = await getDeps();
        const updated = {
          ...(await storedEdits(deps.storage)),
          [id]: { at: new Date().toISOString() },
        };
        await deps.storage.set(KEY_TASK_EDITS, updated);
        this.taskEdits = updated;
        this._replaceTask(id, this._spec(base));
        this.editTaskId = null;
        notify('info', 'Tâche d’origine rétablie');
      } catch (err) {
        console.error('[vitalite] resetEdit failed:', err);
        notify('error', 'Impossible de rétablir la tâche.');
      }
    },

    /** Depuis la fiche : supprime une tâche perso (confirmée) ou retire une tâche par défaut
     *  (réversible : « Tâches masquées »). */
    async removeFromEdit(): Promise<void> {
      const id = this.editTaskId;
      if (!id) return;
      if (this.isCustom(id)) {
        const title = this.tasks.find((entry) => entry.id === id)?.title ?? 'cette tâche';
        if (!window.confirm(`Supprimer « ${title} » ? Son historique reste, la tâche disparaît.`))
          return;
        this.editTaskId = null;
        await this.deleteCustomTask(id);
        return;
      }
      this.editTaskId = null;
      await this.hideTask(id);
    },

    /** Titre de l'historique : « 30 derniers jours » (selon le niveau), avant chargement « Historique ». */
    get historyTitle(): string {
      const n = this.historyDays.length;
      return n > 0 ? `${n} derniers jours` : 'Historique';
    },

    /** Régularité des tâches affichées sur la période chargée (historique). */
    _computeRegularity(taskMap: Map<string, { title: string }>): void {
      const ids = this.tasks.map((task) => task.id);
      this.regularity = routineRegularity(this.historyDays, ids).map((r) => ({
        ...r,
        title: taskMap.get(r.id)?.title ?? r.id,
        label: `${r.done} / ${r.days} j`,
        barStyle: `width: ${r.pct}%`,
      }));
    },

    isCustom(id: string): boolean {
      return this.customSpecs.some((entry) => entry.id === id);
    },

    /**
     * Glisser une tâche vers la gauche : « Supprimer » (tâche personnalisée),
     * « Masquer » (tâche par défaut non faite, réversible) ou '' (geste désactivé).
     * Mêmes règles que les boutons du mode édition.
     */
    swipeLeftLabel(task: { id: string; done: boolean }): string {
      if (this.isLocked(task.id)) return '';
      if (this.isCustom(task.id)) return 'Supprimer';
      return task.done ? '' : 'Masquer';
    },

    /** Action du glisser à gauche (voir swipeLeftLabel). */
    async swipeRemove(id: string): Promise<void> {
      const task = this.tasks.find((entry) => entry.id === id);
      if (!task) return;
      const label = this.swipeLeftLabel(task);
      if (label === 'Supprimer') await this.deleteCustomTask(id);
      else if (label === 'Masquer') await this.hideTask(id);
    },

    /**
     * Masque une tâche par défaut. Les tâches custom doivent être supprimées
     * via deleteCustomTask (action irréversible) ; les défauts sont masquables
     * (réversible via unhideTask). Retire la tâche de this.tasks immédiatement
     * et persiste hiddenIds en IDB.
     */
    async hideTask(id: string): Promise<void> {
      // Sécurité : refuser de masquer une tâche custom (devrait passer par delete)
      if (this.isCustom(id)) return;
      if (this.hiddenIds.includes(id)) return;
      try {
        const deps = await getDeps();
        const updatedHiddenIds = [...(await storedHidden(deps.storage)), id];
        await deps.storage.set(KEY_HIDDEN_TASKS, updatedHiddenIds);
        // Mutate in-memory only after storage succeeds
        this.hiddenIds = updatedHiddenIds;
        this.tasks = this.tasks.filter((task) => task.id !== id);
        this._syncNative();
        this._recomputeHiddenSpecsList();
        notify('info', 'Tâche masquée');
      } catch (err) {
        console.error('[vitalite] hideTask failed:', err);
        notify('error', 'Impossible de masquer la tâche.');
      }
    },

    /**
     * Restaure une tâche par défaut précédemment masquée. La remet dans
     * this.tasks à sa position d'origine (selon DEFAULT_TASKS_SPEC) et
     * recharge son état done depuis IDB.
     */
    async unhideTask(id: string): Promise<void> {
      if (!this.hiddenIds.includes(id)) return;
      try {
        const deps = await getDeps();
        const updatedHiddenIds = (await storedHidden(deps.storage)).filter((entry) => entry !== id);
        await deps.storage.set(KEY_HIDDEN_TASKS, updatedHiddenIds);
        // Mutate in-memory only after storage succeeds
        this.hiddenIds = updatedHiddenIds;
        const doneIds =
          (await deps.storage.get<string[]>(STORAGE_KEYS.VITALITE_DONE(localIsoDay()))) ?? [];
        // Rebuild tasks list to insert the restored task at its canonical position
        this.tasks = this._visibleTasks(doneIds);
        this._recomputeHiddenSpecsList();
        this._syncNative();
        notify('success', 'Tâche restaurée');
      } catch (err) {
        console.error('[vitalite] unhideTask failed:', err);
        notify('error', 'Impossible de restaurer la tâche.');
      }
    },

    /**
     * Met à jour la liste pré-calculée des tâches masquées (avec leurs specs
     * complètes) pour le panel UI. À appeler après toute mutation de hiddenIds.
     */
    _recomputeHiddenSpecsList(): void {
      this.hiddenSpecsList = DEFAULT_TASKS_SPEC.filter((spec) => this.hiddenIds.includes(spec.id))
        .map((spec) => this._spec(spec))
        .map((spec) => ({
          id: spec.id,
          title: spec.title,
          icon: spec.icon,
          xp: spec.xp,
        }));
    },

    async loadHistory(): Promise<void> {
      if (this.historyLoading) return;
      this.historyLoading = true;
      try {
        const deps = await getDeps();
        const defaults = DEFAULT_TASKS_SPEC.map((spec) => this._spec(spec));
        const taskMap = new Map(
          [...defaults, ...this.customSpecs].map((entry) => [
            entry.id,
            {
              id: entry.id,
              title: entry.title,
              icon: entry.icon,
            },
          ]),
        );
        const dates = Array.from({ length: this._rewardsHistoryDays() }, (_, index) =>
          dateIso(-(index + 1)),
        );
        // Batching par 5 pour éviter d'engorger le thread IDB sur mobile
        const BATCH = 5;
        const allDoneIds: (string[] | null)[] = [];
        for (let i = 0; i < dates.length; i += BATCH) {
          const batchResult = await Promise.all(
            dates
              .slice(i, i + BATCH)
              .map((date) => deps.storage.get<string[]>(STORAGE_KEYS.VITALITE_DONE(date))),
          );
          allDoneIds.push(...batchResult);
        }
        this.historyDays = dates.map((date, index) => {
          const doneIds = allDoneIds[index] ?? [];
          return {
            date,
            label: dateLabel(date),
            doneIds,
            tasks: doneIds.map(
              (id) => taskMap.get(id) ?? { id, title: 'Tâche supprimée', icon: '✓' },
            ),
          };
        });
        this._computeRegularity(taskMap);
      } catch (err) {
        console.error('[vitalite] loadHistory failed:', err);
      } finally {
        this.historyLoading = false;
      }
    },

    async toggleHistory(): Promise<void> {
      this.showHistory = !this.showHistory;
      if (this.showHistory && this.historyDays.length === 0) {
        await this.loadHistory();
      }
    },

    /** Texte sous le titre d'une tâche ; pas et sommeil lus dans Health Connect. */
    taskMeta(task: Task): string {
      const fmt = (n: number) => n.toLocaleString('fr-FR');
      if (task.id === STEPS_TASK && this.healthSteps !== null) {
        return `${fmt(this.healthSteps)} / ${fmt(STEPS_GOAL)} pas aujourd'hui`;
      }
      if (task.id === SLEEP_TASK && this.healthSleep !== null) {
        return `${formatSleep(this.healthSleep)} de sommeil cette nuit`;
      }
      if (task.done) return 'Terminé';
      return `+${task.xp} XP · Priorité ${PRIORITY_LABEL[task.priority as keyof typeof PRIORITY_LABEL] ?? ''}`;
    },

    /** Pastille de priorité : rouge (haute), jaune (moyenne), vert (faible). */
    priorityDot(task: Task): string {
      if (task.done) return 'bg-gray-700';
      if (task.priority === 'high') return 'bg-kinetic-coral';
      if (task.priority === 'med') return 'bg-kinetic-gold';
      return 'bg-kinetic-teal';
    },

    /** Style de l'anneau héros (variable CSS --p lue par .k-ring-value). */
    get ringStyle(): string {
      return `--p: ${this.progress}`;
    },

    /**
     * Lit Health Connect (ou, sur iPhone, les données importées par le raccourci Santé) et
     * valide les tâches pas / sommeil quand l'objectif est atteint.
     */
    async syncHealth(opts?: { noAuto?: boolean }): Promise<void> {
      // Android (Health Connect) et clé Garmin : import automatique, au plus toutes les 2 h.
      if (!opts?.noAuto && deviceHealthDue(new Date()))
        void import('../lib/device-health')
          .then((m) => m.deviceHealthSync({ manual: false }))
          .catch(() => undefined);
      let { steps, sleepMinutes } = await readHealthToday();
      // iPhone : données importées par le raccourci Santé (et import automatique si c'est l'heure).
      if (healthShortcutsAvailable()) {
        try {
          ({ steps, sleepMinutes } = await (
            await healthShortcut()
          ).shortcutHealthToday({ steps, sleepMinutes }));
        } catch {
          /* données Santé illisibles : rien de plus */
        }
      }
      // Clé Garmin : pas et sommeil importés (HEALTH_DAYS) quand l'appareil ne donne rien.
      if ((steps === null || sleepMinutes === null) && garminKeySet()) {
        const t = await import('../lib/health-store')
          .then((m) => m.todayFromHealthDays())
          .catch(() => ({ steps: null, sleepMinutes: null }));
        steps ??= t.steps;
        sleepMinutes ??= t.sleepMinutes;
      }
      this.healthSteps = steps;
      this.healthSleep = sleepMinutes;
      const reached: string[] = [];
      if (steps !== null && steps >= STEPS_GOAL) reached.push(STEPS_TASK);
      if (sleepMinutes !== null && sleepMinutes >= SLEEP_GOAL_MIN) reached.push(SLEEP_TASK);
      const off =
        reached.length > 0
          ? await healthShortcut().then(
              (m) => m.healthAutoOff(localIsoDay()),
              () => [],
            )
          : [];
      for (const id of reached.filter((r) => !off.includes(r))) {
        const task = this.tasks.find((entry) => entry.id === id);
        if (task && !task.done) await this.complete(id, false);
      }
    },

    /** Widget d'écran d'accueil et rappel de routine (application Android). */
    _syncNative(): void {
      const routine = { done: this.doneCount, total: this.totalCount };
      void syncWidget(routine);
      void syncRoutineReminder(routine);
    },

    async _refreshXpStore(): Promise<void> {
      const Alpine = (window as unknown as { Alpine: { store: (name: string) => unknown } }).Alpine;
      const xp = Alpine.store('xp') as { reload?: () => Promise<void> } | undefined;
      await xp?.reload?.();
    },

    get doneCount(): number {
      return this.tasks.filter((entry) => entry.done).length;
    },

    get totalCount(): number {
      return this.tasks.length;
    },

    get progress(): number {
      return this.totalCount === 0 ? 0 : Math.round((this.doneCount / this.totalCount) * 100);
    },

    get allDone(): boolean {
      return this.totalCount > 0 && this.doneCount === this.totalCount;
    },

    isLocked(id: string): boolean {
      return this._pendingIds.includes(id);
    },

    destroy(): void {
      this._pendingIds = [];
      this.completingId = null;
    },

    _hasXpBonus(): boolean {
      try {
        const Alpine = (
          window as unknown as { Alpine: { store: (name: string) => { currentLevel?: number } } }
        ).Alpine;
        return (Alpine?.store('xp')?.currentLevel ?? 1) >= 5;
      } catch {
        return false;
      }
    },

    /** Bonus du niveau 5 (+20 %), versé et repris avec la tâche. */
    _bonusXp(task: { xp: number }): number {
      return this._hasXpBonus() ? Math.round(task.xp * 0.2) : 0;
    },

    _rewardsHistoryDays(): number {
      try {
        const Alpine = (
          window as unknown as { Alpine: { store: (name: string) => { historyDays?: number } } }
        ).Alpine;
        return (Alpine?.store('rewards') as { historyDays?: number })?.historyDays ?? 7;
      } catch {
        return 7;
      }
    },
  };
}
