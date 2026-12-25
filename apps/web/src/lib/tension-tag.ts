/**
 * Étiquette d'un exercice : là où il force le plus, « En étirement » (turquoise) ou « En
 * contraction » (corail). Exercice non classé (gainage, cardio) : pas d'étiquette.
 *
 *   <span :class="ex.tag.cls" x-text="ex.tag.text"></span>
 */
import { TENSION_LABEL, exerciseTension, type TensionInput } from '@kinetic/core';

export interface TensionTag {
  text: string;
  cls: string;
  /** « étiré » : le muscle, au moment le plus dur. */
  state: string;
}

export function tensionTag(ex: TensionInput | undefined): TensionTag {
  const tension = exerciseTension(ex);
  if (!tension) return { text: '', cls: 'hidden', state: '' };
  const text = TENSION_LABEL[tension];
  return tension === 'stretch'
    ? { text, cls: 'k-goal-badge', state: 'étiré' }
    : {
        text,
        cls: 'k-goal-badge bg-kinetic-neon/[0.14] text-kinetic-neon',
        state: 'contracté',
      };
}
