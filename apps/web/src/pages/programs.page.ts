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
import { notify } from '../lib/notify';
import { resolveFollowedProgram } from '../lib/program-week';
import { tensionTag, type TensionTag } from '../lib/tension-tag';
import { notifyWriteFailed } from '../lib/write-errors';

/** Mouvement de référence → exercice du catalogue (image, tension) et nom affiché. */
const LIFTS: Record<LiftKey, readonly [id: string, label: string]> = {
  squat: ['sq', 'Squat'],
  bench: ['bp', 'Développé couché'],
  deadlift: ['dl', 'Soulevé de terre'],
  overhead_press: ['ohp', 'Développé militaire'],
  row: ['row', 'Rowing barre'],
};

export function programsPage() {
  return {
    catalog: PROGRAMS_CATALOG,
    /** Programme suivi lu : sans lui, la liste s'affichait un instant avant de lui laisser la place. */
    ready: false,
    selectedProgram: null as ProgramCatalogEntry | null,
    oneRms: {} as OneRepMaxes,
    currentWeekIndex: 0,
    /** Dernier programme publié suivi, et sa semaine. */
    kept: { id: '', weekIndex: 0 },
    /** C'est encore lui : aucun découpage n'a été choisi depuis (« Mon programme »). */
    keptActive: false,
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
        const [saved, active, split] = await Promise.all([
          deps.storage.get<OneRepMaxes>(STORAGE_KEYS.PROGRAM_ONE_RMS),
          deps.storage.get<{ id: string; weekIndex: number }>(STORAGE_KEYS.ACTIVE_PROGRAM),
          deps.storage.get<Parameters<typeof resolveFollowedProgram>[0]>(
            STORAGE_KEYS.PROGRAM_ACTIVE,
          ),
        ]);
        if (saved && typeof saved === 'object') this.oneRms = saved;
        if (active?.id) {
          this.kept = active;
          this.keptActive = resolveFollowedProgram(split, active)?.href === '/programs';
          this.select(active.id);
        }
      } catch (err) {
        console.error('[programs] init failed:', err);
      }
      this.ready = true;
    },

    /** Ouvre un programme, à sa semaine si c'est celui qu'on suit. Le lire ne le suit pas. */
    select(id: string): void {
      const program = findProgram(id);
      if (!program) return;
      this.selectedProgram = program;
      const week = id === this.kept.id ? this.kept.weekIndex || 0 : 0;
      this.currentWeekIndex = Math.min(Math.max(0, week), program.weeks.length - 1);
    },

    isFollowed(p: ProgramCatalogEntry | null): boolean {
      return this.keptActive && p?.id === this.kept.id;
    },

    async follow(): Promise<void> {
      if (await this._persistActive()) notify('success', 'Programme suivi ✓');
    },

    back(): void {
      this.selectedProgram = null;
    },

    prevWeek(): void {
      if (this.currentWeekIndex > 0) this._goToWeek(this.currentWeekIndex - 1);
    },

    nextWeek(): void {
      if (this.selectedProgram && this.currentWeekIndex < this.selectedProgram.weeks.length - 1) {
        this._goToWeek(this.currentWeekIndex + 1);
      }
    },
    _goToWeek(index: number): void {
      this.currentWeekIndex = index;
      if (this.isFollowed(this.selectedProgram)) void this._persistActive();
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

    /** Sans 1RM, la charge est inconnue : un tiret, pas « 0 kg ». */
    loadLabel(kg: number): string {
      return kg > 0 ? `${kg} kg` : '—';
    },

    levelLabel(level: string): string {
      return (
        { beginner: 'Débutant', intermediate: 'Intermédiaire', advanced: 'Avancé' }[level] ?? level
      );
    },

    /** Sept jours, du lundi au dimanche : vrai, séance (mêmes jours que le planning). */
    weekDots(count: number): boolean[] {
      const days = count > 4 ? '0123456' : count === 4 ? '0134' : '024';
      return Array.from({ length: 7 }, (_, d) => days.slice(0, count).includes(`${d}`));
    },

    liftLabel(key: LiftKey): string {
      return LIFTS[key][1];
    },
    liftId(key: LiftKey): string {
      return LIFTS[key][0];
    },
    liftTag(key: LiftKey): TensionTag {
      return tensionTag({ id: LIFTS[key][0] });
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

    /** Faux : rien à enregistrer, ou écriture refusée (l'utilisateur est prévenu). */
    async _persistActive(): Promise<boolean> {
      if (!this.selectedProgram) return false;
      const kept = { id: this.selectedProgram.id, weekIndex: this.currentWeekIndex };
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, {
          ...kept,
          // Le programme suivi est le plus récemment choisi (catalogue ou découpage /program).
          selectedAt: new Date().toISOString(),
        });
        this.kept = kept;
        this.keptActive = true;
        return true;
      } catch (err) {
        notifyWriteFailed('la semaine du programme', err);
        return false;
      }
    },
  };
}
