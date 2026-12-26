/**
 * PWA install — capture l'évènement `beforeinstallprompt` (Chrome/Android)
 * et propose une bannière custom. Pour iOS Safari, où il n'y a pas
 * d'évènement, on détecte le navigateur et on affiche une instruction
 * "Partager → Sur l'écran d'accueil".
 *
 * Persistance : si l'utilisateur clique "Plus tard", on n'affiche plus la
 * bannière pendant 14 jours.
 */

import { Capacitor } from '@capacitor/core';
import { STORAGE_KEYS } from '@kinetic/core';

const DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
/** Le temps d'un appui déjà décidé quand l'encart arrive : il va au bouton visé, dessous. */
const ARRIVAL_MS = 600;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;

export function initPwaInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
  });
}

/**
 * Appareil iOS / iPadOS et navigateur : 'safari', 'other' (Chrome, Firefox, Edge,
 * navigateur intégré d'une app…) ou null hors iOS. Les iPad récents s'annoncent
 * comme un Mac : on les reconnaît à l'écran tactile.
 */
export function iosBrowserKind(ua: string, maxTouchPoints = 0): 'safari' | 'other' | null {
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (!ios) return null;
  if (/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\//.test(ua)) return 'other';
  return /Safari/.test(ua) ? 'safari' : 'other';
}

function currentIosKind(): 'safari' | 'other' | null {
  if (typeof navigator === 'undefined') return null;
  return iosBrowserKind(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

/** Vrai sur iPhone / iPad quand Kinetic tourne dans le navigateur (pas installé). */
export function isIosWeb(): boolean {
  return currentIosKind() !== null && !isInstalled();
}

/** Application iPhone ou Android, ou site posé sur l'écran d'accueil. */
function isInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return true;
  // iOS legacy
  const navStandalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  if (navStandalone) return true;
  // Tous les autres
  try {
    return window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

function dismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PWA_INSTALL_DISMISSED);
    if (!raw) return false;
    const at = Number(raw);
    if (!Number.isFinite(at)) return false;
    return Date.now() - at < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

/**
 * pwaInstallPrompt — composant Alpine pour la bannière.
 *
 * Visibilité conditionnée à :
 *   - Pas déjà installé (application, ou site sur l'écran d'accueil)
 *   - Pas dismissé dans les 14 derniers jours
 *   - ET (deferredPrompt dispo OU iPhone / iPad)
 */
export function pwaInstallPrompt() {
  let pressing = false;
  return {
    visible: false,
    /** Vient d'apparaître : ne prend pas encore les appuis. */
    arriving: false,
    isIos: false,
    /** iOS hors Safari : le menu Partager peut manquer, on propose aussi Safari. */
    iosOther: false,
    /** Séance en cours : l'encart recouvrirait « + Série » et le minuteur de repos. */
    _busy: false,

    init(): void {
      window.addEventListener(STORAGE_KEYS.EVENT_ACTIVE_SESSION_CHANGED, (e: Event) => {
        const wasBusy = this._busy;
        this._busy = !!(e as CustomEvent<unknown>).detail;
        if (this._busy) this.visible = false;
        else if (wasBusy) this._evaluate();
      });
      for (const type of ['pointerdown', 'pointerup', 'pointercancel'])
        window.addEventListener(type, () => (pressing = type === 'pointerdown'), true);
      // Délai léger pour laisser le user atterir avant le pop-up
      setTimeout(() => this._evaluate(), 4000);
    },

    _evaluate(): void {
      if (this._busy || isInstalled()) return;
      if (dismissedRecently()) return;
      const kind = currentIosKind();
      this.isIos = kind !== null;
      this.iosOther = kind === 'other';
      if (!deferredPrompt && !this.isIos) return;
      this.arriving = true;
      this.visible = true;
      this._land();
    },

    /**
     * Prend les appuis, mais jamais au milieu d'un : commencé sur un bouton et relâché sur
     * l'encart, il ne faisait rien (« Séance libre » touché, aucune séance ouverte).
     */
    _land(): void {
      setTimeout(() => {
        if (pressing) this._land();
        else this.arriving = false;
      }, ARRIVAL_MS);
    },

    async install(): Promise<void> {
      if (!deferredPrompt) {
        // iOS : on n'a pas de prompt programmable, on laisse l'instruction visible
        return;
      }
      try {
        await deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (outcome === 'accepted') {
          this.visible = false;
        } else {
          this._markDismissed();
          this.visible = false;
        }
      } catch (err) {
        console.warn('[pwa] install prompt failed:', err);
        this.visible = false;
      }
    },

    dismiss(): void {
      this._markDismissed();
      this.visible = false;
    },

    _markDismissed(): void {
      try {
        localStorage.setItem(STORAGE_KEYS.PWA_INSTALL_DISMISSED, String(Date.now()));
      } catch {
        /* noop */
      }
    },
  };
}
