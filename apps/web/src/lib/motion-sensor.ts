/**
 * Accéléromètre du téléphone (événement web « devicemotion »), pour mesurer un angle
 * pendant un test de mobilité. Aucune dépendance : l'API web suffit dans la WebView
 * Android et dans WKWebView (iOS, après autorisation).
 */
import type { GravityVector } from '@kinetic/core';

type MotionPermission = () => Promise<'granted' | 'denied' | 'default'>;

/**
 * Demande l'accès aux capteurs de mouvement. À appeler en premier dans le geste de
 * l'utilisateur : iOS ne montre la demande que pendant un toucher. Android et les
 * navigateurs de bureau n'en demandent pas (true).
 */
export async function requestMotionPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return false;
  const ctor = window.DeviceMotionEvent as unknown as { requestPermission?: MotionPermission };
  if (typeof ctor.requestPermission !== 'function') return true;
  try {
    return (await ctor.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

/** Suit la gravité mesurée (m/s², axes de l'appareil). Renvoie la fonction d'arrêt. */
export function watchGravity(cb: (g: GravityVector, now: number) => void): () => void {
  const onMotion = (e: DeviceMotionEvent): void => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || a.z === null) return;
    cb({ x: a.x, y: a.y, z: a.z }, Date.now());
  };
  window.addEventListener('devicemotion', onMotion);
  return () => window.removeEventListener('devicemotion', onMotion);
}
