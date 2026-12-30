/**
 * apps/web/src/alpine.d.ts
 *
 * Types d'Alpine : uniquement ce dont Kinetic se sert. Le code importe 'alpinejs', remplacé
 * partout par la version compatible avec la CSP, @alpinejs/csp (vite.config.ts, vitest.config.ts).
 */

declare module 'alpinejs' {
  export interface AlpineComponent {
    [key: string]: unknown;
  }

  export interface Alpine {
    store(name: string): unknown;
    store(name: string, value: unknown): void;
    data(name: string, callback: () => object): void;
    bind(el: HTMLElement, bindings: Record<string, unknown>): void;
    initTree(el: HTMLElement): void;
    destroyTree(el: HTMLElement): void;
    /** Objet d'origine d'un proxy réactif (lecture sans suivi ni coût de proxy). */
    raw<T>(obj: T): T;
    start(): void;
  }

  const Alpine: Alpine;
  export default Alpine;
}

// Extend Window so `window.Alpine` doesn't error in router.ts
interface Window {
  Alpine?: import('alpinejs').Alpine;
}
