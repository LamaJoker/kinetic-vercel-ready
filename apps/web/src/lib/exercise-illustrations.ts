/**
 * Schémas d'exercices : fichiers statiques `public/exercises/<nom>.svg`
 * (générés par scripts/generate-exercise-illustrations.mjs), téléchargés au
 * premier affichage puis gardés en mémoire. Rien dans le JS initial : ce
 * module n'est importé que par la page Séances.
 *
 * Le SVG est inséré dans la page (directive x-svg, liste fermée d'éléments)
 * pour que exercise-illustrations.css (.k-ill) lui applique les couleurs du thème. Pas
 * d'illustration → chaîne vide, rien n'est affiché.
 */
import { bothSidesId } from '@kinetic/core';
import './exercise-illustrations.css';

/**
 * Identifiant d'exercice du catalogue → nom du schéma. Tout le catalogue est couvert. Deux
 * exercices ne partagent un schéma que si la silhouette est la même (prise, tempo, pause).
 */
export const EXERCISE_ILLUSTRATIONS: Readonly<Record<string, string>> = {
  // Jambes
  sq: 'squat',
  box_sq: 'box-squat',
  pause_sq: 'squat',
  fsq: 'front-squat',
  zercher: 'zercher-squat',
  gobsquat: 'goblet-squat',
  hacksquat: 'hack-squat',
  lunges: 'lunge',
  rev_lunge: 'lunge',
  bss: 'bulgarian-split-squat',
  pistol: 'pistol-squat',
  stepup: 'step-up',
  legpress: 'leg-press',
  legcurl: 'leg-curl',
  legext: 'leg-extension',
  calfraise: 'calf-raise',
  seatedcalf: 'seated-calf',
  hipthrust: 'hip-thrust',
  abductor: 'hip-abductor',
  adductor: 'hip-adductor',
  glute_kick: 'glute-kickback',
  cable_glute: 'cable-glute-kickback',
  nordicham: 'nordic-curl',
  // Charnière de hanche
  dl: 'deadlift',
  sumo: 'sumo-deadlift',
  trap_dl: 'trap-bar-deadlift',
  rack_pull: 'rack-pull',
  rdl: 'romanian-deadlift',
  slrdl: 'single-leg-rdl',
  goodmorning: 'good-morning',
  pull_through: 'cable-pull-through',
  back_ext: 'back-extension',
  hyper_ext: 'back-extension',
  kettleswing: 'kettlebell-swing',
  // Poussée
  bp: 'bench-press',
  cgbp: 'bench-press',
  declinebp: 'decline-press',
  floor_press: 'floor-press',
  ibp: 'incline-press',
  dbibp: 'incline-dumbbell',
  dbbp: 'dumbbell-bench',
  chest_mach: 'machine-chest-press',
  db_fly: 'dumbbell-fly',
  fly: 'cable-fly',
  lowfly: 'low-cable-fly',
  highfly: 'high-cable-fly',
  pecdeck: 'pec-deck',
  pushup: 'push-up',
  dip: 'dips',
  ring_dip: 'ring-dip',
  ohp: 'overhead-press',
  pushpress: 'push-press',
  log_press: 'log-press',
  db_ohp: 'dumbbell-press',
  arnold: 'dumbbell-press',
  machohp: 'machine-shoulder-press',
  kb_press: 'kettlebell-press',
  landmine_p: 'landmine-press',
  hspu: 'handstand-push-up',
  // Épaules
  latraise: 'lateral-raise',
  cableleraise: 'cable-lateral-raise',
  frontraise: 'front-raise',
  rearraise: 'rear-delt-fly',
  upright: 'upright-row',
  db_ext_rot: 'external-rotation',
  cable_ext: 'cable-external-rotation',
  facepull: 'face-pull',
  shrug: 'shrug',
  // Tirage
  pullup: 'pull-up',
  ctb: 'pull-up',
  muscleup: 'muscle-up',
  lat: 'lat-pulldown',
  strpulldown: 'straight-arm-pulldown',
  row: 'barbell-row',
  pendlay: 'pendlay-row',
  tbrow: 't-bar-row',
  landmine_r: 't-bar-row',
  sarow: 'one-arm-row',
  chestRow: 'chest-supported-row',
  cableRow: 'seated-row',
  invrow: 'inverted-row',
  ring_row: 'ring-row',
  pullover: 'pullover',
  // Bras
  curl: 'curl',
  hammercurl: 'hammer-curl',
  zottman: 'curl',
  rev_curl: 'curl',
  inclinecurl: 'incline-curl',
  conccurl: 'concentration-curl',
  preachercurl: 'preacher-curl',
  cablebicurl: 'cable-curl',
  triext: 'triceps-pushdown',
  skull: 'skull-crusher',
  jm_press: 'jm-press',
  ohtriext: 'overhead-triceps',
  kickback: 'triceps-kickback',
  // Gainage
  plank: 'plank',
  sideplan: 'side-plank',
  deadbug: 'mob-act-dead-bug',
  hangingLeg: 'hanging-leg-raise',
  ttb: 'toes-to-bar',
  l_sit: 'l-sit',
  dragon_flag: 'dragon-flag',
  abwheel: 'ab-wheel',
  rustwist: 'russian-twist',
  ghd: 'ghd-sit-up',
  crunch: 'cable-crunch',
  woodchop: 'wood-chop',
  pallof: 'pallof-press',
  // Haltérophilie, kettlebell, portés et cardio
  snatch: 'snatch',
  powerclean: 'power-clean',
  db_snatch: 'dumbbell-snatch',
  kb_snatch: 'kettlebell-snatch',
  kb_thruster: 'kettlebell-thruster',
  tgu: 'turkish-get-up',
  med_slam: 'medicine-ball-slam',
  box_jump: 'box-jump',
  jump_squat: 'jump-squat',
  burpee: 'burpee',
  sprint: 'sprint',
  jumprope: 'jump-rope',
  farmerswalk: 'farmers-walk',
  yoke_walk: 'yoke-walk',
  sandbag: 'sandbag-carry',
  sled: 'sled-push',
  tire_flip: 'tire-flip',
  battlerope: 'battle-rope',
  bike: 'stationary-bike',
  assault_bike: 'assault-bike',
  rower: 'rower',
  treadmill: 'treadmill',
  elliptical: 'elliptical',
};

/** Nom du schéma d'un exercice, ou null s'il n'en a pas. */
export function illustrationName(exerciseId: string | null | undefined): string | null {
  if (!exerciseId) return null;
  const id = bothSidesId(exerciseId);
  return Object.prototype.hasOwnProperty.call(EXERCISE_ILLUSTRATIONS, id)
    ? EXERCISE_ILLUSTRATIONS[id]!
    : null;
}

export function hasIllustration(exerciseId: string | null | undefined): boolean {
  return illustrationName(exerciseId) !== null;
}

/** URL publique du schéma (servi tel quel, hors bundle). */
export function illustrationUrl(name: string): string {
  return `/exercises/${name}.svg`;
}

type Fetcher = (
  url: string,
) => Promise<{ ok: boolean; headers: { get(n: string): string | null }; text(): Promise<string> }>;

const cache = new Map<string, Promise<string>>();

/**
 * Texte SVG du schéma (mémorisé). Refuse ce qui n'est pas un SVG (page de
 * repli HTML d'un déploiement, erreur) ; un échec permet un nouvel essai.
 */
export function loadIllustration(
  name: string,
  fetcher: Fetcher = (url) => fetch(url),
): Promise<string> {
  let pending = cache.get(name);
  if (!pending) {
    pending = fetcher(illustrationUrl(name)).then(async (res) => {
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || /text\/html/i.test(type)) throw new Error(`Schéma indisponible : ${name}`);
      const text = await res.text();
      if (!/^\s*<svg[\s>]/i.test(text)) throw new Error(`Schéma invalide : ${name}`);
      return text;
    });
    pending.catch(() => cache.delete(name));
    cache.set(name, pending);
  }
  return pending;
}

/** Vide la mémoire (tests). */
export function clearIllustrationCache(): void {
  cache.clear();
  loaded.clear();
}

export interface IllustrationHost {
  illustrations: Record<string, string>;
  cues(exerciseId: string): unknown;
}

/** Schémas déjà arrivés (partagés entre les ouvertures successives de la page). */
const loaded = new Map<string, string>();

/**
 * État + méthodes mélangés au composant `seances` (`...exerciseIllustrations()`).
 * `illustrationSvg(id)` renvoie '' tant que le schéma n'est pas arrivé, puis
 * le texte SVG (la mise à jour de `illustrations` réaffiche le gabarit).
 */
export function exerciseIllustrations() {
  return {
    /** Schémas téléchargés pendant que la page est ouverte : nom → texte SVG. */
    illustrations: {} as Record<string, string>,

    hasIllustration(exerciseId: string): boolean {
      return hasIllustration(exerciseId);
    },

    /** Consignes ou schéma : le bouton « Comment exécuter ? » s'affiche. */
    hasGuide(this: IllustrationHost, exerciseId: string): boolean {
      return !!this.cues(exerciseId) || hasIllustration(exerciseId);
    },

    illustrationSvg(this: IllustrationHost, exerciseId: string | null | undefined): string {
      const name = illustrationName(exerciseId);
      if (!name) return '';
      const svg = this.illustrations[name] ?? loaded.get(name);
      if (svg) return svg;
      // Promesse mémorisée : plusieurs appels ne font qu'un téléchargement. Un
      // échec (hors-ligne) ne change rien à l'état : nouvel essai au prochain affichage.
      loadIllustration(name).then(
        (text) => {
          loaded.set(name, text);
          if (this.illustrations[name] !== text) {
            this.illustrations = { ...this.illustrations, [name]: text };
          }
        },
        () => undefined,
      );
      return '';
    },
  };
}
