/**
 * Coach transversal hors de Séances — composant Alpine chargé à la demande (LAZY_COMPONENTS) :
 *  - accueil : une ligne sous « Forme du jour » (titre de la synthèse, phrase courte,
 *    pastille discrète du niveau, « Pourquoi ? ») ;
 *  - Récupération : carte « Lecture croisée » (une ligne par famille : état, nature, source,
 *    fiabilité ; synthèse ; « Pourquoi ? »).
 * Accueil : la ligne n'apparaît que si elle change quelque chose (`coachOnHome`, v9.52.0).
 * Récupération (`data-outcomes`) : « Bilan des conseils » (coach-outcomes, 90 jours).
 * Même lecture que Séances (lib/coach, lot « core-coach ») et même feuille « Pourquoi ? »
 * (whyRows). Relue après un check-in ou un import de la montre. Textes fermés (x-text).
 */
import {
  STORAGE_KEYS,
  type CoachFamilleLigne,
  type CoachOutcomeReport,
  type Synthese,
} from '@kinetic/core';
import { getDeps } from '../deps';
import {
  LEVEL_DOT,
  coachCourt,
  coachFamilles,
  coachOnHome,
  coachOutcomeLines,
  coachOutcomeVerdict,
  coachWhy,
  readCoachOutcomes,
  readCoachToday,
  whyRows,
  type WhyRow,
} from '../lib/coach';

const EVENTS = [STORAGE_KEYS.EVENT_CHECKIN_SAVED, STORAGE_KEYS.EVENT_HEALTH_IMPORTED];

export function coachCard() {
  return {
    s: null as Synthese | null,
    outcomes: null as CoachOutcomeReport | null,
    whyOpen: false,
    _onChange: null as (() => void) | null,

    async init(): Promise<void> {
      this._onChange = () => void this.load();
      for (const e of EVENTS) window.addEventListener(e, this._onChange);
      await this.load();
    },

    destroy(): void {
      if (this._onChange) for (const e of EVENTS) window.removeEventListener(e, this._onChange);
      this._onChange = null;
    },

    async load(): Promise<void> {
      try {
        const deps = await getDeps();
        const now = new Date();
        this.s = await readCoachToday(deps.storage, now);
        const el = (this as unknown as { $el?: HTMLElement }).$el;
        if (el?.hasAttribute?.('data-outcomes'))
          this.outcomes = await readCoachOutcomes(deps.storage, now);
      } catch (err) {
        console.warn('[coach] lecture indisponible :', err);
      }
    },

    /** Accueil : la ligne n'apparaît que si elle change quelque chose. */
    get onHome(): boolean {
      return this.s !== null && coachOnHome(this.s);
    },
    /** Bilan des conseils (Récupération) : vide tant qu'aucun jour n'est gardé. */
    get bilan(): string[] {
      return this.outcomes ? coachOutcomeLines(this.outcomes) : [];
    },
    get verdict(): string {
      return (this.outcomes && coachOutcomeVerdict(this.outcomes)) ?? '';
    },

    get titre(): string {
      return this.s?.titre ?? '';
    },
    get court(): string {
      return this.s ? coachCourt(this.s) : '';
    },
    get dot(): string {
      return `h-2 w-2 flex-shrink-0 rounded-full ${this.s ? LEVEL_DOT[this.s.niveau] : ''}`;
    },
    /**
     * Carte « Lecture croisée » : performance, montre, sommeil, ressenti, contexte, puis la
     * synthèse (interprétation de Kinetic, jamais une mesure).
     */
    get familles(): Array<Omit<CoachFamilleLigne, 'key'> & { key: string }> {
      const s = this.s;
      if (!s) return [];
      return [
        ...coachFamilles(s),
        { key: 'synthese', titre: 'Interprétation de Kinetic', etat: s.titre, tags: coachCourt(s) },
      ];
    },

    openWhy(): void {
      this.whyOpen = true;
    },
    closeWhy(): void {
      this.whyOpen = false;
    },
    /** Lignes de la feuille « Pourquoi ? » (null : fermée). */
    get why(): WhyRow[] | null {
      return this.whyOpen && this.s ? whyRows(coachWhy(this.s)) : null;
    },
  };
}
