/**
 * Profil › « Apple Santé (via Raccourcis) » : état du dernier import, « Importer
 * maintenant », guide d'installation des raccourcis (feuille, ou lien iCloud une fois
 * publié), import chaque jour à l'ouverture, envoi des pesées à Santé (« Kinetic Pesée »). Seulement dans l'app iPhone (ou le mode test du build E2E) : chargé à la
 * demande (LAZY_COMPONENTS) par le Profil après healthShortcutsAvailable().
 *
 * « Le raccourci n'a rien renvoyé » : 20 s après un import lancé ici (au retour dans l'app,
 * ou par un minuteur si l'app est restée ouverte), sans aucun retour de Raccourcis
 * (raccourci absent, mal nommé ou arrêté), un message renvoie vers le guide. Un retour en
 * échec (erreur, annulation, rien reçu) laisse « Dernier essai : échoué » sous le bouton.
 */
import {
  HEALTH_SHORTCUT_ICLOUD_URL,
  HEALTH_WEIGHT_SHORTCUT_ICLOUD_URL,
  STORAGE_KEYS,
  icloudShortcutLink,
  lastImportLabel,
} from '@kinetic/core';
import { healthEnabled, healthPlatform } from '../lib/health';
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
/** Adresse que « Kinetic Pesée » ouvre à la fin. */
export const HEALTH_WEIGHT_RETURN_URL_TEXT = 'com.lamajoker.kinetic://open/sante-pesee?n=[n]&ok=1';

/** Copie une adresse du guide ; renvoie le texte du bouton. */
async function copyText(text: string): Promise<string> {
  try {
    await navigator.clipboard.writeText(text);
    return 'Copiée';
  } catch {
    return 'Copie impossible';
  }
}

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
    sendWeights: false,
    /** IPA d'essai avec Apple Santé activé (accès HealthKit) : les pesées y partent déjà. */
    weightsByPlugin: false,
    lastImport: null as string | null,
    now: new Date(),
    busy: false,
    guideOpen: false,
    noReturn: false,
    /** Dernier retour du raccourci en échec (erreur, annulation, rien reçu). */
    lastFailed: false,
    /** Bouton de copie de l'adresse de retour : « Copier », « Copiée », « Copie impossible ». */
    copyLabel: 'Copier',
    copyWeightLabel: 'Copier',
    _manualAt: null as number | null,
    _timer: 0 as ReturnType<typeof setTimeout> | 0,
    _noReturnTimer: 0 as ReturnType<typeof setTimeout> | 0,
    _onImport: null as (() => void) | null,
    _onVisible: null as (() => void) | null,

    init(): void {
      // AltStore gratuit : plugin présent mais accès refusé (Apple Santé non activé).
      this.weightsByPlugin = healthPlatform() === 'ios' && healthEnabled();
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
      const prefs = readShortcutPrefs();
      this.auto = prefs.auto;
      this.sendWeights = prefs.sendWeights && !this.weightsByPlugin;
      this.lastImport = lastHealthImportAt();
      this.lastFailed = importLaunchState().failed;
      this.now = new Date();
    },

    get importLabel(): string {
      const label = lastImportLabel(this.lastImport, this.now);
      return this.lastImport ? label : `${label} : installe d'abord le raccourci (ci-dessous).`;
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

    get weightsHint(): string {
      return this.weightsByPlugin
        ? 'Déjà envoyées par Apple Santé.'
        : "À chaque pesée, Kinetic l'écrit dans Santé avec le raccourci «\u00a0Kinetic Pesée\u00a0» (Raccourcis s'ouvre une seconde).";
    },

    toggleWeights(event: Event): void {
      const on = (event.target as HTMLInputElement | null)?.checked === true;
      this.sendWeights = on && !this.weightsByPlugin;
      writeShortcutPrefs({ ...readShortcutPrefs(), sendWeights: this.sendWeights });
    },

    /** Lien iCloud de « Kinetic Pesée » s'il est publié, sinon vide (étapes du guide). */
    get weightIcloud(): string {
      return icloudShortcutLink(HEALTH_WEIGHT_SHORTCUT_ICLOUD_URL) ?? '';
    },

    /** « Installer le raccourci » : lien iCloud s'il est publié, sinon le guide. */
    installShortcut(): void {
      const url = icloudShortcutLink(HEALTH_SHORTCUT_ICLOUD_URL);
      if (url) window.open(url, '_blank', 'noopener');
      else this.openGuide();
    },

    installWeightShortcut(): void {
      if (this.weightIcloud) window.open(this.weightIcloud, '_blank', 'noopener');
    },

    /** Copie l'adresse de retour (à coller dans « Ouvrir les URL » du raccourci). */
    async copyReturnUrl(): Promise<void> {
      this.copyLabel = await copyText(HEALTH_RETURN_URL_TEXT);
    },
    async copyWeightUrl(): Promise<void> {
      this.copyWeightLabel = await copyText(HEALTH_WEIGHT_RETURN_URL_TEXT);
    },

    openGuide(): void {
      this.guideOpen = true;
    },
    closeGuide(): void {
      this.guideOpen = false;
    },
  };
}
