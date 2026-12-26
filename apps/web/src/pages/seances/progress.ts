/**
 * Page Séances — coach, progression et affichage de l’historique.
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import {
  COACH_GOALS,
  type CoachGoal,
  type ProgressPoint,
  SERIES_CLS,
  SERIES_DASH,
  isCoachGoal,
} from './shared';
import { loc } from '../../lib/num';
import {
  sidesOf,
  frNumber,
  HISTORY_ALL,
  STORAGE_KEYS,
  type SupersetBlock,
  type TypeSeries,
  entrySetsOf,
  formatDistance,
  formatDuration,
  isTimedSet,
  loadSetsOf,
  resolveSessionFilter,
  seriesByType,
  supersetLabel,
  workSetsOf,
} from '@kinetic/core';
import {
  type SessionExerciseEntry,
  type SetEntry,
  type WorkoutSession,
} from '../../lib/training/types';
import { estimateE1rmKg } from '../../lib/training/rpe';
import { hapticLight } from '../../lib/haptics';
import { rawOf } from '../../lib/reactive-raw';
import type { DerivedCache } from '../../lib/derived-cache';

/** Exercice d'un programme publié : ses séries, pas la zone de l'objectif. */
const PROGRAM_PRESET = {
  label: 'Programme',
  science: 'ton programme, détaillé dans Programmes',
  rpeZone: 'ton programme',
};

export interface ProgressSlice {
  setCoachGoal(this: SeancesPage, goal: CoachGoal): void;
  coachAdvice(
    this: SeancesPage,
    exerciseId: string,
  ): {
    weightKg: number;
    reps: number;
    rpe: number;
    /** « 5 », ou « 5+ » : 5 au moins (série au maximum d'un programme). */
    aim: string;
    message: string;
    goalLabel: string;
    science: string;
  } | null;
  progressFacets(this: SeancesPage): Array<{ key: string; text: string }>;
  progressFilterKey(this: SeancesPage): string;
  progressFilterPressed(this: SeancesPage, key: string): string;
  setProgressFilter(this: SeancesPage, key: string): void;
  progressPoints(this: SeancesPage): ProgressPoint[];
  _progressAll(this: SeancesPage): ProgressPoint[];
  _progressSeries(this: SeancesPage): TypeSeries<ProgressPoint>[];
  progressLegend(
    this: SeancesPage,
  ): Array<{ key: string; label: string; dot: string; off: boolean }>;
  progressMin(this: SeancesPage): number;
  progressMax(this: SeancesPage): number;
  progressIsTimed(this: SeancesPage): boolean;
  progressRecordTitle(this: SeancesPage): string;
  progressValueText(this: SeancesPage, v: number): string;
  progressUnit(this: SeancesPage): string;
  progressValueLabel(this: SeancesPage, v: number): string;
  progressLastLabel(this: SeancesPage): string;
  setsColumnLabel(this: SeancesPage, exerciseId: string): string;
  measureLabel(this: SeancesPage, exerciseId: string): string;
  setSideValue(this: SeancesPage, set: SetEntry): string;
  pastSetSide(this: SeancesPage, set: SetEntry): string;
  historyEntryTitle(
    this: SeancesPage,
    session: WorkoutSession,
    entry: SessionExerciseEntry,
  ): string;
  supersetTitle(this: SeancesPage, block: SupersetBlock<SessionExerciseEntry>): string;
  progressSvg(this: SeancesPage): string;
}

export function progressSlice(records: DerivedCache): ProgressSlice {
  return {
    // ─── Coach ────────────────────────────────────────────────────────────

    setCoachGoal(goal: CoachGoal): void {
      if (!isCoachGoal(goal)) return;
      this.coachGoal = goal;
      try {
        localStorage.setItem(STORAGE_KEYS.COACH_GOAL, goal);
      } catch (err) {
        // Quota dépassé / mode privé : on garde le choix en mémoire pour la
        // session, sans bloquer l'UI. Au pire, le goal repasse au défaut au reload.
        console.warn('[seances] setCoachGoal: localStorage unavailable', err);
      }
    },

    /**
     * Retourne un conseil de poids personnalisé selon l'objectif choisi.
     * Bases scientifiques :
     *  - Force       : Prilepin (1974), NSCA — 3–5 reps @ RPE 8–9
     *  - Hypertrophie: Schoenfeld (2010), Helms et al. (2018) — 6–12 reps @ RPE 7–9
     *  - Endurance   : ACSM (2009) — 15+ reps @ RPE 6–8
     */
    coachAdvice(exerciseId: string): {
      weightKg: number;
      reps: number;
      rpe: number;
      aim: string;
      message: string;
      goalLabel: string;
      science: string;
    } | null {
      const plan = this._adaptedPlan(exerciseId);
      if (!plan) return null;
      const target = this._entryOf(exerciseId)?.target;
      const preset = target?.plan ? PROGRAM_PRESET : COACH_GOALS[this.coachGoal as CoachGoal];
      const now = this._planNow(exerciseId);
      const base = {
        goalLabel: preset.label,
        science: preset.science,
        aim: `${plan.reps}${plan.max ? '+' : ''}`,
      };

      if (!now) {
        // Objectif du modèle, affiché juste au-dessus : il prime sur la zone générale.
        const aim = target?.reps
          ? `${target.reps} reps @ RPE ${loc(this._targetRpe(exerciseId, target))}`
          : preset.rpeZone;
        return {
          ...base,
          weightKg: 0,
          reps: plan.reps,
          rpe: plan.rpe,
          message: target?.plan
            ? '1RM inconnu. Commence léger (RPE 6–7) : les séries suivantes se calent sur ta charge.'
            : `Première fois. Commence léger (RPE 6–7) pour trouver ta charge, puis vise ${aim}.`,
        };
      }

      // Message : la valeur réellement proposée (celle du pré-remplissage et d'« Appliquer »).
      const aim = now.weightKg > 0 ? this.planLabel(exerciseId) : `${now.reps} reps`;
      // Zone : fourchette réellement utilisée (celle du modèle prime sur l'objectif).
      const zone =
        target?.reps && !target.plan
          ? `fourchette de ton modèle : ${plan.minReps}–${plan.maxReps} reps`
          : preset.rpeZone;
      const why = plan.reason && plan.reason.replace(/\.?$/, '. ');
      const message = `${why}Vise ${aim} @ RPE ${loc(now.rpe)} (${zone}).`;

      return { ...base, ...now, aim: `${now.reps}${now.max ? '+' : ''}`, message };
    },

    // ─── Progression ─────────────────────────────────────────

    /**
     * Segments par séance de la courbe (exercice fait dans 2 types au moins) : types
     * qui ont un point sur la courbe (séances au poids du corps seules exclues).
     */
    progressFacets(): Array<{ key: string; text: string }> {
      const id = this.progressExerciseId;
      const types = this._typeMap();
      const has = new Set(this._progressAll().map((p) => types.get(p.sessionId)?.key));
      const facets = id
        ? this._sessionFacets(id).filter((f) => f.key === HISTORY_ALL || has.has(f.key))
        : [];
      return facets.length > 2 ? facets : [];
    },

    /** Filtre de la courbe : celui mémorisé pour l'exercice, s'il y est encore. */
    progressFilterKey(): string {
      const id = this.progressExerciseId;
      return resolveSessionFilter(this.exSessionPrefs[id] ?? HISTORY_ALL, this.progressFacets());
    },

    progressFilterPressed(key: string): string {
      return this.progressFilterKey() === key ? 'true' : 'false';
    },

    setProgressFilter(key: string): void {
      if (!this.progressFacets().some((f) => f.key === key)) return; // « Autres » : rien
      hapticLight();
      this._saveExSessionPref(this.progressExerciseId, key);
    },

    /** Points de la courbe : le type choisi, ou toutes les séances. */
    progressPoints(): ProgressPoint[] {
      const key = this.progressFilterKey();
      const types = this._typeMap();
      const pts = this._progressAll();
      return key === HISTORY_ALL ? pts : pts.filter((p) => types.get(p.sessionId)?.key === key);
    },

    /** Points de toutes les séances (une passe par exercice, mesure et historique). */
    _progressAll(): ProgressPoint[] {
      const id = this.progressExerciseId;
      if (!id) return [];
      const list = this._exSessions(id);
      return records.get(`prog:${id}`, [list, this.progressMetric, rawOf(this.exercises)], () => {
        const points: ProgressPoint[] = [];
        const timed = this.isTimed(id);
        const byDistance = timed && this.isDistance(id);
        for (const session of list) {
          const found = entrySetsOf(session, id);
          // Exercice chronométré : meilleure durée (ou distance) ; sinon reps × charge seulement.
          const entry = { sets: timed ? workSetsOf(found) : loadSetsOf(found) };
          if (!entry.sets.length) continue;
          let y = 0;
          if (timed) {
            y = Math.max(
              0,
              ...entry.sets.map((s) => Number(byDistance ? s.distanceM : s.durationSec) || 0),
            );
          } else if (this.progressMetric === 'weight') {
            y = Math.max(...entry.sets.map((s) => s.weightKg));
          } else if (this.progressMetric === 'volume') {
            y = entry.sets.reduce((acc, s) => acc + s.weightKg * s.reps, 0) * sidesOf(id);
          } else {
            for (const s of entry.sets) y = Math.max(y, estimateE1rmKg(s.weightKg, s.reps));
          }
          if (y > 0)
            points.push({
              x: Date.parse(session.startedAt),
              y,
              label: this.formatDate(session.startedAt),
              sessionId: session.id,
            });
        }
        return points.sort((a, b) => a.x - b.x);
      });
    },

    /** Courbes : une par type de séance sur « Toutes » (3 + « Autres »), sinon une seule. */
    _progressSeries(): TypeSeries<ProgressPoint>[] {
      const pts = this.progressPoints();
      return this.progressFilterKey() === HISTORY_ALL && this.progressFacets().length
        ? seriesByType(pts, this._typeMap())
        : [{ key: '', label: '', slot: 0, points: pts }];
    },

    /** Légende « ● Legs A ● Legs B » (plusieurs courbes seulement) ; « Autres » inactif. */
    progressLegend(): Array<{ key: string; label: string; dot: string; off: boolean }> {
      const series = this._progressSeries();
      return series.length > 1
        ? series.map((g) => ({
            key: g.key,
            label: g.label,
            dot: SERIES_CLS[g.slot]!.replace('text-', 'bg-'),
            off: g.slot > 2,
          }))
        : [];
    },

    progressMin(): number {
      const pts = this.progressPoints();
      return pts.length ? Math.min(...pts.map((p) => p.y)) : 0;
    },

    progressMax(): number {
      const pts = this.progressPoints();
      return pts.length ? Math.max(...pts.map((p) => p.y)) : 0;
    },

    /** Exercice de la courbe mesuré en durée ou distance (pas de choix e1RM/charge/volume). */
    progressIsTimed(): boolean {
      return !!this.progressExerciseId && this.isTimed(this.progressExerciseId);
    },

    progressRecordTitle(): string {
      if (this.progressIsTimed()) {
        return this.isDistance(this.progressExerciseId) ? 'Record (distance)' : 'Record (durée)';
      }
      if (this.progressMetric === 'volume') return 'Record (volume)';
      return this.progressMetric === 'weight' ? 'Record (charge max)' : 'Record (e1RM)';
    },

    /** Valeur seule (« 62,5 », « 1:30 », « 400 m ») ; l'unité kg est à part. */
    progressValueText(v: number): string {
      if (!this.progressIsTimed()) return (Number(v) || 0).toFixed(1);
      return this.isDistance(this.progressExerciseId) ? formatDistance(v) : formatDuration(v);
    },

    progressUnit(): string {
      return this.progressIsTimed() ? '' : 'kg';
    },

    /** Valeur avec unité : « 62.5 kg », « 1:30 », « 400 m ». */
    progressValueLabel(v: number): string {
      const unit = this.progressUnit();
      return unit ? `${this.progressValueText(v)} ${unit}` : this.progressValueText(v);
    },

    progressLastLabel(): string {
      return this.progressValueLabel(this.progressPoints().at(-1)?.y ?? 0);
    },

    // ─── Affichage des séries chronométrées et supersets (historique) ─────

    /** « Durée », « Distance » ou « kg × reps » (en-tête des séries faites). */
    setsColumnLabel(exerciseId: string): string {
      const m = this.measureOf(exerciseId);
      return m === 'time' ? 'Durée' : m === 'distance' ? 'Distance · durée' : 'kg × reps';
    },

    /** « · Durée » / « · Distance » sous le nom d'un exercice chronométré. */
    measureLabel(exerciseId: string): string {
      const m = this.measureOf(exerciseId);
      return m === 'time' ? ' · Durée' : m === 'distance' ? ' · Distance' : '';
    },

    /** Colonne de droite d'une série : e1RM, ou charge (« 20 », « — ») si chronométrée. */
    setSideValue(set: SetEntry): string {
      if (isTimedSet(set)) {
        const kg = Number(set.weightKg) || 0;
        return kg > 0 ? frNumber(kg, { maximumFractionDigits: 2 }) : '—';
      }
      return estimateE1rmKg(set.weightKg, set.reps).toFixed(0);
    },

    /** Historique : e1RM (« 85 kg »), ou charge d'une série chronométrée. */
    pastSetSide(set: SetEntry): string {
      if (isTimedSet(set)) return this.timedLoad(set) === '—' ? '' : this.timedLoad(set);
      return `${String(this.setE1rm(set.weightKg, set.reps)).replace('.', ',')} kg`;
    },

    /** « A1 · Développé couché » dans le détail d'une séance passée. */
    historyEntryTitle(session: WorkoutSession, entry: SessionExerciseEntry): string {
      const tag = supersetLabel(session.entries, entry.exerciseId);
      const name = this.exerciseNameOf(entry.exerciseId);
      return tag ? `${tag} · ${name}` : name;
    },

    /** « Superset A » (2 exercices) ou « Circuit A » (3) ; vide pour un exercice seul. */
    supersetTitle(block: SupersetBlock<SessionExerciseEntry>): string {
      if (!block.group) return '';
      return `${block.items.length >= 3 ? 'Circuit' : 'Superset'} ${block.letter}`;
    },

    progressSvg(): string {
      const pts = this.progressPoints();
      if (pts.length < 2) return '';
      // Style « Santé » iOS : courbe à l'accent, record en ambre (comme « Nouveau
      // Record »), quadrillage et libellés en currentColor (gris du conteneur,
      // donc lisibles en mode clair comme en sombre).
      const W = 320,
        H = 160,
        padL = 6,
        padR = 34, // colonne des valeurs à droite
        padT = 10,
        padB = 22; // ligne des dates en bas
      // Palette : courbe à l'accent (corail), record en ambre ; classes
      // Tailwind car x-svg retire les attributs style.
      const LINE_FILL = 'fill-kinetic-neon';
      const RECORD_FILL = 'fill-kinetic-gold';
      const minX = pts[0]!.x,
        maxX = pts.at(-1)!.x;
      const minY = this.progressMin(),
        maxY = this.progressMax();
      const dx = Math.max(1, maxX - minX),
        dy = Math.max(0.1, maxY - minY);
      const plotR = W - padR;
      const plotB = H - padB;
      const sx = (x: number) => padL + ((x - minX) / dx) * (plotR - padL);
      const sy = (y: number) => plotB - ((y - minY) / dy) * (plotB - padT);
      const path = (ps: typeof pts): string =>
        ps
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`)
          .join(' ');
      // « Toutes » : une courbe par type de séance (mêmes axes), sinon une seule.
      const series = this._progressSeries();
      const first = series[0]!.points;
      const area = `${path(first)} L ${sx(first.at(-1)!.x).toFixed(1)} ${plotB} L ${sx(first[0]!.x).toFixed(1)} ${plotB} Z`;
      const lines = series
        .map(
          (g) =>
            `<g class="${SERIES_CLS[g.slot]}"><path d="${path(g.points)}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"${SERIES_DASH[g.slot]}/></g>`,
        )
        .join('');
      const timedProgress = this.isTimed(this.progressExerciseId);
      const distProgress = timedProgress && this.isDistance(this.progressExerciseId);
      const fmt = (v: number) =>
        distProgress
          ? formatDistance(v)
          : timedProgress
            ? formatDuration(v)
            : frNumber(v, { maximumFractionDigits: 0 });
      const gridValues = maxY - minY < 0.5 ? [maxY] : [maxY, (maxY + minY) / 2, minY];
      const grid = gridValues
        .map((v) => {
          const y = sy(v).toFixed(1);
          return `<line x1="${padL}" x2="${plotR}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity="0.28" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"/><text x="${W - 2}" y="${y}" fill="currentColor" font-size="11" text-anchor="end" dominant-baseline="middle">${fmt(v)}</text>`;
        })
        .join('');
      const firstLabel = pts[0]!.label;
      const lastLabel = pts.at(-1)!.label;
      const dates = `<text x="${padL}" y="${H - 4}" fill="currentColor" font-size="11">${firstLabel}</text><text x="${plotR}" y="${H - 4}" fill="currentColor" font-size="11" text-anchor="end">${lastLabel}</text>`;
      // Record : la première fois que le maximum est atteint (une égalité plus tard n'en est pas un).
      const recordAt = pts.findIndex((p) => p.y >= maxY);
      const circles = pts
        .map((p, i) => {
          const isRecord = i === recordAt;
          const value = timedProgress ? fmt(p.y) : p.y.toFixed(1);
          const slot = series.find((g) => g.points.includes(p))?.slot ?? 0;
          return `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="${isRecord ? 5 : 3}" class="${isRecord ? `${RECORD_FILL} stroke-kinetic-surface` : SERIES_CLS[slot]}"${isRecord ? ' stroke-width="2.5"' : ' fill="currentColor"'}><title>${p.label} : ${value}</title></circle>`;
        })
        .join('');
      const metric = distProgress
        ? 'Distance max'
        : timedProgress
          ? 'Durée max'
          : this.progressMetric === 'weight'
            ? 'Charge max (kg)'
            : this.progressMetric === 'volume'
              ? 'Volume (kg·reps)'
              : 'e1RM (kg)';
      const names = series.length > 1 ? ` : ${series.map((g) => g.label).join(', ')}` : '';
      return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="${metric}${names}">
        ${grid}
        <path d="${area}" class="${LINE_FILL}" fill-opacity="0.12"/>
        ${lines}
        ${circles}
        ${dates}
      </svg>`;
    },
  };
}
