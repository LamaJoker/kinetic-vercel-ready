/**
 * Types du script Node `check-bundle-size.mjs`, importé par les tests
 * (tests/unit/bundle-budget.test.ts, tests/unit/typecheck-output.test.ts).
 */
export declare const BUDGETS: Readonly<Record<string, number>>;
export declare function initialJsFiles(indexHtml: string): string[];
export declare function unexpectedInitial(files: string[]): string[];
export declare function emptyImports(code: string): string[];
export declare function missingInitial(files: string[], empty?: string[]): string[];
export declare function serverSettingsShare(indexHtml: string): number;
export declare function margin(actual: number, budget: number): { left: number; tight: boolean };
export declare function compilerLeftovers(relPaths: string[]): string[];
export declare function isContentChunk(rel: string): boolean;
export declare function largestJs<
  T extends { rel: string; gz: number; raw: number; initial: boolean },
>(entries: readonly T[], n?: number): T[];
