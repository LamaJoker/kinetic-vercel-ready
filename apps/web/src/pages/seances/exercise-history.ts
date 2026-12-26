/**
 * Page Séances — historique d’un exercice (feuille, filtre par séance).
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { type ExSession, type HistoryView } from './shared';
import {
  frNumber,
  type ExerciseHistory,
  HISTORY_ALL,
  type LastPerformance,
  STORAGE_KEYS,
  type SessionType,
  defaultDistanceUnit,
  distanceInputValue,
  exerciseHistory,
  filterByTemplate,
  firstLoadKg,
  formatDuration,
  formatSetShort,
  historyDateLabel,
  isOneSided,
  isTimedSet,
  lightenSet,
  matchingLastSet,
  otherSidesId,
  referencePerformance,
  resolveSessionFilter,
  sessionRefLabel,
  sessionType,
  sessionTypeMap,
  templateFacets,
  templateIndex,
  withExerciseSessionPref,
  workSetsOf,
} from '@kinetic/core';
import {
  type SessionExerciseEntry,
  type SetEntry,
  type WorkoutSession,
} from '../../lib/training/types';
import { firstSideLoad } from '../../lib/training/one-side';
import { hapticLight } from '../../lib/haptics';
import { plural } from '../../lib/plural';
import { rawOf } from '../../lib/reactive-raw';
import { type DerivedCache, localDayKey } from '../../lib/derived-cache';

export interface ExerciseHistorySlice {
  _typeMap(this: SeancesPage): Map<string, SessionType>;
  _typeOf(this: SeancesPage, session: WorkoutSession): SessionType;
  _exSessions(this: SeancesPage, id: string): ExSession[];
  _sessionFacets(this: SeancesPage, id: string): Array<{ key: string; text: string }>;
  _saveExSessionPref(this: SeancesPage, id: string, key: string): void;
  exSessionFacets(this: SeancesPage): Array<{ key: string; text: string }>;
  _exHistoryKey(this: SeancesPage, id: string): string;
  exSessionPressed(this: SeancesPage, key: string): string;
  setExSessionFilter(this: SeancesPage, key: string): void;
  historyAria(this: SeancesPage, exerciseId: string): string;
  exHistoryEmpty(this: SeancesPage): boolean;
  closeHistory(this: SeancesPage): void;
  _exHistory(this: SeancesPage, exerciseId: string): ExerciseHistory<SetEntry>;
  _exHistoryView(this: SeancesPage, id: string): HistoryView;
  _refTime(this: SeancesPage, exerciseId: string): LastPerformance<SetEntry> | null;
  _sameAsLast(this: SeancesPage, entry: SessionExerciseEntry): SetEntry | null;
  sameAsLastLabel(this: SeancesPage, entry: SessionExerciseEntry): string;
  repeatLast(this: SeancesPage, entry: SessionExerciseEntry): void;
  _firstDraft(this: SeancesPage, entry: SessionExerciseEntry): { weightKg: number; reps: number };
  _syncDraft(this: SeancesPage): void;
  _fillTimedDraft(this: SeancesPage, exerciseId: string, set: SetEntry | null): void;
}

export function exerciseHistorySlice(records: DerivedCache): ExerciseHistorySlice {
  return {
    // ─── Filtre par séance d'un exercice (feuille Historique, courbe) ─────

    /** Type de chaque séance de l'historique (mémoïsé ; nom ACTUEL du modèle). */
    _typeMap(): Map<string, SessionType> {
      const sessions = rawOf(this.sessions);
      const templates = rawOf(this.templates);
      return records.get('types', [sessions, templates], () => sessionTypeMap(sessions, templates));
    },

    /** Type d'une séance (aussi hors historique : séance en cours, séance passée en saisie). */
    _typeOf(session: WorkoutSession): SessionType {
      const templates = rawOf(this.templates);
      return (
        this._typeMap().get(session.id) ??
        sessionType(
          session,
          records.get('history:index', [templates], () => templateIndex(templates)),
        )
      );
    },

    /**
     * Séances passées où l'exercice a des séries de travail (séance en cours exclue) :
     * une seule lecture de l'historique pour les segments, la feuille et la courbe.
     */
    _exSessions(id: string): ExSession[] {
      const sessions = rawOf(this.sessions);
      const exclude = this.currentSession?.id;
      return records.get(`exs:${id}`, [sessions, exclude], () =>
        sessions.flatMap((s): ExSession[] => {
          const entries = s.entries;
          return s.id !== exclude &&
            entries.some((e) => e.exerciseId === id && workSetsOf(e.sets).length > 0)
            ? [
                {
                  id: s.id,
                  name: s.name,
                  templateId: s.templateId,
                  startedAt: s.startedAt,
                  entries,
                },
              ]
            : [];
        }),
      );
    },

    /** Segments « Toutes | Legs A · 12 | Legs B · 8 » de l'exercice. */
    _sessionFacets(id: string): Array<{ key: string; text: string }> {
      const list = this._exSessions(id);
      const templates = rawOf(this.templates);
      return records.get(`facets:${id}`, [list, templates], () => [
        { key: HISTORY_ALL, text: 'Toutes' },
        ...templateFacets(list, templates).map((f) => ({
          key: f.key,
          text: `${f.label} · ${f.count}`,
        })),
      ]);
    },

    /** Mémorise le choix pour cet exercice (partagé avec /progression). */
    _saveExSessionPref(id: string, key: string): void {
      this.exSessionPrefs = withExerciseSessionPref(this.exSessionPrefs, id, key);
      try {
        localStorage.setItem(
          STORAGE_KEYS.EXERCISE_SESSION_FILTER,
          JSON.stringify(this.exSessionPrefs),
        );
      } catch {
        /* stockage indisponible : choix gardé pour cette visite */
      }
    },

    /** Segments de la feuille (seulement si l'exercice a été fait dans 2 types au moins). */
    exSessionFacets(): Array<{ key: string; text: string }> {
      const id = this.exHistoryFor;
      const facets = id ? this._sessionFacets(id) : [];
      return facets.length > 2 ? facets : [];
    },

    /** Filtre de la feuille : choisi, sinon type de la séance en cours, sinon mémorisé. */
    _exHistoryKey(id: string): string {
      const facets = this._sessionFacets(id);
      const cur = this.currentSession ? this._typeOf(this.currentSession).key : '';
      const pick =
        this.exHistoryFilter ??
        (facets.some((f) => f.key === cur) ? cur : (this.exSessionPrefs[id] ?? HISTORY_ALL));
      return resolveSessionFilter(pick, facets);
    },

    exSessionPressed(key: string): string {
      const id = this.exHistoryFor;
      return id && this._exHistoryKey(id) === key ? 'true' : 'false';
    },

    setExSessionFilter(key: string): void {
      const id = this.exHistoryFor;
      if (!id) return;
      hapticLight();
      this.exHistoryFilter = key;
      this._saveExSessionPref(id, key);
    },

    historyAria(exerciseId: string): string {
      return `Historique de ${this.exerciseName(exerciseId)}`;
    },

    exHistoryEmpty(): boolean {
      return (this.exHistory?.rows.length ?? 0) === 0;
    },

    closeHistory(): void {
      this.exHistoryFor = null;
    },

    /** Bilan de l'exercice de la feuille ouverte (mémoïsé, séances brutes). */
    _exHistory(exerciseId: string): ExerciseHistory<SetEntry> {
      const list = this._exSessions(exerciseId);
      const templates = rawOf(this.templates);
      const key = this._exHistoryKey(exerciseId);
      const types = this._typeMap();
      // Par jour aussi : « cette semaine » dépend de la date.
      return records.get(`hist:${exerciseId}`, [list, key, types, localDayKey()], () =>
        exerciseHistory(filterByTemplate(list, templates, key), exerciseId, {
          limit: 5,
          typeOf: (s) => types.get(s.id)!,
          now: Date.now(),
        }),
      );
    },

    _exHistoryView(id: string): HistoryView {
      const h = this._exHistory(id);
      const kg = (v: number): string => `${frNumber(v, { maximumFractionDigits: 1 })} kg`;
      // « Push A · 12 nov. » : séance du record (« · allégée » en Forme basse).
      const ref = (r: { startedAt: string; sessionId?: string; typeLabel?: string }): string =>
        sessionRefLabel(
          { label: r.typeLabel ?? '' },
          r.startedAt,
          undefined,
          rawOf(this.sessions).find((s) => s.id === r.sessionId)?.lightened,
        );
      const stats: Array<{ label: string; value: string; sub: string }> = [];
      if (h.best) {
        const e1 = h.best.e1rmKg > 0 ? `e1RM ${kg(h.best.e1rmKg)} · ` : '';
        stats.push({
          label: 'Meilleure série',
          value: formatSetShort(h.best.set),
          sub: e1 + ref(h.best),
        });
      }
      if (h.heaviest) {
        stats.push({
          label: 'Plus lourd',
          value: kg(h.heaviest.set.weightKg),
          sub: ref(h.heaviest),
        });
      }
      if (h.bestVolume) {
        stats.push({
          label: 'Meilleur volume',
          value: kg(Math.round(h.bestVolume.volumeKg)),
          sub: ref(h.bestVolume),
        });
      }
      const TREND = {
        up: ['↑', 'text-kinetic-neon', 'En hausse'],
        down: ['↓', 'text-kinetic-electric', 'En baisse'],
        same: ['=', 'text-gray-500', 'Stable'],
      } as const;
      const rows = h.recent.map((r) => {
        const [trend, cls, aria] = r.trend ? TREND[r.trend] : ['', '', ''];
        const warm = r.warmups > 0 ? ` · +${plural(r.warmups, 'échauffement')}` : '';
        return {
          id: r.sessionId,
          type: r.typeLabel ?? '',
          date: historyDateLabel(r.startedAt),
          sets: r.label + warm,
          trend,
          cls,
          role: aria ? ('img' as const) : null,
          aria: aria ? `${aria} par rapport à la séance d’avant` : null,
          notes: r.notes.map((n) => `${n.warmup ? 'É' : 'S'}${n.setNumber} · ${n.text}`),
          work: workLabel(r.work, h.workUnit),
        };
      });
      return {
        title: `Historique · ${this.exerciseName(id)}`,
        stats,
        week: weekLabel(h.week),
        rows,
      };
    },

    /**
     * Référence des charges : dernière séance NON allégée avec l'exercice (sinon la
     * dernière). Une séance « Forme basse » ne sert jamais de base à la suivante.
     */
    _refTime(exerciseId: string): LastPerformance<SetEntry> | null {
      const same = this._sameTemplateLast(exerciseId);
      if (same) return same.ref ?? same.last;
      this.lastTime(exerciseId); // remet le cache à jour si les séances ont changé
      const key = `ref:${exerciseId}`;
      if (!this._lastCache.has(key)) {
        this._lastCache.set(
          key,
          referencePerformance(rawOf(this.sessions), exerciseId, this.currentSession?.id),
        );
      }
      return this._lastCache.get(key) ?? null;
    },

    /**
     * Série de la dernière fois qui correspond à la prochaine série de travail, adaptée au
     * choix « Adapter la séance ? » comme le plan (adaptPlan). Séance allégée : la série
     * de référence (non allégée), −10 % — comme le pré-remplissage, « Même chose » ne
     * propose jamais la charge pleine. Programme publié : rien, chaque séance a ses charges.
     */
    _sameAsLast(entry: SessionExerciseEntry): SetEntry | null {
      if (entry.target?.plan) return null;
      const id = entry.exerciseId;
      const n = workSetsOf(entry.sets).length;
      const choice = this.adaptChoice();
      const from = this.isLightened() ? this._refTime(id) : this.lastTime(id);
      const set = from ? matchingLastSet(from.sets, n) : null;
      if (!set || choice === 'normal') return set;
      const inc = this.exercises.find((e) => e.id === id)?.incrementKg ?? 2.5;
      const plan = this._planFor(id);
      const lib = this._coachLib;
      // Exercice chronométré (pas de plan) : seule la charge est allégée.
      if (!plan || !lib) return choice === 'alleger_10' ? lightenSet(set, inc) : set;
      const p = lib.adaptPlan({ ...plan, weightKg: set.weightKg, reps: set.reps }, choice, {
        incrementKg: inc,
      });
      return { ...set, weightKg: p.weightKg, reps: p.reps };
    },

    /** « 42,5×8 » pour le bouton « Même chose » (vide sans historique). */
    sameAsLastLabel(entry: SessionExerciseEntry): string {
      const set = this._sameAsLast(entry);
      return set ? formatSetShort(set) : '';
    },

    /** Valide en un geste la série correspondante de la dernière fois. */
    repeatLast(entry: SessionExerciseEntry): void {
      const set = this._sameAsLast(entry);
      if (!set) return;
      this.draftWarmup = false;
      this.draft.weightKg = set.weightKg;
      if (this.isTimed(entry.exerciseId)) this._fillTimedDraft(entry.exerciseId, set);
      else this.draft.reps = set.reps;
      this.addSet(entry.exerciseId);
    },

    /**
     * Jamais fait : reps du modèle et charge légère selon le matériel, jamais la charge de
     * l'exercice d'avant (« Dips » s'ouvrait avec 40 kg de lest).
     */
    _firstDraft(entry: SessionExerciseEntry): { weightKg: number; reps: number } {
      const ex = this.exercises.find((e) => e.id === entry.exerciseId);
      const light = firstLoadKg(ex?.equipment);
      const oneSided = isOneSided(entry.exerciseId);
      // Un côté à la fois : la moitié de la charge des deux côtés, si elle est connue.
      const both = oneSided ? this._draftNow(otherSidesId(entry.exerciseId))?.weightKg : 0;
      return {
        weightKg: oneSided ? firstSideLoad(ex, both || light) : light,
        reps: entry.target?.reps ?? 8,
      };
    },

    /**
     * Pré-remplit charge et reps quand on arrive sur une nouvelle série de travail
     * (autre exercice, série validée). Valeurs tapées puis laissées pour un autre exercice :
     * retrouvées au retour.
     */
    _syncDraft(): void {
      const entry = this.currentEntries.find((e) => this.isActiveEntry(e.exerciseId));
      if (!entry || this.draftWarmup) return;
      const n = workSetsOf(entry.sets).length;
      const key = `${this.currentSession?.id}:${entry.exerciseId}:${n}`;
      if (key === this._draftKey) return;
      const { weightKg, reps } = this.draft;
      if (`${weightKg}:${reps}` !== this._draftFill)
        this._draftTyped[this._draftKey] = { weightKg, reps };
      // Clé vide : objectif ou adaptation changés, la proposition est à refaire.
      const typed = this._draftKey ? this._draftTyped[key] : undefined;
      this._draftKey = key;
      if (this.isTimed(entry.exerciseId)) {
        if (this.stopwatch && this.stopwatch.exerciseId !== entry.exerciseId) this.stopwatch = null;
        const last = this._sameAsLast(entry);
        if (last && isTimedSet(last)) this._fillTimedDraft(entry.exerciseId, last);
        else this._fillTimedDraft(entry.exerciseId, null);
        return;
      }
      // Série précédente du jour, sinon plan de charge (historique, fourchette, poids visé).
      const next = this._draftNow(entry.exerciseId) ?? this._firstDraft(entry);
      this._draftFill = `${next.weightKg}:${next.reps}`;
      Object.assign(this.draft, typed ?? next);
    },

    /** Pré-remplit durée, distance et charge (série de la dernière fois, ou vide). */
    _fillTimedDraft(exerciseId: string, set: SetEntry | null): void {
      const ex = this.exercises.find((e) => e.id === exerciseId) ?? { id: exerciseId };
      const dist = Number(set?.distanceM) || 0;
      this.draftDistUnit = dist >= 1000 ? 'km' : dist > 0 ? 'm' : defaultDistanceUnit(ex);
      this.draft.duration =
        Number(set?.durationSec) > 0 ? formatDuration(Number(set!.durationSec)) : '';
      this.draft.distance = distanceInputValue(dist, this.draftDistUnit);
      this.draft.weightKg = Number(set?.weightKg) || 0;
    },
  };
}

const num = (v: number): string => frNumber(Math.round(v)).replace(/[\u202f\u00a0]/g, ' ');

/** « Volume 960 kg » (charge), « 48 reps au total » (poids du corps), vide sinon. */
export function workLabel(work: number, unit: 'kg' | 'reps' | null): string {
  if (!(work > 0) || !unit) return '';
  return unit === 'kg' ? `Volume ${num(work)} kg` : `${num(work)} reps au total`;
}

/**
 * « Cette semaine : 2 400 kg · semaine dernière : 2 100 kg (+14 %) ». Pourcentage
 * seulement à nombre de séances égal ou supérieur (sinon une semaine entamée paraît
 * en baisse) ; vide sans séance sur les deux semaines.
 */
export function weekLabel(
  w: {
    unit: 'kg' | 'reps';
    thisWeek: number;
    lastWeek: number;
    thisCount: number;
    lastCount: number;
  } | null,
): string {
  if (!w) return '';
  const v = (x: number): string =>
    w.unit === 'kg' ? `${num(x)} kg` : plural(Math.round(x), 'rep');
  const pct =
    w.lastWeek > 0 && w.thisWeek > 0 && w.thisCount >= w.lastCount
      ? Math.round(((w.thisWeek - w.lastWeek) / w.lastWeek) * 100)
      : null;
  const delta = pct === null ? '' : ` (${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)} %)`;
  const now = w.thisCount ? v(w.thisWeek) : 'pas encore';
  const before = w.lastCount ? v(w.lastWeek) : 'aucune séance';
  return `Cette semaine : ${now} · semaine dernière : ${before}${delta}`;
}
