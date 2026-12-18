/**
 * Charges réellement disponibles sur un appareil : poulies et machines à plaques
 * sautent souvent de 4-5 kg (9, 11, 23, 27, 32, 36 kg…), et une charge « au pas de
 * 2,5 kg » (30 kg) n'existe pas sur la pile. On s'aligne alors sur les charges déjà
 * notées sur l'exercice, la seule trace fiable de ce que l'appareil propose.
 * Pur, zéro I/O.
 */

/** Matériel à plaques (pile de poids) ou inconnu : charges à caler sur l'historique. */
export function isStackEquipment(equipment: string | undefined): boolean {
  return equipment === 'cable' || equipment === 'machine' || equipment === 'other';
}

/** Charges distinctes (> 0) notées, triées. */
export function usedLoadsOf(sets: Iterable<{ weightKg: number }>): number[] {
  const seen = new Set<number>();
  for (const s of sets) {
    const w = Math.round(Number(s.weightKg) * 100) / 100;
    if (w > 0 && Number.isFinite(w)) seen.add(w);
  }
  return [...seen].sort((a, b) => a - b);
}

/** Écart maximal accepté avec la charge de départ (±25 %) pour une charge notée. */
const MAX_SHIFT = 0.25;

/**
 * Charge déjà notée la plus proche de `target`, du même côté que `target` par
 * rapport à `from` (plus lourde pour une hausse, plus légère pour une baisse) et
 * à ±25 % de `from` au plus. `target` inchangée sans charge notée qui convienne.
 */
export function snapToUsedLoad(target: number, from: number, loads: readonly number[]): number {
  if (!(target > 0) || !(from > 0) || target === from) return target;
  const up = target > from;
  let best = target;
  let gap = Infinity;
  for (const w of loads) {
    if (up ? w <= from || w > from * (1 + MAX_SHIFT) : w >= from || w < from * (1 - MAX_SHIFT))
      continue;
    const d = Math.abs(w - target);
    if (d < gap - 1e-9) [best, gap] = [w, d];
  }
  return best;
}
