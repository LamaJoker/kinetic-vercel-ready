import {
  PROGRAMS_CATALOG,
  findProgram,
  programFitsGoal,
  resolveProgramSession,
  STORAGE_KEYS,
  type LiftKey,
  type OneRepMaxes,
  type ProgramCatalogEntry,
  type ResolvedSession,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { notifyWriteFailed } from '../lib/write-errors';

const LIFT_LABELS: Record<LiftKey, string> = {
  squat: 'Squat',
  bench: 'Développé couché',
  deadlift: 'Soulevé de terre',
  overhead_press: 'Développé militaire',
  row: 'Rowing barre',
};

export function programsPage() {
  return {
    catalog: PROGRAMS_CATALOG,
    selectedProgram: null as ProgramCatalogEntry | null,
    oneRms: {} as OneRepMaxes,
    currentWeekIndex: 0,
    /** Objectif du profil : programmes adaptés marqués « Conseillé pour ton objectif ». */
    userGoal: null as string | null,

    fitsGoal(p: ProgramCatalogEntry): boolean {
      return programFitsGoal(p.goal, this.userGoal);
    },

    async init(): Promise<void> {
      try {
        const deps = await getDeps();
        void deps.storage
          .get<{ goal?: string }>(STORAGE_KEYS.USER_PROFILE)
          .then((profile) => {
            this.userGoal = profile?.goal ?? null;
          })
          .catch(() => undefined);
        const saved = await deps.storage.get<OneRepMaxes>(STORAGE_KEYS.PROGRAM_ONE_RMS);
        if (saved && typeof saved === 'object') this.oneRms = saved;
        const active = await deps.storage.get<{ id: string; weekIndex: number }>(
          STORAGE_KEYS.ACTIVE_PROGRAM,
        );
        if (active?.id) {
          const program = findProgram(active.id);
          if (program) {
            this.selectedProgram = program;
            this.currentWeekIndex = Math.min(
              Math.max(0, active.weekIndex || 0),
              program.weeks.length - 1,
            );
          }
        }
      } catch (err) {
        console.error('[programs] init failed:', err);
      }
    },

    select(id: string): void {
      const program = findProgram(id);
      if (!program) return;
      this.selectedProgram = program;
      this.currentWeekIndex = 0;
      this._persistActive();
    },

    back(): void {
      this.selectedProgram = null;
    },

    prevWeek(): void {
      if (this.currentWeekIndex > 0) {
        this.currentWeekIndex -= 1;
        this._persistActive();
      }
    },

    nextWeek(): void {
      if (this.selectedProgram && this.currentWeekIndex < this.selectedProgram.weeks.length - 1) {
        this.currentWeekIndex += 1;
        this._persistActive();
      }
    },

    async setOneRm(lift: LiftKey, value: string): Promise<void> {
      const num = Number(value);
      if (!Number.isFinite(num) || num < 0) return;
      const previous = this.oneRms;
      this.oneRms = { ...previous, [lift]: num };
      try {
        const { storage } = await getDeps();
        // Relus avant d'écrire : après une lecture ratée, les autres 1RM manquent en mémoire.
        const stored = await storage.get<typeof previous>(STORAGE_KEYS.PROGRAM_ONE_RMS);
        const next = { ...stored, [lift]: num };
        await storage.set(STORAGE_KEYS.PROGRAM_ONE_RMS, next);
        this.oneRms = { ...this.oneRms, ...next };
      } catch (err) {
        // L'écran ne montre pas une valeur qui ne survivrait pas au rechargement.
        this.oneRms = previous;
        notifyWriteFailed('ton 1RM', err);
      }
    },

    levelLabel(level: string): string {
      return (
        { beginner: 'Débutant', intermediate: 'Intermédiaire', advanced: 'Avancé' }[level] ?? level
      );
    },

    goalLabel(goal: string): string {
      return (
        {
          strength: 'Force',
          hypertrophy: 'Hypertrophie',
          powerlifting: 'Powerlifting',
          general: 'Général',
        }[goal] ?? goal
      );
    },

    liftLabel(key: LiftKey): string {
      return LIFT_LABELS[key] ?? key;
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

    get resolvedSessions(): ResolvedSession[] {
      if (!this.selectedProgram) return [];
      const week = this.selectedProgram.weeks[this.currentWeekIndex];
      if (!week) return [];
      return week.sessions.map((s) =>
        resolveProgramSession(s, this.oneRms, this.selectedProgram!.trainingMaxFactor, 2.5),
      );
    },

    async _persistActive(): Promise<void> {
      if (!this.selectedProgram) return;
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, {
          id: this.selectedProgram.id,
          weekIndex: this.currentWeekIndex,
          // Le programme suivi est le plus récemment choisi (catalogue ou découpage /program).
          selectedAt: new Date().toISOString(),
        });
      } catch (err) {
        notifyWriteFailed('la semaine du programme', err);
      }
    },
  };
}
