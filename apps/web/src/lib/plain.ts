/**
 * Copie « à plat » d'une valeur JSON : retire les proxys Alpine (réactivité) avant une
 * écriture en stockage ou une copie de travail. Point unique (audit qualité QA-14) ; les
 * valeurs écrites sont du JSON, d'où le passage par `JSON` plutôt que `structuredClone`
 * (qui refuse les proxys).
 */
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
