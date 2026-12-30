/**
 * Séances › avant et après la séance :
 *  - « Séance du jour » en tête de page : la même que l'accueil, avec la décision du coach ;
 *  - « Séance terminée » : ce qui a progressé et ce que le coach prévoit la prochaine fois.
 * Les moteurs sont chargés à la demande.
 */
import type { DayDecision, ProgramStamp, WrapRow } from '@kinetic/core';
import { getDeps } from '../../deps';
import { localDayKey } from '../../lib/derived-cache';
import { currentHistoryIdx, scrollAt } from '../../lib/nav-motion';
import { plural } from '../../lib/plural';
import { rawOf } from '../../lib/reactive-raw';
import { loadTemplates, saveTemplates } from '../../lib/training/storage';
import type { SessionPlan, WorkoutSession, WorkoutTemplate } from '../../lib/training/types';
import { notifyWriteFailed } from '../../lib/write-errors';
import type { SeancesPage } from '../seances.page';

/** Lignes du résumé affichées d'emblée. */
const WRAP_FIRST = 4;

/** Ce que montre la carte « Séance du jour ». */
export interface TodayCard {
  todayId: string;
  /**
   * Séance du programme : celle d'un jour sans modèle (son identifiant est son nom), ou celle
   * d'un programme publié, avec ses charges.
   */
  todayMade: SessionPlan | null;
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
  _todayFree(this: SeancesPage): boolean;
  todayWanted(this: SeancesPage): boolean;
  _today(this: SeancesPage): SessionPlan | null;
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
  _planAgain(this: SeancesPage, stamp: ProgramStamp): Promise<SessionPlan | null>;
  _loadWrap(this: SeancesPage, session: WorkoutSession): Promise<void>;
  wrapRows(this: SeancesPage): WrapRow[];
  wrapHidden(this: SeancesPage): number;
  wrapClass(row: WrapRow): string;
}

export function todaySlice(): TodaySlice {
  return {
    /** Rien en cours, et pas encore entraîné aujourd'hui. */
    _todayFree(this: SeancesPage): boolean {
      if (this.currentSession) return false;
      const today = localDayKey();
      return !this.sessions.some((s) => s.endedAt && localDayKey(new Date(s.startedAt)) === today);
    },
    /**
     * Carte « Séance du jour » : des modèles, ou un programme suivi. Vide tant qu'ils se lisent :
     * en arrivant après le reste, elle le poussait sous le doigt.
     */
    todayWanted(this: SeancesPage): boolean {
      return (this.reading || this.templates.length > 0 || !!this.todayMade) && this._todayFree();
    },
    _today(this: SeancesPage): SessionPlan | null {
      return this.todayMade ?? this.templates.find((t) => t.id === this.todayId) ?? null;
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
    /**
     * Avis du coach affiché, ou place réservée pendant sa lecture. Comme sur l'accueil, pas avant
     * une séance terminée : il n'a rien à dire, et sa place retirée faisait remonter le bouton.
     */
    todayCoach(this: SeancesPage): boolean {
      if (this.deload().offer) return false;
      const wait = !this.todayRead && (this.reading || this.hasFinishedSession);
      return wait || this.todayDay !== null;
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
      const session = this._today();
      if (!session || !this._start(session)) return;
      if (lighter && d) this.applyDayChoice(d.semaine ? 'semaine' : d.choix);
      else if (d?.conseil) this.applyDayChoice('normal');
    },
    /** `named` : appelée dès que la séance est connue ; l'avis du coach, plus long, suit. */
    async _loadToday(this: SeancesPage, named?: () => void): Promise<void> {
      if (!this._todayFree()) return;
      const run = ++this._todayRun;
      try {
        const [{ storage }, { todaySession }] = await Promise.all([
          getDeps(),
          import('../../lib/today-session'),
        ]);
        const next = await todaySession(storage);
        if (run !== this._todayRun) return;
        const session = next?.session;
        const id = session?.id ?? '';
        // Le modèle suffit, sauf si un programme publié y met ses exercices et ses charges.
        const made = session?.program || !this.templates.some((t) => t.id === id);
        const card = {
          todayId: id,
          todayWhen: next?.when ?? '',
          todayMade: made ? (session ?? null) : null,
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

    /** Séance d'un programme à refaire, avec ses charges du jour ; null : plus suivi, ou illisible. */
    async _planAgain(this: SeancesPage, stamp: ProgramStamp): Promise<SessionPlan | null> {
      try {
        const [{ storage }, { programSessionAgain }] = await Promise.all([
          getDeps(),
          import('../../lib/today-session'),
        ]);
        return await programSessionAgain(storage, stamp);
      } catch (err) {
        console.warn('[seances] charges du programme indisponibles :', err);
        return null;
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
