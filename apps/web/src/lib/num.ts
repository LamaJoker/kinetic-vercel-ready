/**
 * Helpers numériques exposés aux templates via la magie `$num`.
 *
 * Le build CSP d'Alpine refuse tout accès à un objet global (`Math`, `Date`…)
 * dans une expression, même obtenu via une magie : `$math.round(x)` échouait
 * avec « Accessing global variables is prohibited ». Ces fonctions sont nos
 * propres fonctions, donc autorisées.
 */
import { frNumber } from '@kinetic/core';

/**
 * Séparateur décimal français : « 77.6 kg » devient « 77,6 kg ».
 * S'applique à un texte déjà formaté (toFixed, concaténation).
 */
export function loc(value: string | number | null | undefined): string {
  const text = value == null ? '' : String(value);
  return text.replace(/(\d)\.(\d)/g, '$1,$2');
}

export const num = {
  loc,
  /** « 2 350 » : milliers séparés. */
  fr: (n: number) => frNumber(n),
  round(n: number, digits = 0): number {
    const f = 10 ** digits;
    return Number.isFinite(n) ? Math.round(n * f) / f : 0;
  },
  min(...values: number[]): number {
    return Math.min(...values);
  },
  max(...values: number[]): number {
    return Math.max(...values);
  },
  abs(n: number): number {
    return Math.abs(n);
  },
  /** Place d'un nombre géant, en chiffres (« , » et « : » comptent pour un demi) : `--n`, lu par le CSS. */
  fit(value: string | number): string {
    const text = String(value);
    return `--n:${Math.max(1, (text.length + text.replace(/\D/g, '').length) / 2)}`;
  },
  /** Pourcentage borné 0–100, arrondi. */
  pct(value: number, total: number): number {
    if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((value / total) * 100)));
  },
};
