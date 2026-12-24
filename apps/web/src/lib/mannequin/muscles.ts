/**
 * Muscles du catalogue → muscles du mannequin, par leur numéro (MUSCLES, scripts/mannequin/
 * sculpt.mjs). Le premier muscle d'un exercice est le principal, les suivants aident.
 */
const M = {
  ...{ chest: 1, frontDelts: 2, sideDelts: 3, rearDelts: 4, traps: 5, upperBack: 6, lats: 7 },
  ...{ lowerBack: 8, abs: 9, obliques: 10, biceps: 11, triceps: 12, forearms: 13, glutes: 14 },
  ...{ abductors: 15, adductors: 16, quads: 17, hamstrings: 18, calves: 19, tibialis: 20 },
  hipFlexors: 21,
} as const;

export const CATALOGUE: Record<string, readonly number[]> = {
  chest: [M.chest],
  back: [M.lats, M.upperBack],
  upper_back: [M.upperBack],
  lower_back: [M.lowerBack],
  traps: [M.traps],
  shoulders: [M.frontDelts, M.sideDelts],
  rear_delts: [M.rearDelts],
  rotator_cuff: [M.rearDelts, M.upperBack],
  biceps: [M.biceps],
  brachialis: [M.biceps],
  triceps: [M.triceps],
  forearms: [M.forearms],
  grip: [M.forearms],
  core: [M.abs, M.obliques],
  hip_flexors: [M.hipFlexors],
  glutes: [M.glutes],
  abductors: [M.abductors],
  adductors: [M.adductors],
  quads: [M.quads],
  hamstrings: [M.hamstrings],
  calves: [M.calves],
  legs: [M.quads, M.glutes, M.hamstrings],
  posterior: [M.glutes, M.hamstrings, M.lowerBack],
  full_body: [M.quads, M.glutes, M.frontDelts, M.upperBack],
  conditioning: [M.quads, M.glutes, M.calves],
};

/** Muscles à colorer : principaux et secondaires. `own` : réglage propre au mouvement. */
export function workedMuscles(
  muscles: readonly string[],
  own?: readonly [readonly number[], readonly number[]],
): [Set<number>, Set<number>] {
  if (own) return [new Set(own[0]), new Set(own[1])];
  const [first = '', ...rest] = muscles;
  const main = new Set(CATALOGUE[first] ?? []);
  const help = new Set(rest.flatMap((m) => CATALOGUE[m] ?? []).filter((m) => !main.has(m)));
  return [main, help];
}
