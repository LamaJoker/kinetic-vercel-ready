/**
 * Muscles du catalogue → muscles du mannequin, par leur numéro (MUSCLES, sculpt.mjs). Le premier
 * muscle d'un exercice est le principal, les suivants aident.
 */
const M = {
  ...{ chest: 1, frontDelts: 2, sideDelts: 3, rearDelts: 4, traps: 5, upperBack: 6, lats: 7 },
  ...{ lowerBack: 8, abs: 9, obliques: 10, biceps: 11, triceps: 12, forearms: 13, glutes: 14 },
  ...{ abductors: 15, adductors: 16, quads: 17, hamstrings: 18, calves: 19, tibialis: 20 },
  hipFlexors: 21,
};

export const CATALOGUE = {
  chest: [M.chest],
  back: [M.lats, M.upperBack],
  lats: [M.lats],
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

/** Numéros des muscles à colorer : principaux, puis secondaires. */
export function workedMuscles([first, ...rest]) {
  const of = (m) => {
    if (!CATALOGUE[m]) throw new Error(`muscle inconnu du mannequin : ${m}`);
    return CATALOGUE[m];
  };
  const main = of(first);
  return [main, [...new Set(rest.flatMap(of))].filter((m) => !main.includes(m))];
}
