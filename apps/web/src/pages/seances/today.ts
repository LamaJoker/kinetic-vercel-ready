/**
 * Séances › avant et après la séance :
 *  - « Séance du jour » en tête de page : la même que l'accueil, avec la décision du coach ;
 *  - « Séance terminée » : ce qui a progressé et ce que le coach prévoit la prochaine fois.
 * Les moteurs sont chargés à la demande.
 */
import { plannedRegions, type WrapRow } from '@kinetic/core';
import { getDeps } from '../../deps';
import { localDayKey } from '../../lib/derived-cache';
import { rawOf } from '../../lib/reactive-raw';
import type { WorkoutSession } from '../../lib/training/types';
import type { SeancesPage } from '../seances.page';

/** Lignes du résumé affichées d'emblée. */
const WRAP_FIRST = 4;

const TREND_CLASS: Readonly<Record<WrapRow['trend'], string>> = {
  mieux: 'text-kinetic-teal',
  premier: 'text-gray-300',
  pareil: 'text-gray-400',
  moins: 'text-gray-400',
};

/** Contrat écrit : `SeancesPage` se lit dans ses propres méthodes. */
export interface TodaySlice {
  todayWanted(this: SeancesPage): boolean;
  todayName(this: SeancesPage): string;
  todayDetail(this: SeancesPage): string;
  todayCoach(this: SeancesPage): boolean;
  paintToday(this: SeancesPage, box: HTMLElement): void;
  todayLighter(this: SeancesPage): boolean;
  todayLabel(this: SeancesPage): string;
  todayTitle(this: SeancesPage): string;
  todayText(this: SeancesPage): string;
  todayDot(this: SeancesPage): string;
  startTodaySession(this: SeancesPage, follow: boolean): void;
  _loadToday(this: SeancesPage): Promise<void>;
  _loadWrap(this: SeancesPage, session: WorkoutSession): Promise<void>;
  wrapRows(this: SeancesPage): WrapRow[];
  wrapHidden(this: SeancesPage): number;
  wrapClass(row: WrapRow): string;
}

export function todaySlice(): TodaySlice {
  return {
    /** Carte « Séance du jour » : rien en cours, des modèles, pas encore entraîné aujourd'hui. */
    todayWanted(this: SeancesPage): boolean {
      if (this.currentSession || this.loading || !this.templates.length) return false;
      const today = localDayKey();
      return !this.sessions.some((s) => s.endedAt && localDayKey(new Date(s.startedAt)) === today);
    },
    todayName(this: SeancesPage): string {
      return this.templates.find((t) => t.id === this.todayId)?.name ?? '';
    },
    todayDetail(this: SeancesPage): string {
      const list = this.templates.find((t) => t.id === this.todayId)?.exercises ?? [];
      const sets = list.reduce((n, e) => n + e.sets, 0);
      return list.length ? `${list.length} exercices, ${sets} séries` : '';
    },
    /** Avis du coach affiché, ou place réservée pendant sa lecture. */
    todayCoach(this: SeancesPage): boolean {
      return !this.deload().offer && (this.todayDay !== null || !this.todayRead);
    },
    /** Corps à côté du nom : en corail ce que la séance travaille surtout, en jaune le reste. */
    paintToday(this: SeancesPage, box: HTMLElement): void {
      const lines = this.templates.find((t) => t.id === this.todayId)?.exercises;
      if (!lines) return;
      const muscles = new Map(rawOf(this.exercises).map((e) => [e.id, e.muscles]));
      const regions = plannedRegions(lines, (id) => muscles.get(id) ?? []);
      const named = (main: boolean) =>
        regions.flatMap((r) => (r.main === main ? [r.label.toLowerCase()] : [])).join(', ');
      const view = {
        tones: Object.fromEntries(regions.map((r) => [r.key, r.main ? 4 : 3])),
        label: `Muscles de la séance : ${named(true)}${named(false) && ` ; aussi ${named(false)}`}`,
      } as const;
      // Fichier absent, ou page quittée pendant son chargement : la séance se lit sans l'image.
      import('../../components/body-figure').then(
        (m) => m.showBody(box, view),
        () => undefined,
      );
    },
    /** Conseil d'alléger suivi par le bouton principal (comme l'accueil). */
    todayLighter(this: SeancesPage): boolean {
      return this.todayDay?.conseil === true && this.todayDay.verdict === 'allegee';
    },
    todayLabel(this: SeancesPage): string {
      return this.todayLighter() ? 'Commencer la séance allégée' : 'Commencer la séance';
    },
    todayTitle(this: SeancesPage): string {
      return this.todayDay?.titre ?? '';
    },
    todayText(this: SeancesPage): string {
      return this.todayDay?.texte ?? '';
    },
    todayDot(this: SeancesPage): string {
      return this.todayDay?.verdict === 'normale' ? 'bg-kinetic-teal' : 'bg-kinetic-gold';
    },
    startTodaySession(this: SeancesPage, follow: boolean): void {
      const d = this.todayDay;
      const lighter = follow && this.todayLighter();
      if (!this.startFromTemplate(this.todayId)) return;
      if (lighter && d) this.applyDayChoice(d.semaine ? 'semaine' : d.choix);
      else if (d?.conseil) this.applyDayChoice('normal');
    },
    async _loadToday(this: SeancesPage): Promise<void> {
      if (!this.todayWanted()) return;
      const run = ++this._todayRun;
      try {
        const [{ storage }, { todayTemplateId }] = await Promise.all([
          getDeps(),
          import('../../lib/today-session'),
        ]);
        const id = (await todayTemplateId(storage)) ?? '';
        if (run !== this._todayRun) return;
        this.todayId = id;
        const { readCoachToday, readDay } = await import('../../lib/coach');
        const now = new Date();
        const day = await readDay(storage, now, await readCoachToday(storage, now), id);
        if (run === this._todayRun) this.todayDay = day;
      } catch (err) {
        console.warn('[seances] séance du jour indisponible :', err);
      } finally {
        if (run === this._todayRun) this.todayRead = true;
      }
    },

    async _loadWrap(this: SeancesPage, session: WorkoutSession): Promise<void> {
      this.wrap = null;
      this.wrapAll = false;
      try {
        const { wrapOf } = await import('../../lib/session-wrap');
        const wrap = wrapOf(session, {
          sessions: rawOf(this.sessions),
          exercises: rawOf(this.exercises),
          templates: rawOf(this.templates),
          loadCaps: this.loadCaps,
          dismissed: this.plateauDismissed,
        });
        if (this.justSavedSessionId === session.id) this.wrap = wrap;
      } catch (err) {
        console.warn('[seances] résumé de séance indisponible :', err);
      }
    },
    wrapRows(this: SeancesPage): WrapRow[] {
      const rows = this.wrap?.rows ?? [];
      return this.wrapAll ? rows : rows.slice(0, WRAP_FIRST);
    },
    wrapHidden(this: SeancesPage): number {
      return (this.wrap?.rows.length ?? 0) - this.wrapRows().length;
    },
    wrapClass(row: WrapRow): string {
      return TREND_CLASS[row.trend];
    },
  };
}
