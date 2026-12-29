/**
 * Taille du texte : celle du téléphone, ou le réglage Profil › Préférences.
 *
 * Toutes les mesures Tailwind sont en rem : régler la taille de police de <html>
 * agrandit texte ET espacements, sans casser les proportions (bornes : text-size.domain.ts ;
 * ce qui ne grandit pas autant : styles/text-size.css).
 *
 * - iPhone : `font: -apple-system-body` donne la taille choisie dans Réglages ›
 *   Accessibilité › Affichage et taille du texte ; on la lit sur un élément témoin.
 * - App Android : la vue web agrandissait d'elle-même tout le texte, même celui de la barre du
 *   bas. KineticTextSizePlugin.java coupe ce zoom et donne l'échelle du téléphone.
 *
 * Appelé au démarrage (main.ts), avant le premier rendu ; relu au retour au premier plan.
 */
import {
  STORAGE_KEYS,
  parseTextSizePref,
  textBaseCss,
  textBasePx,
  type TextSizePref,
} from '@kinetic/core';
import { readDevice, writeDevice } from './device-store';

export function getTextSizePref(): TextSizePref {
  return parseTextSizePref(readDevice(STORAGE_KEYS.TEXT_SIZE));
}

/** iPhone / iPad (Safari, WKWebView). Sur Mac, `-apple-system-body` ne suit pas Dynamic Type. */
export function isAppleTouchDevice(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): boolean {
  return (
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1)
  );
}

/** Taille de `-apple-system-body` au réglage iOS par défaut (« Grand »). */
const APPLE_BODY_DEFAULT_PX = 17;

/** Taille du texte réglée sur le téléphone (1 = normale), ou null si on ne la connaît pas. */
export function readPhoneScale(): number | null {
  try {
    // Posé par l'app Android avant le chargement de la page.
    const android = (window as Window & { KineticTextSize?: { scale(): number } }).KineticTextSize;
    if (android) return android.scale();
    if (typeof navigator === 'undefined' || !isAppleTouchDevice(navigator)) return null;
    if (typeof CSS === 'undefined' || !CSS.supports('font', '-apple-system-body')) return null;
    const probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;';
    probe.style.font = '-apple-system-body';
    document.body.appendChild(probe);
    const px = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    return Number.isFinite(px) ? px / APPLE_BODY_DEFAULT_PX : null;
  } catch {
    return null;
  }
}

/** Applique la taille de base sur <html> (data-text-size pour les ajustements CSS). */
export function applyTextSize(pref: TextSizePref = getTextSizePref()): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const px = textBasePx(
    pref,
    pref === 'system' ? readPhoneScale() : null,
    Math.min(screen.width, screen.height),
  );
  root.style.fontSize = textBaseCss(px);
  root.dataset.textSize = px !== null && px >= 18.5 ? 'xl' : px !== null && px >= 17 ? 'l' : 'n';
}

export function setTextSizePref(pref: TextSizePref): void {
  writeDevice(STORAGE_KEYS.TEXT_SIZE, pref);
  applyTextSize(pref);
}

let listening = false;

export function initTextSize(): void {
  applyTextSize();
  if (listening || typeof document === 'undefined') return;
  listening = true;
  // Réglage changé pendant que l'app était en arrière-plan, ou par-dessus elle (réglages
  // rapides d'Android : l'événement vient de KineticTextSizePlugin.java).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') applyTextSize();
  });
  window.addEventListener(STORAGE_KEYS.EVENT_PHONE_TEXT_SIZE, () => applyTextSize());
}
