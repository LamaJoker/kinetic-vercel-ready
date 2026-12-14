/**
 * Coach transversal hors de Séances — composant Alpine chargé à la demande (LAZY_COMPONENTS) :
 *  - accueil : une ligne sous « Forme du jour » (titre de la synthèse, phrase courte,
 *    pastille discrète du niveau, « Pourquoi ? ») ;
 *  - Récupération : carte « Lecture croisée » (une ligne par famille : état, nature, source,
 *    fiabilité ; synthèse ; « Pourquoi ? »).
 * Même lecture que Séances (lib/coach, lot « core-coach ») et même feuille « Pourquoi ? »
 * (whyRows). Relue après un check-in ou un import de la montre. Textes fermés (x-text).
 */
import { STORAGE_KEYS, type CoachFamilleLigne, type Synthese } from '@kinetic/core';
import { getDeps } from '../deps';
import {
  LEVEL_DOT,
  coachCourt,
  coachFamilles,
  coachWhy,
  readCoachToday,
  whyRows,
  type WhyRow,
} from '../lib/coach';

const EVENTS = [STORAGE_KEYS.EVENT_CHECKIN_SAVED, STORAGE_KEYS.EVENT_HEALTH_IMPORTED];

export function coachCard() {
  return {
    s: null as Synthese | null,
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
        this.s = await readCoachToday(deps.storage, new Date());
      } catch (err) {
        console.warn('[coach] lecture indisponible :', err);
      }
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
