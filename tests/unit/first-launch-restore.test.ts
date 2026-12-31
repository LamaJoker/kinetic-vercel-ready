/** Premier lancement de l'app installée : sauvegarde déjà sur le téléphone. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({ files: new Map<string, string>(), stuck: false }));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: vi.fn(() => ({})),
}));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Documents: 'DOCUMENTS', Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    readdir: async ({ directory }: { directory: string }) => ({
      files: directory === 'DATA' ? [...fs.files.keys()].map((name) => ({ name })) : [],
    }),
    readFile: async ({ path }: { path: string }) => ({ data: fs.files.get(path) ?? '' }),
    deleteFile: async ({ path }: { path: string }) => {
      if (fs.stuck) throw new Error('refusé');
      fs.files.delete(path);
    },
  },
}));

import { InMemoryStorage } from '../helpers/stubs.js';
import { deleteNativeBackups } from '../../apps/web/src/lib/auto-backup.js';
import {
  findRestorable,
  offerFirstLaunchRestore,
} from '../../apps/web/src/lib/first-launch-restore.js';
import { saveSession } from '../../apps/web/src/lib/training/storage.js';

// La même que dans l'émulateur (tests/android/backup.py).
const GOOD = readFileSync(resolve(__dirname, '../android/sauvegarde.json'), 'utf8');

describe('reprise au premier lancement', () => {
  let storage: InMemoryStorage;
  beforeEach(() => {
    fs.files.clear();
    fs.stuck = false;
    storage = new InMemoryStorage();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('dit s’il y a une sauvegarde : la démo n’est alors pas proposée', async () => {
    vi.stubGlobal('document', { querySelector: () => null }); // page déjà quittée
    expect(await offerFirstLaunchRestore(storage)).toBe(false);
    fs.files.set('kinetic-sauvegarde-2026-12-01.json', GOOD);
    expect(await offerFirstLaunchRestore(storage)).toBe(true);
  });

  it('propose la sauvegarde avec sa date et son nombre de séances', async () => {
    fs.files.set('kinetic-sauvegarde-2026-12-01.json', GOOD);
    const found = await findRestorable(storage);
    expect(found?.text).toBe(
      'Sauvegarde du 1er décembre 2026 trouvée sur ce téléphone, avec 1 séance.',
    );
    expect(found?.bundle.sessions[0]?.name).toBe('Push repris');
  });

  it('fichier abîmé ou d’une version plus récente : prend le précédent', async () => {
    fs.files.set('kinetic-sauvegarde-2026-12-15.json', '{"coupé');
    fs.files.set(
      'kinetic-sauvegarde-2026-12-08.json',
      JSON.stringify({ ...JSON.parse(GOOD), schemaVersion: 9999 }),
    );
    fs.files.set('kinetic-sauvegarde-2026-12-01.json', GOOD);
    expect((await findRestorable(storage))?.bundle.exportedAt).toBe('2026-12-01T08:00:00.000Z');
  });

  it('rien à proposer : aucun fichier, ou des séances déjà là', async () => {
    expect(await findRestorable(storage)).toBeNull();
    fs.files.set('kinetic-sauvegarde-2026-12-01.json', GOOD);
    await saveSession(storage, JSON.parse(GOOD).sessions[0]);
    expect(await findRestorable(storage)).toBeNull();
  });

  it('« Effacer les données » emporte les sauvegardes automatiques, pas les autres fichiers', async () => {
    fs.files.set('kinetic-sauvegarde-2026-12-01.json', GOOD);
    fs.files.set('autre.txt', 'x');
    expect(await deleteNativeBackups()).toBe(true);
    expect([...fs.files.keys()]).toEqual(['autre.txt']);
    expect(await findRestorable(storage)).toBeNull();
  });

  it('effacement refusé par le téléphone : signalé', async () => {
    fs.files.set('kinetic-sauvegarde-2026-12-01.json', GOOD);
    fs.stuck = true;
    expect(await deleteNativeBackups()).toBe(false);
  });
});
