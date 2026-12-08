/**
 * Profil › « Apple Santé (via Raccourcis) » : état du dernier import, « Importer
 * maintenant », guide d'installation du raccourci (feuille), import chaque jour à
 * l'ouverture. Seulement dans l'app iPhone (ou le mode test du build E2E) : chargé à la
 * demande (LAZY_COMPONENTS) par le Profil après healthShortcutsAvailable().
 *
 * « Le raccourci n'a rien renvoyé » : 20 s après un import lancé ici (au retour dans l'app,
 * ou par un minuteur si l'app est restée ouverte), sans aucun retour de Raccourcis
 * (raccourci absent, mal nommé ou arrêté), un message renvoie vers le guide. Un retour en
 * échec (erreur, annulation, rien reçu) laisse « Dernier essai : échoué » sous le bouton.
 */
import { STORAGE_KEYS, lastImportLabel } from '@kinetic/core';
import {
  HEALTH_ATTEMPT_EVENT,
  importLaunchState,
  lastHealthImportAt,
  launchHealthImport,
  readShortcutPrefs,
  writeShortcutPrefs,
} from '../lib/health-shortcut';

/** Délai après un lancement manuel avant de conclure que rien n'est revenu. */
export const NO_RETURN_AFTER_MS = 20_000;
/** Le lien de retour arrive juste après le retour dans l'app : on attend un peu. */
const RETURN_GRACE_MS = 1500;

/** Adresse que le raccourci ouvre à la fin (guide, bouton « Copier »). */
export const HEALTH_RETURN_URL_TEXT = 'com.lamajoker.kinetic://open/sante?n=[n]&d=[texte encodé]';

/** Aucun retour de Raccourcis après un lancement manuel ? */
export function noReturnSuspected(
  manualAt: number | null,
  state: { at: string | null; answered: boolean },
  nowMs: number,
): boolean {
  if (manualAt === null || state.answered || !state.at) return false;
  // Un autre lancement (import automatique) a remplacé le nôtre : on ne conclut rien.
  if (Math.abs(Date.parse(state.at) - manualAt) > 5_000) return false;
  return nowMs - manualAt >= NO_RETURN_AFTER_MS;
}

export function healthShortcuts() {
  return {
    auto: false,
    lastImport: null as string | null,
    now: new Date(),
    busy: false,
    guideOpen: false,
    noReturn: false,
    /** Dernier retour du raccourci en échec (erreur, annulation, rien reçu). */
    lastFailed: false,
    /** Bouton de copie de l'adresse de retour : « Copier », « Copiée », « Copie impossible ». */
    copyLabel: 'Copier',
    _manualAt: null as number | null,
    _timer: 0 as ReturnType<typeof setTimeout> | 0,
    _noReturnTimer: 0 as ReturnType<typeof setTimeout> | 0,
    _onImport: null as (() => void) | null,
    _onVisible: null as (() => void) | null,

    init(): void {
      this.refresh();
      // Retour du raccourci traité (import réussi, ou essai réussi ou non) : état relu.
      this._onImport = () => {
        this.noReturn = false;
        this._manualAt = null;
        clearTimeout(this._noReturnTimer);
        this.refresh();
      };
      this._onVisible = () => {
        if (document.visibilityState !== 'visible') return;
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.checkReturn(), RETURN_GRACE_MS);
      };
      window.addEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onImport);
      window.addEventListener(HEALTH_ATTEMPT_EVENT, this._onImport);
      document.addEventListener('visibilitychange', this._onVisible);
    },

    destroy(): void {
      clearTimeout(this._timer);
      clearTimeout(this._noReturnTimer);
      if (this._onImport) {
        window.removeEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onImport);
        window.removeEventListener(HEALTH_ATTEMPT_EVENT, this._onImport);
      }
      if (this._onVisible) document.removeEventListener('visibilitychange', this._onVisible);
      this._onImport = this._onVisible = null;
    },

    refresh(): void {
      this.auto = readShortcutPrefs().auto;
      this.lastImport = lastHealthImportAt();
      this.lastFailed = importLaunchState().failed;
      this.now = new Date();
    },

    get importLabel(): string {
      return lastImportLabel(this.lastImport, this.now);
    },

    checkReturn(): void {
      this.refresh();
      this.noReturn = noReturnSuspected(this._manualAt, importLaunchState(), Date.now());
    },

    async importNow(): Promise<void> {
      if (this.busy) return;
      this.busy = true;
      this.noReturn = false;
      try {
        const now = new Date();
        if ((await launchHealthImport(now)) !== null) {
          this._manualAt = now.getTime();
          this.lastFailed = false;
          // App restée ouverte (retour avant 20 s, puis plus rien) : contrôle quand même.
          clearTimeout(this._noReturnTimer);
          this._noReturnTimer = setTimeout(
            () => this.checkReturn(),
            NO_RETURN_AFTER_MS + RETURN_GRACE_MS,
          );
        }
      } finally {
        this.busy = false;
      }
    },

    toggleAuto(event: Event): void {
      const on = (event.target as HTMLInputElement | null)?.checked === true;
      this.auto = on;
      writeShortcutPrefs({ ...readShortcutPrefs(), auto: on });
    },

    /** Copie l'adresse de retour (à coller dans « Ouvrir les URL » du raccourci). */
    async copyReturnUrl(): Promise<void> {
      try {
        await navigator.clipboard.writeText(HEALTH_RETURN_URL_TEXT);
        this.copyLabel = 'Copiée';
      } catch {
        this.copyLabel = 'Copie impossible';
      }
    },

    openGuide(): void {
      this.guideOpen = true;
    },
    closeGuide(): void {
      this.guideOpen = false;
    },
  };
}
