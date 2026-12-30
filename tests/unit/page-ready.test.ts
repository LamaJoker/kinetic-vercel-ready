/**
 * Page montrée une fois ses données lues (page-components.ts, classe `k-wait`). Sur un téléphone
 * lent, on lisait un instant « Aucune séance enregistrée », « Configurer mon profil » ou « 0 % »
 * alors que tout était là.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import { pageHtml } from '../helpers/page-html';

/** Base du téléphone ; `slow` : clés dont la lecture reste en suspens. */
const db = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  slow: new Map<string, Promise<void>>(),
}));
const storage = {
  get: vi.fn(async (key: string): Promise<unknown> => {
    await db.slow.get(key);
    return db.data.get(key) ?? null;
  }),
  set: vi.fn(async (key: string, value: unknown) => void db.data.set(key, value)),
  remove: vi.fn(async (key: string) => void db.data.delete(key)),
  keys: vi.fn(async () => [...db.data.keys()]),
};
const week = vi.hoisted(() => ({ load: async (): Promise<unknown> => null }));
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: async () => ({ storage }),
  getSyncedStorage: async () => null,
}));
vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));
// Les modules de pages importent Alpine (MutationObserver absent sous Node).
vi.mock('alpinejs', () => ({ default: { store: () => undefined, data: () => undefined } }));
vi.mock('../../apps/web/src/lib/lazy-component', async (original) => ({
  ...(await original<object>()),
  loadTrainingCalendar: async () => undefined,
  loadMuscleMap: async () => undefined,
  loadWeekPlan: async () => undefined,
  loadChallengesPanel: async () => undefined,
}));
vi.mock('../../apps/web/src/lib/program-week', async (original) => ({
  ...(await original<object>()),
  loadProgramWeek: () => week.load(),
}));

import { PAGE_COMPONENTS, withReady } from '../../apps/web/src/page-components';
import { LAZY_COMPONENTS } from '../../apps/web/src/lib/lazy-component';
import { achievements } from '../../apps/web/src/pages/achievements.page';
import { program } from '../../apps/web/src/pages/program.page';
import { seances } from '../../apps/web/src/pages/seances.page';
import { templateEditor } from '../../apps/web/src/pages/template-editor.page';
import { weekPlan } from '../../apps/web/src/components/week-plan';

/** Lecture en suspens, et de quoi la terminer. */
function held(): { reading: Promise<void>; arrive: () => void } {
  let arrive = (): void => undefined;
  const reading = new Promise<void>((done) => (arrive = done));
  return { reading, arrive };
}
/** Laisse passer ce qui peut avancer sans la lecture en suspens. */
const settle = () => new Promise((done) => setTimeout(done, 20));

beforeEach(() => {
  db.data.clear();
  db.slow.clear();
  week.load = async () => null;
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    matchMedia: () => ({ matches: false }),
    setInterval: () => 1,
    location: { pathname: '/', search: '' },
  });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  vi.stubGlobal('sessionStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  vi.stubGlobal('document', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getElementById: () => null,
    querySelector: () => null,
  });
});
afterEach(() => {
  storage.get.mockRestore(); // une lecture en échec ne vaut que pour son test
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Shown {
  ready?: boolean;
  calm?: boolean;
  init(): Promise<void>;
}
const page = <T extends object>(data: T): T & Shown => withReady(() => data)() as T & Shown;

describe('withReady', () => {
  it('faux pendant la lecture, vrai ensuite ; arguments, `this` et calculs gardés', async () => {
    const { reading, arrive } = held();
    const open = withReady(((name: string) => ({
      list: [] as string[],
      get count(): number {
        return this.list.length;
      },
      async init() {
        await reading;
        this.list = [name];
      },
    })) as never) as unknown as (name: string) => Shown & { list: string[]; count: number };
    const p = open('poids');
    expect([p.ready, p.calm]).toEqual([false, false]);
    const opening = p.init();
    await settle();
    expect(p.ready).toBe(false);
    arrive();
    await opening;
    expect([p.ready, p.count, p.list]).toEqual([true, 1, ['poids']]);
  });

  it('puis `calm`, une fois la page montrée', async () => {
    vi.useFakeTimers();
    const p = page({ init: async () => undefined });
    await p.init();
    expect([p.ready, p.calm]).toEqual([true, false]);
    vi.advanceTimersByTime(300);
    expect(p.calm).toBe(true);
  });

  it('attend l’image où s’affichent les blocs arrivés avec la lecture', async () => {
    const images: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (draw: () => void) => images.push(draw));
    vi.stubGlobal('document', { visibilityState: 'visible' });
    const p = page({ init: async () => undefined });
    await p.init();
    expect([p.ready, images.length]).toEqual([false, 1]);
    images[0]!();
    expect(p.ready).toBe(true);
  });

  it('lecture en échec : la page se montre, l’erreur reste signalée', async () => {
    const p = page({ init: () => Promise.reject(new Error('illisible')) });
    await expect(p.init()).rejects.toThrow('illisible');
    expect(p.ready).toBe(true);
  });

  it('lecture bloquée : jamais plus de 2 s de page vide', () => {
    vi.useFakeTimers();
    const p = page({ init: () => new Promise(() => undefined) });
    void p.init();
    vi.advanceTimersByTime(1999);
    expect(p.ready).toBe(false);
    vi.advanceTimersByTime(1);
    expect(p.ready).toBe(true);
  });

  it('composant sans lecture : rien d’ajouté', () => {
    expect(page({ open: false })).toEqual({ open: false });
  });
});

/** Qui lit `ready` ou `calm` dans un gabarit : le bloc (x-data), l'expression, ce qu'elle insère. */
function readers(html: string): { block: string; code: string; inserts?: string }[] {
  const found: ReturnType<typeof readers> = [];
  const open: { tag: string; block: string }[] = [];
  const tags = /<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi;
  let opener: (typeof found)[number] | undefined; // <template x-if> dont on attend le contenu
  for (const [, closing, tag, attrs] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(tags)) {
    if (closing) {
      while (open.length > 0 && open.pop()!.tag !== tag);
      continue;
    }
    const data = /\sx-data="([\w$]+)"/.exec(attrs!)?.[1];
    if (opener && data) opener.inserts = data;
    opener = undefined;
    const block = data ?? open.at(-1)?.block ?? '';
    for (const [, name, code] of attrs!.matchAll(/\s((?:x-|:|@)[\w.:-]+)="([^"]*)"/g)) {
      if (!/\b(ready|calm)\b/.test(code!.replace(/'[^']*'/g, ''))) continue; // pas « === 'ready' »
      found.push({ block, code: code! });
      if (name === 'x-if') opener = found.at(-1);
    }
    if (!/\/$|^(?:br|hr|img|input|meta|link)$/i.test(`${tag}${attrs}`))
      open.push({ tag: tag!, block });
  }
  return found;
}

describe('qui l’attend', () => {
  const read = Object.keys(PAGE_COMPONENTS).flatMap((file) =>
    readers(pageHtml(file.replace('./pages/', ''))).map((reader) => ({ file, ...reader })),
  );
  const dataOf = async (file: string, block: string) => {
    const factory = (await PAGE_COMPONENTS[file]!())[block] ?? (await LAZY_COMPONENTS[block]!());
    return (factory as () => Shown)();
  };

  it.each(read)('$file, $block : « $code »', async ({ file, block, code, inserts }) => {
    const data = await dataOf(file, block);
    // Donné par ce bloc, pas par celui qui le contient : ses données arrivent plus tard.
    for (const word of ['ready', 'calm'].filter((w) => new RegExp(`\\b${w}\\b`).test(code))) {
      expect(data, `${block} doit passer par withReady`).toHaveProperty(word, false);
    }
    // Un bloc chargé à la demande attend SON chargement, pas la fin d'une lecture.
    if (inserts && inserts in LAZY_COMPONENTS) expect(data).not.toHaveProperty('calm');
  });

  it.each(read.filter(({ code }) => code.includes('k-wait')))(
    '$file, $block : lecture sans fin, montré au bout de deux secondes',
    async ({ file, block }) => {
      const data = await dataOf(file, block);
      const { reading, arrive } = held();
      storage.get.mockReturnValue(reading);
      vi.useFakeTimers();
      const opening = data.init().catch(() => undefined);
      vi.advanceTimersByTime(2000);
      expect(data.ready).toBe(true);
      vi.useRealTimers();
      arrive(); // rien d'en suspens pour les essais suivants
      await opening;
    },
  );

  it('Récupération sans montre : pas de cartes santé, même après deux secondes', async () => {
    const host = await dataOf('./pages/vitalite.html', 'healthVitalsHost');
    vi.useFakeTimers();
    await host.init();
    vi.advanceTimersByTime(5000);
    expect(host.ready).toBe(false);
  });
});

describe('gabarits', () => {
  it.each([
    ...['seances', 'nutrition', 'profile', 'mensurations', 'bodyweight'],
    ...['photos', 'mobility', 'program', 'achievements'],
  ])('%s : sous le titre, rien avant la fin de la lecture', (name) => {
    const root = /<div\s+x-data="[^>]+>/.exec(pageHtml(`${name}.html`))![0];
    expect(root).toContain(`:class="ready ? '' : 'k-wait'"`);
  });

  it('k-wait : invisible et intouchable, titre et onglets exceptés', () => {
    const css = readFileSync(resolve(__dirname, '../../apps/web/src/styles.css'), 'utf8');
    const rule = /\.k-wait > :not\(\.k-nav, \.k-seg-nav\) \{([^}]+)\}/.exec(css)![1];
    expect(rule).toContain('opacity: 0;');
    expect(rule).toContain('pointer-events: none;');
    // Avec « Réduire les animations », tout style a une transition : le contenu serait vu une image.
    expect(rule).toContain('transition: none !important;');
  });
});

describe('Succès', () => {
  it('app ouverte dessus : demande le premier calcul, puis se montre', async () => {
    const p = page(achievements());
    let calculated: (() => void) | undefined;
    const first = vi.fn(() => new Promise<void>((done) => (calculated = done)));
    Object.assign(p.$store.achievements, { first });
    const opening = p.init();
    await settle();
    // Sans l'attendre du démarrage : sur iPhone, il ne vient que deux secondes après l'écran.
    expect([p.ready, first.mock.calls.length]).toEqual([false, 1]);
    calculated!();
    await opening;
    expect(p.ready).toBe(true);
  });
});

describe('Séances', () => {
  it('montrée avec le nom de la séance du jour, sans attendre l’avis du coach', async () => {
    const p = page(seances());
    let named: (() => void) | undefined;
    vi.spyOn(p, '_loadToday').mockImplementation((then) => {
      named = then;
      return new Promise(() => undefined); // l'avis du coach se fait attendre
    });
    const opening = p.init();
    await vi.waitFor(() => expect(named).toBeDefined());
    await settle();
    expect(p.ready).toBe(false);
    named!();
    await opening;
    expect(p.ready).toBe(true);
  });

  it('séance du jour illisible : la page se montre quand même', async () => {
    const p = page(seances());
    vi.spyOn(p, '_loadToday').mockResolvedValue();
    await p.init();
    expect(p.ready).toBe(true);
  });

  it('téléphone très lent : montrée avant ses données, elle ne se dit pas vide', async () => {
    const { reading, arrive } = held();
    db.slow.set(STORAGE_KEYS.TRAINING_TEMPLATES, reading);
    const p = page(seances());
    const opening = p.init();
    await settle();
    // La carte du jour garde sa place : en arrivant, elle poussait le reste sous le doigt.
    expect([p.reading, p.todayWanted()]).toEqual([true, true]);
    arrive();
    await opening;
    expect(p.reading).toBe(false);
  });

  it('une lecture secondaire en échec ne vide pas les listes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.data.set(STORAGE_KEYS.TRAINING_TEMPLATES, [
      { id: 'push', name: 'Poussée A', createdAt: '', exercises: [] },
    ]);
    storage.get.mockImplementation(async (key: string) => {
      if (key === STORAGE_KEYS.STRENGTH_GOALS) throw new Error('illisible');
      return db.data.get(key) ?? null;
    });
    const p = page(seances());
    await p.init();
    expect(p.templates.map((t) => t.name)).toContain('Poussée A');
    expect(p.ready).toBe(true);
  });
});

describe('Éditeur de modèle', () => {
  /** Ouvre l'éditeur ; sa vue et son modèle avant, puis après la lecture. */
  async function opened(edited: string, pathname = '/modele') {
    vi.stubGlobal('sessionStorage', { getItem: () => edited, removeItem: () => undefined });
    window.location.pathname = pathname;
    db.data.set(STORAGE_KEYS.TRAINING_TEMPLATES, [
      { id: 'push', name: 'Push A', createdAt: '', exercises: [] },
    ]);
    const p = templateEditor();
    const opening = p.init();
    const before = [p.view, p.templateId];
    await opening;
    return [before, [p.view, p.templateId]];
  }

  it('titre juste dès l’ouverture, sans « Nouveau modèle » en attendant', async () => {
    expect(await opened('push')).toEqual([
      ['template', 'push'],
      ['template', 'push'],
    ]);
    expect(await opened('', '/exercices')).toEqual([
      ['exercises', ''],
      ['exercises', ''],
    ]);
  });

  it('modèle supprimé entre-temps : un nouveau modèle', async () => {
    expect((await opened('ancien'))[1]).toEqual(['template', '']);
  });

  it('lecture en échec : un brouillon ne remplacera pas le modèle', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.get.mockRejectedValue(new Error('illisible'));
    expect((await opened('push'))[1]).toEqual(['template', '']);
  });
});

describe('Programme', () => {
  const FOLLOWED = {
    id: 'p',
    name: 'Haut / Bas',
    splitType: 'upper_lower',
    daysPerWeek: 4,
    goal: 'hypertrophie',
    schedule: [],
    createdAt: '2026-01-01T00:00:00Z',
    active: true,
  };

  it.each([
    ['annoncé', { program: '/program', session: null, doneCount: 3, total: 4 }],
    ['sans rien à montrer', null],
  ])('montré une fois le planning %s : jamais « 0 % » avant « 75 % »', async (_name, detail) => {
    db.data.set(STORAGE_KEYS.PROGRAM_ACTIVE, FOLLOWED);
    const p = page(program());
    const opening = p.init();
    await vi.waitFor(() => expect(p.weekPlanReady).toBe(true));
    await settle();
    expect(p.ready).toBe(false);
    p.onPlanToday({ detail } as never);
    await opening;
    expect(p.ready).toBe(true);
    expect(p.weekProgressPct).toBe(detail ? 75 : 0);
  });

  it('aucun programme suivi : rien à attendre', async () => {
    const p = page(program());
    await p.init();
    expect([p.ready, p.weekPlanReady]).toEqual([true, false]);
  });

  it('planning illisible ou absent : annoncé quand même, sinon la page l’attendrait', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sent = vi.mocked(window.dispatchEvent);
    const open = () => Object.assign(weekPlan(), { $el: { hasAttribute: () => false } }).init();
    week.load = () => Promise.reject(new Error('illisible'));
    await open();
    week.load = async () => null;
    await open();
    const told = sent.mock.calls.map(([e]) => [e.type, (e as CustomEvent).detail]);
    expect(told).toEqual([
      ['k-plan-today', null],
      ['k-plan-today', null],
    ]);
  });
});
