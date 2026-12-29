import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import {
  applyTextSize,
  getTextSizePref,
  initTextSize,
  isAppleTouchDevice,
  readPhoneScale,
  setTextSizePref,
} from '../../apps/web/src/lib/text-size';

const store: Record<string, string> = {};
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
} as Storage;

const root = { style: { fontSize: '' }, dataset: {} as Record<string, string> };
(globalThis as Record<string, unknown>).document = {
  documentElement: root,
  body: null,
  addEventListener: () => {},
};
/** L'app Android y pose `KineticTextSize` ; les événements du téléphone y arrivent. */
const phone = new EventTarget() as EventTarget & { KineticTextSize?: { scale(): number } };
(globalThis as Record<string, unknown>).window = phone;
(globalThis as Record<string, unknown>).screen = { width: 411, height: 914 };

afterEach(() => {
  delete phone.KineticTextSize;
  for (const k of Object.keys(store)) delete store[k];
  root.style.fontSize = '';
  root.dataset = {};
});

describe('isAppleTouchDevice', () => {
  it('reconnaît iPhone et iPad (y compris iPadOS qui se dit Macintosh)', () => {
    expect(
      isAppleTouchDevice({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isAppleTouchDevice({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });
  it('exclut Mac et Android', () => {
    expect(
      isAppleTouchDevice({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
    expect(
      isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 15)', maxTouchPoints: 5 }),
    ).toBe(false);
  });
});

describe('réglage « Taille du texte »', () => {
  it('vaut « Système » par défaut', () => {
    expect(getTextSizePref()).toBe('system');
  });
  it('Système dans un navigateur : aucune surcharge de la taille de base', () => {
    expect(readPhoneScale()).toBeNull();
    applyTextSize('system');
    expect(root.style.fontSize).toBe('');
    expect(root.dataset.textSize).toBe('n');
  });
  it('mémorise et applique Très grand (125 %)', () => {
    setTextSizePref('xlarge');
    expect(store[STORAGE_KEYS.TEXT_SIZE]).toBe('xlarge');
    expect(getTextSizePref()).toBe('xlarge');
    expect(root.style.fontSize).toBe('125%');
    expect(root.dataset.textSize).toBe('xl');
  });
  it('Grand : 112,5 %, repère « l » pour les ajustements CSS', () => {
    setTextSizePref('large');
    expect(root.style.fontSize).toBe('112.5%');
    expect(root.dataset.textSize).toBe('l');
  });
  it('ignore une valeur stockée invalide', () => {
    store[STORAGE_KEYS.TEXT_SIZE] = 'géant';
    expect(getTextSizePref()).toBe('system');
  });
});

describe('app Android : la page suit la taille du téléphone', () => {
  it('au démarrage, puis dès que le réglage change', () => {
    phone.KineticTextSize = { scale: () => 1 };
    initTextSize();
    expect(root).toEqual({ style: { fontSize: '100%' }, dataset: { textSize: 'n' } });
    phone.KineticTextSize = { scale: () => 2 };
    phone.dispatchEvent(new Event(STORAGE_KEYS.EVENT_PHONE_TEXT_SIZE));
    expect(root.style.fontSize).toBe('min(159.38%, max(125%, 6.25vw))');
    expect(root.dataset.textSize).toBe('xl');
  });

  it('un choix fait dans l’app ne s’ajoute pas à celui du téléphone', () => {
    phone.KineticTextSize = { scale: () => 1.3 };
    setTextSizePref('large');
    expect(root.style.fontSize).toBe('112.5%');
    setTextSizePref('normal');
    expect(root.style.fontSize).toBe('100%');
  });

  it('téléphone qui ne répond pas : taille normale, l’app démarre', () => {
    phone.KineticTextSize = {
      scale: () => {
        throw new Error('pont fermé');
      },
    };
    expect(() => applyTextSize()).not.toThrow();
    expect(root.dataset.textSize).toBe('n');
  });

  it('la partie Android coupe l’agrandissement de la vue web, avant le chargement de la page', () => {
    const app = resolve(__dirname, '../../apps/web/android/app/src/main');
    const java = (name: string) =>
      readFileSync(resolve(app, `java/com/lamajoker/kinetic/${name}.java`), 'utf8');
    const plugin = java('KineticTextSizePlugin');
    // `load()` : Capacitor l'appelle avant `loadUrl` ; ajouté après, l'objet n'existerait pas.
    expect(plugin).toMatch(/public void load\(\) \{[^}]*setTextZoom\(100\)[^}]*"KineticTextSize"/);
    expect(plugin).toContain(`triggerWindowJSEvent("${STORAGE_KEYS.EVENT_PHONE_TEXT_SIZE}")`);
    expect(java('MainActivity')).toContain('registerPlugin(KineticTextSizePlugin.class);');
    // Sans `fontScale` ici, Android recharge l'app à chaque changement : séance refermée.
    const manifest = readFileSync(resolve(app, 'AndroidManifest.xml'), 'utf8');
    expect(manifest).toMatch(/configChanges="[^"]*\bfontScale\b/);
  });
});
