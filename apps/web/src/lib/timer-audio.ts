/**
 * Bips des minuteurs (Web Audio, oscillateur court, sans fichier) et vibrations des
 * signaux. Partagé par les pages Minuteurs et Mobilité (lecteur guidé), chargées à la
 * demande : jamais importé par main.ts.
 *
 * Un seul contexte audio à la fois : créé au premier toucher (iOS n'autorise le son
 * qu'après un geste), fermé en quittant la page.
 */
import type { TimerCue } from '@kinetic/core';
import { hapticHeavy, hapticLight, hapticMedium, hapticSuccess } from './haptics';

let audio: AudioContext | null = null;

/** À appeler sur un geste (Démarrer) : iOS n'autorise le son qu'après un toucher. */
export function unlockAudio(): void {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}

/** Retour au premier plan : iOS suspend (« interrupted ») le contexte en arrière-plan. */
export function resumeAudio(): void {
  if (audio && audio.state !== 'running') void audio.resume().catch(() => undefined);
}

/** Quitter la page : plus aucun bip (y compris un bip différé) et contexte audio libéré. */
export function closeAudio(): void {
  const ctx = audio;
  audio = null;
  try {
    if (ctx) void ctx.close().catch(() => undefined);
  } catch {
    /* déjà fermé */
  }
}

/** Bip court : oscillateur sinus avec une enveloppe douce (pas de clic). */
export function beep(freq: number, ms: number): void {
  const ctx = audio;
  if (!ctx) return;
  try {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + ms / 1000 + 0.03);
  } catch {
    /* audio indisponible : on ignore */
  }
}

/** Son et vibration d'un signal du minuteur (`sound` = false : vibration seule). */
export function playCue(cue: TimerCue, sound: boolean): void {
  switch (cue.kind) {
    case 'count':
      if (sound) beep(660, 120);
      hapticLight();
      break;
    case 'work':
      if (sound) beep(990, 420);
      hapticHeavy();
      break;
    case 'rest':
      if (sound) beep(520, 380);
      hapticMedium();
      break;
    default:
      if (sound) {
        beep(880, 180);
        setTimeout(() => beep(1175, 420), 200);
      }
      hapticSuccess();
  }
}
