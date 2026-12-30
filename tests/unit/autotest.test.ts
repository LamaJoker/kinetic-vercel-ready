import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import { Directory } from '@capacitor/filesystem';
import {
  autotestDirectory,
  MAX_AUTOTEST_RELOADS,
  demoAction,
  parsePlan,
  patientRead,
  recoveryState,
  resumeStep,
} from '../../apps/web/src/lib/autotest';

describe('autotestDirectory', () => {
  it('Android : stockage interne (Data), lisible par « adb shell run-as »', () => {
    expect(autotestDirectory('android', Directory)).toBe(Directory.Data);
  });

  it('iPhone (et autres) : Documents privé de l’app, inchangé', () => {
    expect(autotestDirectory('ios', Directory)).toBe(Directory.Documents);
    expect(autotestDirectory('web', Directory)).toBe(Directory.Documents);
  });
});

describe('parcours réservé aux apps d’essai', () => {
  const read = (path: string): string => readFileSync(resolve(__dirname, '../..', path), 'utf8');

  it('chargé seulement avec VITE_AUTOTEST : absent des apps publiées et du site', () => {
    expect(read('apps/web/src/lib/mobile.ts')).toMatch(
      /if \(import\.meta\.env\.VITE_AUTOTEST === 'true'\)\s+void import\('\.\/autotest'\)/,
    );
    for (const name of ['apps.yml', 'ci.yml']) {
      expect(read(`.github/workflows/${name}`), name).not.toContain('VITE_AUTOTEST');
    }
  });

  it('présent dans l’app du simulateur iPhone et celle de l’émulateur Android', () => {
    for (const name of ['android-test.yml', 'ios-test.yml']) {
      expect(read(`.github/workflows/${name}`), name).toMatch(
        /@kinetic\/web build\n\s+env:\n(?:\s+(?:#|VITE_).*\n)*\s+VITE_AUTOTEST: 'true'\n/,
      );
    }
  });

  // Sinon, seuls les téléphones simulés de GitHub le disent, dix minutes plus tard.
  it('ce que le parcours cherche à l’écran existe dans les pages', () => {
    const pages = ['profile', 'seances', 'shared/exercise-picker']
      .map((name) => read(`apps/web/src/pages/${name}.html`))
      .join('\n')
      .replaceAll(`="'`, '="'); // nom calculé : :aria-label="'Voir le geste : ' + ex.name"
    const source = read('apps/web/src/lib/autotest.ts');
    const marks = [
      ...source.matchAll(/\[(name|aria-label|data-[a-z-]+)(?:="?([^"\]]+)"?)?\]/g),
    ].map(([, name, value]) => (value ? `${name}="${value.split(' : ')[0]}` : name!));
    expect(marks.length).toBeGreaterThan(5);
    for (const mark of [...marks, 'Séance libre', 'Enregistrer', 'Retirer la photo']) {
      expect(pages, mark).toContain(mark);
    }
  });
});

describe('parsePlan', () => {
  it('garde les routes internes valides et borne la durée', () => {
    expect(
      parsePlan(
        JSON.stringify({ demo: true, routes: ['/seances', 'https://x', '/', 3], stepMs: 10 }),
      ),
    ).toEqual({ demo: true, routes: ['/seances', '/'], stepMs: 3500 });
  });

  it.each(['ios', 'android'])('%s : aucune page du parcours n’est écartée', (platform) => {
    const script = readFileSync(resolve(__dirname, `../${platform}/drive.py`), 'utf8');
    const list = /^ROUTES = \[([\s\S]*?)^\]/m.exec(script)![1]!;
    const routes = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
    expect(routes).toContain('/mobilite?exo=st-couch');
    expect(parsePlan(JSON.stringify({ routes }))!.routes).toEqual(routes);
    // Rien d'autre qu'un mouvement de mobilité après le « ? ».
    expect(parsePlan('{"routes":["/x?a=1","/x?exo=","/x?exo=a&b=1"]}')!.routes).toEqual([]);
  });

  it.each(['ios', 'android'])(
    '%s : photo de profil et fiche 3D attendues après les pages',
    (os) => {
      const script = readFileSync(resolve(__dirname, `../${os}/drive.py`), 'utf8');
      const app = readFileSync(resolve(__dirname, '../../apps/web/src/lib/autotest.ts'), 'utf8');
      expect(app).toContain("const steps = [...routes, 'photo', 'fiche'];");
      expect(script).toContain('STEPS = len(ROUTES) + 2');
      expect(script).toMatch(/if seen != STEPS \+ 1:/);
      expect(script).toMatch(/if not str\(diag\.get\("photo"\)\)\.startswith\("gardée"\):/);
      expect(app).toContain("kept ? 'gardée' : 'inattendue'");
    },
  );

  it('refuse un contenu illisible', () => {
    expect(parsePlan('pas du json')).toBeNull();
    expect(parsePlan('null')).toBeNull();
  });

  it('valeurs par défaut', () => {
    expect(parsePlan('{}')).toEqual({ demo: false, routes: [], stepMs: 3500 });
  });
});

describe('reprise après rechargement (stockage bloqué)', () => {
  it('parsePlan garde l’état du parcours (étape à refaire, rechargements)', () => {
    expect(parsePlan(JSON.stringify({ routes: ['/'], next: 3, reloads: 1 }))).toEqual({
      demo: false,
      routes: ['/'],
      stepMs: 3500,
      next: 3,
      reloads: 1,
    });
    // Valeurs invalides ignorées.
    expect(parsePlan(JSON.stringify({ next: -1, reloads: 1.5 }))).toEqual({
      demo: false,
      routes: [],
      stepMs: 3500,
    });
  });

  it('premier passage : étape 0 ; plan déjà en cours : même étape, rechargement compté', () => {
    expect(resumeStep({ routes: ['/a', '/b'] })).toEqual({ start: 0, reloads: 0 });
    expect(resumeStep({ routes: ['/a', '/b'], next: 1 })).toEqual({ start: 1, reloads: 1 });
    expect(resumeStep({ routes: ['/a', '/b'], next: 1, reloads: 2 })).toEqual({
      start: 1,
      reloads: 3,
    });
    expect(resumeStep({ routes: ['/a'], next: 9 })).toEqual({ start: 1, reloads: 1 });
  });

  it('rechargements répétés : parcours abandonné (aucune boucle)', () => {
    expect(resumeStep({ routes: ['/a'], next: 0, reloads: MAX_AUTOTEST_RELOADS })).toBeNull();
  });

  it('état de la reprise : message de secours affiché, rechargement automatique (âge)', () => {
    const doc = (present: boolean) => ({
      getElementById: (id: string) =>
        present && id === 'k-storage-stuck' ? ({} as HTMLElement) : null,
    });
    const session = (value: string | null) => ({
      getItem: (k: string) => (k === STORAGE_KEYS.STORAGE_UNRESPONSIVE_RELOAD_AT ? value : null),
    });
    expect(recoveryState(doc(false), session(null), 10_000)).toEqual({
      secours: false,
      rechargementAuto: null,
    });
    expect(recoveryState(doc(true), session('4000'), 10_000)).toEqual({
      secours: true,
      rechargementAuto: 6000,
    });
    expect(recoveryState(doc(false), null, 10_000).rechargementAuto).toBeNull();
    const throwing = {
      getItem: () => {
        throw new Error('bloqué');
      },
    };
    expect(recoveryState(doc(false), throwing, 1).rechargementAuto).toBeNull();
  });
});

describe('demoAction : démo reprise si l’app a été tuée pendant son chargement', () => {
  it('installation neuve : charge ; vrai profil existant : saute ; sans demande : rien', () => {
    expect(demoAction({ demo: true }, false)).toBe('load');
    expect(demoAction({ demo: true }, true)).toBe('skip');
    expect(demoAction({ demo: false }, false)).toBe('none');
  });

  it('chargement interrompu (ANR) : le profil à moitié écrit n’empêche pas de recommencer', () => {
    const plan = parsePlan(JSON.stringify({ demo: true, demoStarted: true, routes: ['/'] }));
    expect(plan).toMatchObject({ demo: true, demoStarted: true });
    expect(demoAction(plan!, true)).toBe('load');
  });

  it('demoStarted n’est retenu que s’il vaut exactement true', () => {
    expect(parsePlan(JSON.stringify({ demo: true, demoStarted: 'oui' }))).not.toHaveProperty(
      'demoStarted',
    );
  });
});

describe('patientRead : lenteur isolée ou vrai blocage du stockage', () => {
  const after = <T>(ms: number, value: T) =>
    new Promise<T>((done) => setTimeout(() => done(value), ms));
  /** Réponse de la sonde, et le temps qu'elle a pris. */
  const probe = async (read: Promise<string>, diagnose = async () => 'bases=x@1') => {
    const from = Date.now();
    const answer = patientRead(read, diagnose).then((text) => ({ text, ms: Date.now() - from }));
    await vi.advanceTimersByTimeAsync(60_000);
    return answer;
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('réponse normale : rendue telle quelle, sans diagnostic', async () => {
    const diagnose = vi.fn(async () => 'inutile');
    const { text } = await probe(after(80, '101 clés, 30 séances, 80 ms'), diagnose);
    expect(text).toBe('101 clés, 30 séances, 80 ms');
    expect(diagnose).not.toHaveBeenCalled();
  });

  it.each(['ios', 'android'])('%s : une réponse en 5 s est comptée comme lente', async (name) => {
    const { text, ms } = await probe(after(5030, '101 clés, 30 séances, 5030 ms'));
    expect(text).toBe('101 clés, 30 séances, 5030 ms | lente : bases=x@1');
    expect(ms).toBe(5030);
    const script = readFileSync(resolve(__dirname, `../${name}/drive.py`), 'utf8');
    const [accepted, slow] = ['re.match(r"', 're.search(r"séances'].map((call) => {
      const from = script.indexOf(call, script.indexOf('storage = str(diag'));
      return new RegExp(/r"([^"]+)"/.exec(script.slice(from))![1]!, 'u');
    });
    expect(accepted!.test(text)).toBe(true);
    expect(slow!.exec(text)![1]).toBe('5030');
    expect(slow!.test('101 clés, 30 séances, 80 ms')).toBe(false);
  });

  it('sans réponse : signalé à 9 s, même si le diagnostic traîne', async () => {
    const { text, ms } = await probe(new Promise(() => {}), () =>
      after(4500, 'databases() bloqué'),
    );
    expect(text).toBe('délai dépassé (9 s) | lente : databases() bloqué');
    expect(ms).toBe(9000);
  });

  it('lecture refusée : l’erreur remonte', async () => {
    const read = after(4000, '').then(() => Promise.reject(new Error('fermé')));
    const failed = expect(patientRead(read, async () => '')).rejects.toThrow('fermé');
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
  });
});
