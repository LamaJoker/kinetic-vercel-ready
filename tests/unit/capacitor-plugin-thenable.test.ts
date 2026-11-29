/**
 * Un objet de plugin Capacitor relaie TOUT appel de méthode au natif, y compris `.then`.
 * Une fonction async qui le renvoie directement fait donc demander `.then` au natif :
 * « "Health.then()" is not implemented on android » et une promesse qui ne se résout
 * jamais (vu au premier test Android sur émulateur). Ces tests imitent ce comportement.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Imite registerPlugin : toute propriété inconnue est une méthode « native » ; `then` n'aboutit jamais. */
function capacitorLikePlugin(name: string, methods: Record<string, (...a: unknown[]) => unknown>) {
  return new Proxy(methods, {
    get(target, prop) {
      if (typeof prop === 'string' && prop in target) return target[prop];
      return () =>
        Promise.reject(new Error(`"${name}.${String(prop)}()" is not implemented on android`));
    },
  });
}

const healthCalls: string[] = [];
const notifCalls: string[] = [];

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
}));
vi.mock('@capgo/capacitor-health', () => ({
  Health: capacitorLikePlugin('Health', {
    isAvailable: async () => {
      healthCalls.push('isAvailable');
      return { available: true };
    },
  }),
}));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: capacitorLikePlugin('LocalNotifications', {
    checkPermissions: async () => ({ display: 'granted' }),
    requestPermissions: async () => ({ display: 'granted' }),
    schedule: async () => {
      notifCalls.push('schedule');
      return { notifications: [] };
    },
    cancel: async () => {
      notifCalls.push('cancel');
    },
  }),
}));

/** Échoue au lieu d'attendre indéfiniment si la promesse ne se résout jamais. */
function within<T>(p: Promise<T>, ms = 1000): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('promesse jamais résolue')), ms),
    ),
  ]);
}

beforeEach(() => {
  healthCalls.length = 0;
  notifCalls.length = 0;
});

describe('plugins Capacitor chargés à la demande', () => {
  it('Health Connect : la disponibilité est bien lue (pas de .then demandé au natif)', async () => {
    const { healthAvailability } = await import('../../apps/web/src/lib/health');
    await expect(within(healthAvailability())).resolves.toBe('available');
    expect(healthCalls).toEqual(['isAvailable']);
  });

  it('alerte de fin de repos : la notification est programmée puis annulée', async () => {
    const { scheduleRestAlert, cancelRestAlert } =
      await import('../../apps/web/src/lib/training/rest-alert');
    await within(scheduleRestAlert(Date.now() + 60_000, 'Squat'));
    await within(cancelRestAlert());
    expect(notifCalls).toEqual(['schedule', 'cancel']);
  });
});

describe('garde-fou : jamais un plugin Capacitor renvoyé directement par une promesse', () => {
  const root = join(__dirname, '../../apps/web/src');
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts')) files.push(p);
    }
  };
  walk(root);

  // `return (await import('@capacitor/x')).Plugin` ou `.then((m) => m.Plugin)` : la
  // promesse adopte l'objet du plugin et lui demande `.then`.
  const PATTERNS = [
    /return \(await import\('@(?:capacitor|capgo|capacitor-mlkit)[^']*'\)\)\.[A-Z]\w*\s*;/,
    /import\('@(?:capacitor|capgo|capacitor-mlkit)[^']*'\)\s*\.then\(\s*\(?\s*\w+\s*\)?\s*=>\s*\w+\.[A-Z]\w*\s*\)/,
  ];

  it('aucun fichier de apps/web/src ne contient ce motif', () => {
    const offenders = files.filter((f) => {
      const src = readFileSync(f, 'utf8');
      return PATTERNS.some((re) => re.test(src));
    });
    expect(offenders).toEqual([]);
  });
});
