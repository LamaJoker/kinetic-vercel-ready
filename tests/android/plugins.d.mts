/** Types du script Node `plugins.mjs`, importé par tests/unit/android-shrink.test.ts. */
export declare function missingCode(log: string): string[];
export declare function notificationIcon(dump: string, id: number): string | null;
export declare function topActivity(dump: string): string;
export declare function screenItems(
  xml: string,
): { name: string; id: string; x: number; y: number; height: number; button: boolean }[];
export declare function closeScreen(): Promise<string>;
export declare function freezes(log: string): { at: string; load: number; cause: string | null }[];
