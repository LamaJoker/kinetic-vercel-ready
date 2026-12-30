/**
 * Page Séances — historique complet et évolution du modèle.
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { HISTORY_FIRST, HISTORY_PAGE, type HistorySection } from './shared';
import { loc } from '../../lib/num';
import { writeDevice } from '../../lib/device-store';
import {
  frDate,
  frNumber,
  HISTORY_ALL,
  type HistoryGrouping,
  STORAGE_KEYS,
  type TemplateMetric,
  type TemplatePeriod,
  filterByTemplate,
  groupByMonth,
  groupByTemplate,
  historyDateLabel,
  exerciseMetricTrend,
  frenchSessionName,
  metricValue,
  newestFirst,
  takeFromGroups,
  templateFacets,
  templateProgress,
  templateSummary,
} from '@kinetic/core';
import { type WorkoutSession } from '../../lib/training/types';
import { deleteSession as deleteSessionFromStorage } from '../../lib/training/storage';
import { getDeps } from '../../deps';
import { hapticLight } from '../../lib/haptics';
import { lineChart } from '../../lib/line-chart';
import { loadTrainingCalendar } from '../../lib/lazy-component';
import { localDayKey } from '../../lib/derived-cache';
import { notify } from '../../lib/notify';
import { plural } from '../../lib/plural';
import { currentHistoryIdx, scrollAt } from '../../lib/nav-motion';
import { bringIntoView } from '../../lib/scroll-guard';
import { rawOf } from '../../lib/reactive-raw';
import type { DerivedCache } from '../../lib/derived-cache';

/** Nombre de séances affichées à la dernière visite (session de l'app). */
let lastShown = HISTORY_FIRST;

/**
 * Séances à afficher d'emblée : un écran, sauf au retour sur une page laissée plus bas, qui
 * retrouve toute sa longueur d'un coup (sinon la hauteur se rétablit par paliers visibles).
 */
export function initialHistoryShown(): number {
  return scrollAt(currentHistoryIdx()) > 0 ? lastShown : HISTORY_FIRST;
}

export interface HistorySlice {
  historyFacets(this: SeancesPage): Array<{ key: string; text: string }>;
  historyFilterKey(this: SeancesPage): string;
  historyFilterPressed(this: SeancesPage, key: string): string;
  setHistoryFilter(this: SeancesPage, key: string): void;
  _restartHistory(this: SeancesPage): void;
  showHistoryBy(this: SeancesPage, group: HistoryGrouping): void;
  historyByPressed(this: SeancesPage, group: HistoryGrouping): string;
  _saveHistoryPrefs(this: SeancesPage): void;
  tplShown(this: SeancesPage): boolean;
  _tplData(this: SeancesPage): ReturnType<typeof templateProgress>;
  tplTitle(this: SeancesPage): string;
  setTplMetric(this: SeancesPage, key: TemplateMetric): void;
  tplMetricPressed(this: SeancesPage, key: string): string;
  setTplPeriod(this: SeancesPage, key: TemplatePeriod): void;
  tplPeriodPressed(this: SeancesPage, key: string): string;
  tplHeadline(this: SeancesPage): string;
  tplTrend(this: SeancesPage): string;
  tplNote(this: SeancesPage): string;
  _tplChart(this: SeancesPage): ReturnType<typeof lineChart>;
  tplSvg(this: SeancesPage): string;
  tplScrub(this: SeancesPage): ReturnType<typeof lineChart>['scrub'];
  tplExercises(this: SeancesPage): Array<{ id: string; name: string; text: string; cls: string }>;
  showTemplateProgress(this: SeancesPage, templateId: string): void;
  historyFiltered(this: SeancesPage): WorkoutSession[];
  _historySections(this: SeancesPage): HistorySection[];
  historySections(this: SeancesPage): HistorySection[];
  historyHasMore(this: SeancesPage): boolean;
  showMoreHistory(this: SeancesPage): void;
  sessionTypeLabel(this: SeancesPage, session: WorkoutSession): string;
  sessionTypeShown(this: SeancesPage, session: WorkoutSession): boolean;
  historyEmpty(this: SeancesPage): boolean;
  historyListShown(this: SeancesPage): boolean;
  setHistoryView(this: SeancesPage, view: 'list' | 'calendar'): void;
  historyViewPressed(this: SeancesPage, view: 'list' | 'calendar'): string;
  showSessionInList(this: SeancesPage, id: string): void;
  _revealHistorySession(this: SeancesPage, id: string): void;
  _openLinkedSession(this: SeancesPage): void;
  toggleSessionDetail(this: SeancesPage, id: string): void;
  askDeleteSession(this: SeancesPage, id: string): void;
  cancelDelete(this: SeancesPage): void;
  deleteSession(this: SeancesPage, id: string): Promise<void>;
  dateDay(this: SeancesPage, iso: string): string;
  dateMonth(this: SeancesPage, iso: string): string;
  formatDateLong(this: SeancesPage, iso: string): string;
  formatTime(this: SeancesPage, iso: string): string;
}

export function historySlice(records: DerivedCache): HistorySlice {
  return {
    /** Filtres « Tous · 87 », « Push A · 24 »… (modèles présents, par fréquence). */
    historyFacets(): Array<{ key: string; text: string }> {
      const sessions = rawOf(this.sessions);
      const templates = rawOf(this.templates);
      return records.get('history:facets', [sessions, templates], () => [
        { key: HISTORY_ALL, text: `Tous · ${sessions.length}` },
        ...templateFacets(sessions, templates).map((f) => ({
          key: f.key,
          text: `${f.label} · ${f.count}`,
        })),
      ]);
    },

    /** Filtre appliqué : celui mémorisé, ou « Tous » s'il n'a plus de séance. */
    historyFilterKey(): string {
      const key = this.historyFilter;
      return this.historyFacets().some((f) => f.key === key) ? key : HISTORY_ALL;
    },

    historyFilterPressed(key: string): string {
      return this.historyFilterKey() === key ? 'true' : 'false';
    },

    setHistoryFilter(key: string): void {
      if (key === this.historyFilterKey()) return;
      hapticLight();
      this.historyFilter = key;
      this._restartHistory();
      this._saveHistoryPrefs();
    },

    /** Regroupement choisi (liste) : « Par date » ou « Par modèle ». */
    showHistoryBy(group: HistoryGrouping): void {
      this.historyGroup = group;
      this._restartHistory();
      this.setHistoryView('list');
      this._saveHistoryPrefs();
    },

    historyByPressed(group: HistoryGrouping): string {
      return this.historyView === 'list' && this.historyGroup === group ? 'true' : 'false';
    },

    _saveHistoryPrefs(): void {
      writeDevice(
        STORAGE_KEYS.HISTORY_PREFS,
        JSON.stringify({ filter: this.historyFilter, group: this.historyGroup }),
      );
    },

    /** Carte affichée quand l'historique est filtré sur un modèle. */
    tplShown(): boolean {
      return this.historyFilterKey() !== HISTORY_ALL;
    },

    _tplData(): ReturnType<typeof templateProgress> {
      const list = this.historyFiltered();
      const period = this.tplPeriod;
      return records.get('tpl:progress', [list, period], () => templateProgress(list, period));
    },

    tplTitle(): string {
      const f = this.historyFacets().find((x) => x.key === this.historyFilterKey());
      return f ? `Évolution · ${f.text.replace(/ · \d+$/, '')}` : 'Évolution';
    },

    setTplMetric(key: TemplateMetric): void {
      this.tplMetric = key;
      hapticLight();
    },

    tplMetricPressed(key: string): string {
      return this.tplMetric === key ? 'true' : 'false';
    },

    setTplPeriod(key: TemplatePeriod): void {
      this.tplPeriod = key;
      hapticLight();
    },

    tplPeriodPressed(key: string): string {
      return this.tplPeriod === key ? 'true' : 'false';
    },

    /** « +12 % », « +0,4 » (RPE, points), « — » sous 2 séances. */
    tplHeadline(): string {
      const sum = templateSummary(this._tplData().points, this.tplMetric);
      if (!sum) return '—';
      const v = sum.delta;
      const n = `${v > 0 ? '+' : v < 0 ? '−' : ''}${String(Math.abs(v)).replace('.', ',')}`;
      return this.tplMetric === 'rpe' ? n : `${n} %`;
    },

    /** Couleur du bilan : progrès en vert, recul en rouge (RPE : neutre). */
    tplTrend(): string {
      const sum = templateSummary(this._tplData().points, this.tplMetric);
      if (!sum || this.tplMetric === 'rpe' || Math.abs(sum.delta) < 1) return 'text-gray-400';
      return sum.delta > 0 ? 'text-kinetic-teal' : 'text-kinetic-electric';
    },

    tplNote(): string {
      const sum = templateSummary(this._tplData().points, this.tplMetric);
      if (!sum) return 'Encore une séance de ce modèle sur la période pour voir ton évolution.';
      const what = {
        strength: 'Force estimée (e1RM) à exercices égaux',
        volume: 'Volume (kg × reps)',
        reps: 'Répétitions totales',
        rpe: 'RPE moyen (plus bas à charge égale = plus facile)',
      }[this.tplMetric];
      const span =
        sum.span > 1
          ? `${sum.span} dernières séances vs ${sum.span} premières`
          : 'dernière séance vs première';
      return `${what} : ${span}, sur ${sum.count} séances.`;
    },

    _tplChart(): ReturnType<typeof lineChart> {
      const points = this._tplData().points;
      const metric = this.tplMetric;
      return records.get('tpl:chart', [points, metric], () => {
        const unit = (v: number): string => {
          const n = loc(String(Math.round(v * 10) / 10));
          if (metric === 'strength') return `${v > 0 ? '+' : ''}${n} %`;
          if (metric === 'volume') return `${loc(String(Math.round(v)))} kg`;
          return metric === 'rpe' ? `RPE ${n}` : `${n} reps`;
        };
        const pts = points.flatMap((p) => {
          const y = metricValue(p, metric);
          return y === null
            ? []
            : [
                {
                  x: Date.parse(p.startedAt),
                  y,
                  label: `${this.dateDay(p.startedAt)} ${this.dateMonth(p.startedAt)}`,
                  value: unit(y),
                },
              ];
        });
        const tick = (v: number): string =>
          metric === 'volume' && v >= 1000
            ? `${loc(String(Math.round(v / 100) / 10))} t`
            : loc(String(Math.round(v * 10) / 10));
        return lineChart(pts, tick);
      });
    },

    tplSvg(): string {
      return this._tplChart().svg;
    },

    tplScrub(): ReturnType<typeof lineChart>['scrub'] {
      return this._tplChart().scrub;
    },

    /**
     * Par exercice, selon la mesure choisie (2 séances au moins) :
     * Force « 60 × 8 → 67,5 × 8 · +12 % » ; Volume « 1 440 kg → 1 620 kg · +12,5 % »
     * (reps totales au poids du corps) ; Reps « 24 reps → 27 reps · +12,5 % » ;
     * RPE « RPE 9 → 8,5 · −0,5 ».
     */
    tplExercises(): Array<{ id: string; name: string; text: string; cls: string }> {
      const metric = this.tplMetric;
      const set = (s: { weightKg: number; reps: number }): string =>
        s.weightKg > 0 ? `${loc(String(s.weightKg))} × ${s.reps}` : `${s.reps} reps`;
      const signed = (v: number): string =>
        `${v > 0 ? '+' : v < 0 ? '−' : ''}${loc(String(Math.abs(v)))}`;
      const num = (v: number): string => frNumber(v).replace(/[\u202f\u00a0]/g, ' ');
      return this._tplData().exercises.flatMap((e) => {
        const tr = exerciseMetricTrend(e, metric);
        if (!tr) return [];
        const text =
          tr.unit === 'set'
            ? `${set(e.first)} → ${set(e.last)} · ${signed(tr.delta)} %`
            : tr.unit === 'rpe'
              ? `RPE ${loc(String(tr.from))} → ${loc(String(tr.to))} · ${signed(tr.delta)}`
              : `${num(tr.from)} ${tr.unit} → ${num(tr.to)} ${tr.unit} · ${signed(tr.delta)} %`;
        const cls =
          tr.unit === 'rpe'
            ? 'text-gray-400'
            : tr.delta >= 1
              ? 'text-kinetic-teal'
              : tr.delta <= -1
                ? 'text-kinetic-electric'
                : 'text-gray-400';
        return [{ id: e.exerciseId, name: this.exerciseName(e.exerciseId), text, cls }];
      });
    },

    /** Menu d'un modèle › « Évolution » : historique filtré sur lui, carte à l'écran. */
    showTemplateProgress(templateId: string): void {
      this.showTemplates = false;
      this.historyFilter = `t:${templateId}`;
      this._restartHistory();
      this._saveHistoryPrefs();
      if (!this.tplShown()) {
        notify('info', 'Aucune séance faite avec ce modèle pour l’instant.');
        return;
      }
      bringIntoView('template-progress');
    },

    /** Séances du filtre, de la plus récente à la plus ancienne (liste et calendrier). */
    historyFiltered(): WorkoutSession[] {
      const sessions = rawOf(this.sessions);
      const templates = rawOf(this.templates);
      const key = this.historyFilterKey();
      return records.get('history:filtered', [sessions, templates, key], () =>
        newestFirst(filterByTemplate(sessions, templates, key)),
      );
    },

    /** Toutes les sections du filtre (non tronquées). */
    _historySections(): HistorySection[] {
      const list = this.historyFiltered();
      const templates = rawOf(this.templates);
      const group = this.historyGroup;
      const today = localDayKey();
      return records.get('history:sections', [list, templates, group, today], () =>
        group === 'template'
          ? groupByTemplate(list, templates).map((g) => ({
              ...g,
              meta: `· ${plural(g.count, 'séance')} · ${historyDateLabel(g.lastAt)}`,
            }))
          : groupByMonth(list).map((g) => ({ ...g, meta: `· ${plural(g.count, 'séance')}` })),
      );
    },

    /**
     * Sections affichées : les `historyShown` premières séances, plus la séance
     * passée en cours de saisie en tête (ouverte en modification).
     */
    historySections(): HistorySection[] {
      const all = this._historySections();
      const draft = this.editingIsNew ? this.editingSession : null;
      return records.get('history:shown', [all, this.historyShown, draft], () => {
        const shown = takeFromGroups(all, this.historyShown);
        return draft
          ? [
              { key: 'draft', label: 'Séance passée', meta: '· À enregistrer', sessions: [draft] },
              ...shown,
            ]
          : shown;
      });
    },

    historyHasMore(): boolean {
      return this.historyFiltered().length > this.historyShown;
    },

    /** Autre tri ou filtre : la liste repart d'un écran, son bas est de nouveau surveillé. */
    _restartHistory(): void {
      this.historyShown = HISTORY_FIRST;
      this._recheckHistoryEnd();
    },

    showMoreHistory(): void {
      this.historyShown += HISTORY_PAGE;
      lastShown = this.historyShown;
    },

    /** Modèle de la séance (« Poussée A », « Libre »…), pastille de chaque ligne. */
    sessionTypeLabel(session: WorkoutSession): string {
      return this._typeOf(session).label;
    },
    /** Il apprend autre chose que le nom ; « Push A », son nom d'avant la 10.22, dit la même chose. */
    sessionTypeShown(session: WorkoutSession): boolean {
      const label = this.sessionTypeLabel(session);
      return label !== session.name && label !== frenchSessionName(session.name);
    },

    /** Historique vide (aucune séance, aucune séance passée en cours de saisie). */
    historyEmpty(): boolean {
      return this.sessions.length === 0 && !this.editingIsNew;
    },

    historyListShown(): boolean {
      return !this.historyEmpty() && this.historyView === 'list';
    },

    setHistoryView(view: 'list' | 'calendar'): void {
      this.historyView = view;
      if (view !== 'calendar' || this.calendarReady) return;
      this.calendarError = false;
      loadTrainingCalendar().then(
        () => {
          this.calendarReady = true;
        },
        (err: unknown) => {
          console.warn('[seances] calendrier indisponible :', err);
          this.calendarError = true;
        },
      );
    },
    historyViewPressed(view: 'list' | 'calendar'): string {
      return this.historyView === view ? 'true' : 'false';
    },
    /** Depuis le calendrier : ouvre la séance dépliée dans la liste. */
    showSessionInList(id: string): void {
      if (this.expandedSessionId !== id) this.toggleSessionDetail(id);
      this._revealHistorySession(id);
    },

    /**
     * Amène une séance de l'historique à l'écran : liste affichée, filtre levé
     * s'il la cache, rendu progressif étendu jusqu'à elle, puis défilement.
     */
    _revealHistorySession(id: string): void {
      if (!this.historyFiltered().some((s) => s.id === id)) {
        this.historyFilter = HISTORY_ALL;
        this._saveHistoryPrefs();
      }
      const rank = this._historySections()
        .flatMap((g) => g.sessions)
        .findIndex((s) => s.id === id);
      if (rank >= this.historyShown) this.historyShown = rank + 1;
      this.historyView = 'list';
      bringIntoView(`history-${id}`);
    },

    /**
     * Lien direct « /seances?seance=<id> » (Records, Progression) : séance dépliée
     * dans l'historique, puis paramètre retiré de l'adresse. Id inconnu : simple avis.
     * « ?modele=<id> » (séance reçue, received-share.ts) : ce modèle, dans la liste dépliée.
     */
    _openLinkedSession(): void {
      const params = new URLSearchParams(window.location?.search ?? '');
      const model = params.get('modele');
      if (model) {
        window.history.replaceState(window.history.state, '', '/seances');
        this.showTemplates = true;
        // Liste dessinée une fois la page au calme (page-components.ts), déjà ou bientôt.
        const reveal = (): void => bringIntoView(`modele-${model}`, 'center');
        reveal();
        this.$watch?.('calm', reveal);
      }
      const id = params.get('seance');
      if (!id) return;
      window.history.replaceState(window.history.state, '', '/seances');
      if (!this.sessions.some((s) => s.id === id)) {
        notify('info', 'Séance introuvable');
        return;
      }
      this.expandedSessionId = id;
      this._revealHistorySession(id);
    },

    /** Bascule l'affichage détaillé d'une séance dans l'historique. */
    toggleSessionDetail(id: string): void {
      // La séance passée en cours de saisie reste ouverte (« Annuler » pour l'abandonner).
      if (this.editingIsNew && this.editingSession?.id === id) return;
      if (this.editingSession) this.cancelEditSession();
      this.expandedSessionId = this.expandedSessionId === id ? null : id;
    },

    /** Demande de confirmation avant suppression. */
    askDeleteSession(id: string): void {
      this.confirmDeleteId = id;
    },

    cancelDelete(): void {
      this.confirmDeleteId = null;
    },

    /** Supprime définitivement une séance et persiste. */
    async deleteSession(id: string): Promise<void> {
      if (this.deletingSession) return;
      this.deletingSession = true;
      try {
        const deps = await getDeps();
        const next = rawOf(this.sessions).filter((s) => s.id !== id);
        await deleteSessionFromStorage(deps.storage, id);
        // Amis : la séance publiée est retirée (lib/friends/auto-publish.ts).
        window.dispatchEvent(
          new CustomEvent(STORAGE_KEYS.EVENT_SESSION_DELETED, { detail: { id } }),
        );
        this.sessions = next;
        this.confirmDeleteId = null;
        this.expandedSessionId = null;
        notify('success', 'Séance supprimée.');
      } catch (err) {
        console.error('[seances] deleteSession failed:', err);
        notify('error', 'Échec de la suppression.');
      } finally {
        this.deletingSession = false;
      }
    },

    /** Jour du mois (« 14 ») pour la pastille de date de l'historique. */
    dateDay(iso: string): string {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? '' : String(d.getDate());
    },

    /** Mois abrégé (« nov. ») pour la pastille de date de l'historique. */
    dateMonth(iso: string): string {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? '' : frDate(d, { month: 'short' });
    },

    /** Date au format long pour l'entête de détail. */
    formatDateLong(iso: string): string {
      try {
        return frDate(new Date(iso), {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });
      } catch {
        return iso;
      }
    },

    /** Heure HH:mm. */
    formatTime(iso: string): string {
      try {
        const d = new Date(iso);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      } catch {
        return '';
      }
    },
  };
}
