/**
 * Coach transversal hors de Séances — composant Alpine chargé à la demande (LAZY_COMPONENTS) :
 *  - accueil : le coach du jour, dans la carte de la séance (v9.99.6 : une décision, séance
 *    normale, allégée ou repos ; ce que feront les exercices ; « Pourquoi ? ») ;
 *  - Récupération : carte « Lecture croisée » (une ligne par famille : état, nature, source,
 *    fiabilité ; synthèse ; « Pourquoi ? »).
 * L'accueil reçoit la décision par l'événement `coach-day` (texte du bouton « Commencer »).
 * Récupération (`data-outcomes`) : « Bilan des conseils » (coach-outcomes, 90 jours).
 * Même lecture que Séances (lib/coach, lot « core-coach ») et même feuille « Pourquoi ? »
 * (whyRows). Relue après un check-in ou un import de la montre. Textes fermés (x-text).
 */
import {
  STORAGE_KEYS,
  type CoachFamilleLigne,
  type CoachOutcomeReport,
  type DayDecision,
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
  readDay,
  whyRows,
  type WhyRow,
} from '../lib/coach';

const EVENTS = [STORAGE_KEYS.EVENT_CHECKIN_SAVED, STORAGE_KEYS.EVENT_HEALTH_IMPORTED];

export function coachCard() {
  return {
    s: null as Synthese | null,
    outcomes: null as CoachOutcomeReport | null,
    whyOpen: false,
    /** Accueil : décision du jour, pour la séance affichée (`setTemplate`). */
    day: null as DayDecision | null,
    _templateId: '',
    _run: 0,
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
        const run = ++this._run;
        const s = await readCoachToday(deps.storage, now);
        const day = this._templateId ? await readDay(deps.storage, now, s, this._templateId) : null;
        // Séance affichée ou check-in changés entre-temps : une lecture plus récente suit.
        if (run !== this._run) return;
        this.s = s;
        if (this._templateId) this._setDay(day);
        const el = (this as unknown as { $el?: HTMLElement }).$el;
        if (el?.hasAttribute?.('data-outcomes'))
          this.outcomes = await readCoachOutcomes(deps.storage, now);
      } catch (err) {
        console.warn('[coach] lecture indisponible :', err);
      }
    },

    /** Accueil : la séance de la carte change (rotation, programme suivi). */
    setTemplate(id: string): void {
      if (!id || id === this._templateId) return;
      const first = this._templateId === '';
      this._templateId = id;
      // Première fois : la lecture lancée par init() la prend en compte.
      if (!first || this.s) void this.load();
    },
    _setDay(day: DayDecision | null): void {
      this.day = day;
      const el = (this as unknown as { $el?: HTMLElement }).$el;
      el?.dispatchEvent?.(new CustomEvent('coach-day', { detail: day, bubbles: true }));
    },
    get dayTitle(): string {
      return this.day?.titre ?? '';
    },
    get dayText(): string {
      return this.day?.texte ?? '';
    },
    get dayDot(): string {
      const calm = this.day?.verdict === 'normale' || this.day?.verdict === 'faite';
      return `h-2 w-2 flex-shrink-0 rounded-full ${calm ? 'bg-kinetic-teal' : 'bg-kinetic-gold'}`;
    },
    /** Séance normale malgré des signaux contradictoires ou qui durent : on le dit aussi. */
    get dayNote(): string {
      if (!this.s || !coachOnHome(this.s) || this.day?.conseil) return '';
      return this.s.professionnel ?? this.s.titre;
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
     * Carte « Lecture croisée », partie repliée : performance, montre, sommeil, ressenti,
     * contexte. La synthèse (interprétation, jamais une mesure) est au-dessus, toujours visible.
     */
    get familles(): CoachFamilleLigne[] {
      return this.s ? coachFamilles(this.s) : [];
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
