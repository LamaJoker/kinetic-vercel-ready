import {
  LIFT_NAMES,
  PLAN_DAY_NAMES,
  PROGRAMS_CATALOG,
  STORAGE_KEYS,
  defaultTrainingDays,
  estimatedOneRms,
  findProgram,
  programFitsGoal,
  programWeekIndex,
  type FollowedProgram,
  type LiftKey,
  type OneRepMaxes,
  type PlannedSet,
  type ProgramCatalogEntry,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { notify } from '../lib/notify';
import { programSessions } from '../lib/program-sessions';
import { loadProgramWeek, resolveFollowedProgram, stopProgram } from '../lib/program-week';
import { tensionTag, type TensionTag } from '../lib/tension-tag';
import { loadExercises, loadSessions } from '../lib/training/storage';
import { notifyWriteFailed } from '../lib/write-errors';
import { navigate } from '../router';

/** Séries identiques à la suite, réunies : « 4 à 8 ». */
export interface SetRow {
  at: string;
  /** Sans 1RM, la charge est inconnue : un tiret, pas « 0 kg ». */
  load: string;
  reps: string;
  max: boolean;
}

interface ExerciseCard {
  id: string;
  name: string;
  tag: TensionTag;
  /** Vide : complément, sans charge calculée. */
  rows: SetRow[];
  /** Complément : « 5 × 10 ». */
  dose: string;
  /** Programme suivi : d'où vient la charge. */
  why: string;
}

/** Séance telle qu'elle se lancera. */
export interface SessionCard {
  id: string;
  name: string;
  /** « lundi », ou « Faite ✓ ». */
  day: string;
  /** Semaine en cours du programme suivi, séance pas encore faite. */
  startable: boolean;
  exercises: ExerciseCard[];
}

export function setRows(plan: readonly PlannedSet[]): SetRow[] {
  const rows: Array<SetRow & { from: number }> = [];
  plan.forEach((p, i) => {
    const load = p.weightKg > 0 ? `${p.weightKg} kg` : '—';
    const reps = `${p.reps}${p.max ? '+' : ''}`;
    const last = rows.at(-1);
    if (last?.load === load && last.reps === reps) last.at = `${last.from} à ${i + 1}`;
    else rows.push({ from: i + 1, at: String(i + 1), load, reps, max: !!p.max });
  });
  return rows.map(({ from: _from, ...row }) => row);
}

/** Écritures des 1RM, l'une après l'autre : deux cases remplies coup sur coup sont gardées. */
let saving = Promise.resolve();

export function programsPage() {
  return {
    catalog: PROGRAMS_CATALOG,
    /** Programme suivi lu : sans lui, la liste s'affichait un instant avant de lui laisser la place. */
    ready: false,
    selectedProgram: null as ProgramCatalogEntry | null,
    /** Séances de la semaine regardée. */
    cards: [] as SessionCard[],
    oneRms: {} as OneRepMaxes,
    /** Les mêmes, tels qu'enregistrés. */
    _saved: {} as OneRepMaxes,
    /** 1RM estimés d'après les séances, pour les mouvements sans 1RM saisi. */
    guess: {} as OneRepMaxes,
    /** Semaine regardée. */
    currentWeekIndex: 0,
    /** Dernier programme publié suivi, et la semaine où il en est. */
    kept: { id: '' } as FollowedProgram,
    liveWeek: 0,
    /** C'est encore lui : aucun découpage n'a été choisi depuis (« Mon programme »). */
    keptActive: false,
    /** Objectif du profil : programmes adaptés marqués « Conseillé pour ton objectif ». */
    userGoal: null as string | null,
    _run: 0,

    fitsGoal(p: ProgramCatalogEntry): boolean {
      return programFitsGoal(p.id, this.userGoal);
    },

    async init(): Promise<void> {
      try {
        const { storage } = await getDeps();
        void storage
          .get<{ goal?: string }>(STORAGE_KEYS.USER_PROFILE)
          .then((profile) => {
            this.userGoal = profile?.goal ?? null;
          })
          .catch(() => undefined);
        const [saved, active, split, sessions] = await Promise.all([
          storage.get<OneRepMaxes>(STORAGE_KEYS.PROGRAM_ONE_RMS),
          storage.get<FollowedProgram>(STORAGE_KEYS.ACTIVE_PROGRAM),
          storage.get<Parameters<typeof resolveFollowedProgram>[0]>(STORAGE_KEYS.PROGRAM_ACTIVE),
          loadSessions(storage),
        ]);
        const now = new Date();
        if (saved && typeof saved === 'object') this.oneRms = this._saved = saved;
        this.guess = estimatedOneRms(sessions, now);
        if (active?.id) {
          this.kept = active;
          this.liveWeek = programWeekIndex(active, sessions, now);
          this.keptActive = resolveFollowedProgram(split, active)?.href === '/programs';
          await this.select(active.id);
        }
      } catch (err) {
        console.error('[programs] init failed:', err);
      }
      this.ready = true;
    },

    /** Ouvre un programme, à sa semaine si c'est celui qu'on suit. Le lire ne le suit pas. */
    async select(id: string): Promise<void> {
      const program = findProgram(id);
      if (!program) return;
      const run = ++this._run;
      const week = id === this.kept.id ? this.liveWeek : 0;
      const cards = await this._read(program, week);
      if (run !== this._run) return;
      this.selectedProgram = program;
      this.currentWeekIndex = week;
      this.cards = cards;
    },

    isFollowed(p: ProgramCatalogEntry | null): boolean {
      return this.keptActive && p?.id === this.kept.id;
    },

    async follow(): Promise<void> {
      if (await this._persistActive()) notify('success', 'Programme suivi ✓');
    },

    /** Le programme reste à l'écran, à la semaine regardée : on peut le reprendre. */
    async stop(): Promise<void> {
      if (!(await stopProgram('/programs', this))) return;
      this.kept = { id: '' };
      this.keptActive = false;
      await this._refresh();
    },

    back(): void {
      this._run++;
      this.selectedProgram = null;
    },

    /** Regarder une autre semaine ne change pas celle où en est le programme. */
    prevWeek(): Promise<void> {
      return this._goToWeek(this.currentWeekIndex - 1);
    },
    nextWeek(): Promise<void> {
      return this._goToWeek(this.currentWeekIndex + 1);
    },
    async _goToWeek(index: number): Promise<void> {
      if (!this.selectedProgram?.weeks[index]) return;
      this.currentWeekIndex = index;
      await this._refresh();
    },
    /** Programme suivi, regardé à une autre semaine que celle où il en est. */
    offWeek(): boolean {
      return this.isFollowed(this.selectedProgram) && this.currentWeekIndex !== this.liveWeek;
    },
    async useWeek(): Promise<void> {
      if (await this._persistActive())
        notify('success', `Ton programme continue en semaine ${this.liveWeek + 1}.`);
    },

    async setOneRm(lift: LiftKey, value: string): Promise<void> {
      const num = Number(value);
      if (!Number.isFinite(num) || num < 0) return;
      this.oneRms = { ...this.oneRms, [lift]: num };
      saving = saving.then(async () => {
        try {
          const { storage } = await getDeps();
          // Relus avant d'écrire : après une lecture ratée, les autres 1RM manquent en mémoire.
          const stored = await storage.get<OneRepMaxes>(STORAGE_KEYS.PROGRAM_ONE_RMS);
          const next = { ...stored, [lift]: num };
          await storage.set(STORAGE_KEYS.PROGRAM_ONE_RMS, next);
          this._saved = next;
          // Ce qui a été tapé depuis reste à l'écran.
          this.oneRms = { ...next, ...this.oneRms };
        } catch (err) {
          // L'écran ne montre pas une valeur qui ne survivrait pas au rechargement.
          if (this.oneRms[lift] === num) this.oneRms = this._saved;
          notifyWriteFailed('ton 1RM', err);
        }
      });
      await saving;
      await this._refresh();
    },
    /** « ≈ 98 » : 1RM estimé, utilisé tant que la case est vide. */
    oneRmHint(lift: LiftKey): string {
      const kg = this.guess[lift];
      return kg ? `≈ ${kg}` : 'kg';
    },

    levelLabel(level: string): string {
      return (
        { beginner: 'Débutant', intermediate: 'Intermédiaire', advanced: 'Avancé' }[level] ?? level
      );
    },

    /** Sept jours, du lundi au dimanche : vrai, séance (mêmes jours que le planning). */
    weekDots(count: number): boolean[] {
      const days = defaultTrainingDays(count);
      return PLAN_DAY_NAMES.map((_, d) => days.includes(d));
    },

    liftLabel(key: LiftKey): string {
      return LIFT_NAMES[key];
    },

    get requiredLifts(): LiftKey[] {
      if (!this.selectedProgram) return [];
      const lifts = new Set<LiftKey>();
      for (const week of this.selectedProgram.weeks) {
        for (const session of week.sessions) {
          for (const ex of session.exercises) lifts.add(ex.liftRef);
        }
      }
      return [...lifts];
    },

    /** Libellé de la semaine affichée (l'optional chaining n'est pas accepté par Alpine CSP). */
    get currentWeekLabel(): string {
      return this.selectedProgram?.weeks[this.currentWeekIndex]?.label ?? '';
    },

    /** Séances d'une semaine, avec les exercices et les charges qu'elles auront une fois lancées. */
    async _read(program: ProgramCatalogEntry, week: number): Promise<SessionCard[]> {
      try {
        const { storage } = await getDeps();
        const now = new Date();
        const live = this.isFollowed(program) && week === this.liveWeek;
        const other = { id: program.id, weekIndex: week, selectedAt: now.toISOString() };
        const [plans, view, exercises] = await Promise.all([
          programSessions(storage, now, live ? undefined : other),
          live ? loadProgramWeek(storage, now) : null,
          loadExercises(storage),
        ]);
        const names = new Map(exercises.map((e) => [e.id, e.name]));
        const days = defaultTrainingDays(program.daysPerWeek);
        return plans.map((s, i) => {
          const placed = view?.plan.items.find((x) => x.key === `s${i}`);
          const done = placed?.status === 'done';
          const extras = program.weeks[week]?.sessions[i]?.extras;
          return {
            id: s.id,
            name: s.name,
            day: done ? 'Faite ✓' : (PLAN_DAY_NAMES[placed?.day ?? days[i] ?? i] ?? ''),
            startable: live && !done,
            exercises: s.exercises.map((e) => {
              const max = extras?.some((x) => x.exerciseId === e.exerciseId && x.amrap);
              return {
                id: e.exerciseId,
                name: names.get(e.exerciseId) ?? e.exerciseId,
                tag: tensionTag({ id: e.exerciseId }),
                rows: setRows(e.plan ?? []),
                dose: e.plan ? '' : `${e.sets} × ${e.targetReps}${max ? '+' : ''}`,
                why: (this.isFollowed(program) && e.why) || '',
              };
            }),
          };
        });
      } catch (err) {
        console.error('[programs] séances illisibles :', err);
        return [];
      }
    },
    async _refresh(): Promise<void> {
      const program = this.selectedProgram;
      if (!program) return;
      const run = ++this._run;
      const cards = await this._read(program, this.currentWeekIndex);
      if (run === this._run) this.cards = cards;
    },

    /** Lance une séance de la semaine en cours : Séances la reçoit, avec ses charges. */
    async start(id: string): Promise<void> {
      await saving; // 1RM tapé juste avant : ses charges en dépendent
      try {
        sessionStorage.setItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE, id);
      } catch {
        /* sessionStorage indisponible : Séances propose la séance du jour */
      }
      navigate('/seances');
    },

    /** Faux : rien à enregistrer, ou écriture refusée (l'utilisateur est prévenu). */
    async _persistActive(): Promise<boolean> {
      if (!this.selectedProgram) return false;
      const kept = {
        id: this.selectedProgram.id,
        weekIndex: this.currentWeekIndex,
        // Le programme suivi est le plus récemment choisi (catalogue ou découpage /program).
        selectedAt: new Date().toISOString(),
      };
      try {
        const { storage } = await getDeps();
        await storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, kept);
      } catch (err) {
        notifyWriteFailed('la semaine du programme', err);
        return false;
      }
      this.kept = kept;
      this.liveWeek = kept.weekIndex;
      this.keptActive = true;
      await this._refresh();
      return true;
    },
  };
}
