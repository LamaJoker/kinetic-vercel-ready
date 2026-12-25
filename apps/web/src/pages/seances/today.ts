/**
 * Séances › avant et après la séance :
 *  - « Séance du jour » en tête de page : la même que l'accueil, avec la décision du coach ;
 *  - « Séance terminée » : ce qui a progressé et ce que le coach prévoit la prochaine fois.
 * Les moteurs sont chargés à la demande.
 */
import type { DayDecision, WrapRow } from '@kinetic/core';
import { getDeps } from '../../deps';
import { localDayKey } from '../../lib/derived-cache';
import { currentHistoryIdx, scrollAt } from '../../lib/nav-motion';
import { plural } from '../../lib/plural';
import { rawOf } from '../../lib/reactive-raw';
import { loadTemplates, saveTemplates } from '../../lib/training/storage';
import type { WorkoutSession, WorkoutTemplate } from '../../lib/training/types';
import { notifyWriteFailed } from '../../lib/write-errors';
import type { SeancesPage } from '../seances.page';

/** Lignes du résumé affichées d'emblée. */
const WRAP_FIRST = 4;

/** Ce que montre la carte « Séance du jour ». */
export interface TodayCard {
  todayId: string;
  /** Séance du programme qui n'a pas encore son modèle (son identifiant est son nom). */
  todayMade: WorkoutTemplate | null;
  /** « demain », « vendredi » ; vide : la séance est pour aujourd'hui. */
  todayWhen: string;
  todayDay: DayDecision | null;
  /** Lecture finie (ou en échec) : la place réservée au conseil peut se refermer. */
  todayRead: boolean;
}

const UNREAD: TodayCard = {
  todayId: '',
  todayMade: null,
  todayWhen: '',
  todayDay: null,
  todayRead: false,
};

/** Carte de la dernière visite (session de l'app). */
let last = UNREAD;

/**
 * Carte au premier affichage. Lue après coup, elle grandit (nom ou jour sur deux lignes) : au
 * retour sur une page laissée plus bas, elle est là d'emblée et rien ne se décale. En haut de
 * page, seul le jour est repris : jamais le nom d'une séance qui aurait changé entre-temps.
 */
export function initialToday(): TodayCard {
  return scrollAt(currentHistoryIdx()) > 0 ? last : { ...UNREAD, todayWhen: last.todayWhen };
}

const TREND_CLASS: Readonly<Record<WrapRow['trend'], string>> = {
  mieux: 'text-kinetic-teal',
  premier: 'text-gray-300',
  pareil: 'text-gray-400',
  moins: 'text-gray-400',
};

/** Contrat écrit : `SeancesPage` se lit dans ses propres méthodes. */
export interface TodaySlice {
  todayWanted(this: SeancesPage): boolean;
  _today(this: SeancesPage): WorkoutTemplate | null;
  _keepToday(this: SeancesPage, template: WorkoutTemplate): void;
  todayKicker(this: SeancesPage): string;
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
  _loadToday(this: SeancesPage, named?: () => void): Promise<void>;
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
    _today(this: SeancesPage): WorkoutTemplate | null {
      return this.templates.find((t) => t.id === this.todayId) ?? this.todayMade;
    },
    /** Séance du programme sans modèle : il est créé quand elle démarre. */
    _keepToday(this: SeancesPage, template: WorkoutTemplate): void {
      this.templates = [...this.templates, template];
      this.todayId = template.id;
      this.todayMade = null;
      getDeps()
        .then(async ({ storage }) =>
          saveTemplates(storage, [...(await loadTemplates(storage)), template]),
        )
        .catch((err: unknown) => notifyWriteFailed('le modèle de la séance', err));
    },
    todayKicker(this: SeancesPage): string {
      return this.todayWhen ? `Prochaine séance : ${this.todayWhen}` : 'Séance du jour';
    },
    todayName(this: SeancesPage): string {
      return this._today()?.name ?? '';
    },
    todayDetail(this: SeancesPage): string {
      const list = this._today()?.exercises ?? [];
      const sets = list.reduce((n, e) => n + e.sets, 0);
      return list.length ? `${plural(list.length, 'exercice')}, ${plural(sets, 'série')}` : '';
    },
    /** Avis du coach affiché, ou place réservée pendant sa lecture. */
    todayCoach(this: SeancesPage): boolean {
      return !this.deload().offer && (this.todayDay !== null || !this.todayRead);
    },
    /** Corps à côté du nom : en corail ce que la séance travaille surtout, en jaune le reste. */
    paintToday(this: SeancesPage, box: HTMLElement): void {
      const lines = this._today()?.exercises;
      if (!lines) return;
      const exercises = rawOf(this.exercises);
      // Fichier absent, ou page quittée pendant son chargement : la séance se lit sans l'image.
      import('../../components/body-figure').then(
        (m) => m.showSession(box, lines, exercises),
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
    /** `named` : appelée dès que la séance est connue ; l'avis du coach, plus long, suit. */
    async _loadToday(this: SeancesPage, named?: () => void): Promise<void> {
      if (!this.todayWanted()) return;
      const run = ++this._todayRun;
      try {
        const [{ storage }, { todaySession }] = await Promise.all([
          getDeps(),
          import('../../lib/today-session'),
        ]);
        const next = await todaySession(storage);
        if (run !== this._todayRun) return;
        const id = next?.session.id ?? '';
        const card = {
          todayId: id,
          todayWhen: next?.when ?? '',
          todayMade: this.templates.some((t) => t.id === id) ? null : (next?.session ?? null),
        };
        Object.assign(this, card);
        named?.();
        const { readCoachToday, readDay } = await import('../../lib/coach');
        const now = new Date();
        const todayDay = await readDay(storage, now, await readCoachToday(storage, now), id);
        if (run !== this._todayRun) return;
        this.todayDay = todayDay;
        last = { ...card, todayDay, todayRead: true };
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
