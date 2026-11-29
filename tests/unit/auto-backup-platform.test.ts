/**
 * Sauvegardes natives par plateforme : Android → stockage interne (Directory.Data),
 * le dossier public Documents refusant l'écriture depuis Android 10/11 (EACCES) ;
 * iOS → Documents (inchangé). Faux Filesystem qui distingue les dossiers.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fs = vi.hoisted(() => ({
  dirs: new Map<string, Map<string, string>>(),
  /** Dossiers où l'écriture est refusée (EACCES). */
  denyWrite: new Set<string>(),
  /** Dossiers où la lecture est refusée. */
  denyRead: new Set<string>(),
  dir(name: string): Map<string, string> {
    let d = this.dirs.get(name);
    if (!d) this.dirs.set(name, (d = new Map()));
    return d;
  },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: vi.fn(() => true), getPlatform: vi.fn(() => 'android') },
  registerPlugin: vi.fn(() => ({})),
}));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }));
// La page Profil importe Alpine, qui a besoin du DOM : seuls ses helpers purs sont testés.
vi.mock('alpinejs', () => ({ default: { store: () => undefined } }));
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn(async () => undefined) } }));
vi.mock('@capacitor/filesystem', () => {
  const eacces = (path: string): Error =>
    new Error(
      `'writeFile' failed with: /storage/emulated/0/Documents/${path}: open failed: EACCES (Permission denied)`,
    );
  return {
    Directory: { Documents: 'DOCUMENTS', Data: 'DATA', Cache: 'CACHE' },
    Encoding: { UTF8: 'utf8' },
    Filesystem: {
      writeFile: vi.fn(
        async ({ path, data, directory }: { path: string; data: string; directory: string }) => {
          if (fs.denyWrite.has(directory)) throw eacces(path);
          fs.dir(directory).set(path, data);
          return { uri: `file:///${directory}/${path}` };
        },
      ),
      readdir: vi.fn(async ({ directory }: { directory: string }) => {
        if (fs.denyRead.has(directory)) throw new Error('EACCES');
        return { files: [...fs.dir(directory).keys()].map((name) => ({ name })) };
      }),
      readFile: vi.fn(async ({ path, directory }: { path: string; directory: string }) => {
        if (fs.denyRead.has(directory)) throw new Error('EACCES');
        const data = fs.dir(directory).get(path);
        if (data === undefined) throw new Error('File does not exist');
        return { data };
      }),
      deleteFile: vi.fn(async ({ path, directory }: { path: string; directory: string }) => {
        fs.dir(directory).delete(path);
      }),
      getUri: vi.fn(async ({ path, directory }: { path: string; directory: string }) => ({
        uri: `file:///${directory}/${path}`,
      })),
    },
  };
});

import { Capacitor } from '@capacitor/core';
import { Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { InMemoryStorage } from '../helpers/stubs.js';
import { lastBackupAt } from '../../apps/web/src/lib/reminders.js';
import {
  backupDirectory,
  lastAutoBackupAt,
  lastAutoBackupFailureAt,
  legacyBackupDirectory,
  listBackupFiles,
  listNativeBackups,
  readBackupFile,
  runAutoBackup,
  shareBackupFile,
} from '../../apps/web/src/lib/auto-backup.js';
import { autoBackupLabel, backupFileItem } from '../../apps/web/src/pages/profile.page.js';
import { parseKineticJson } from '../../apps/web/src/lib/training/import.js';
import { saveSession } from '../../apps/web/src/lib/training/storage.js';
import type { WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const DAY = 86_400_000;

function usePlatform(platform: 'android' | 'ios'): void {
  vi.mocked(Capacitor.getPlatform).mockReturnValue(platform);
}

describe('dossier des sauvegardes natives (fonctions pures)', () => {
  const dirs = { Data: 'DATA', Documents: 'DOCUMENTS' };

  it('Android → Data (stockage interne), iOS et autres → Documents', () => {
    expect(backupDirectory('android', dirs)).toBe('DATA');
    expect(backupDirectory('ios', dirs)).toBe('DOCUMENTS');
    expect(backupDirectory('web', dirs)).toBe('DOCUMENTS');
  });

  it('ancien emplacement lu seulement sur Android', () => {
    expect(legacyBackupDirectory('android', dirs)).toBe('DOCUMENTS');
    expect(legacyBackupDirectory('ios', dirs)).toBeNull();
  });
});

describe('sauvegarde automatique par plateforme', () => {
  let storage: InMemoryStorage;
  let ls: Map<string, string>;

  beforeEach(async () => {
    fs.dirs.clear();
    fs.denyWrite.clear();
    fs.denyRead.clear();
    ls = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => ls.get(k) ?? null,
      setItem: (k: string, v: string) => void ls.set(k, String(v)),
      removeItem: (k: string) => void ls.delete(k),
    });
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    storage = new InMemoryStorage();
    await saveSession(storage, {
      id: 's1',
      name: 'Push',
      startedAt: '2026-09-30T08:00:00.000Z',
      endedAt: '2026-09-30T09:00:00.000Z',
      entries: [],
    } as unknown as WorkoutSession);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([
    ['android', 'DATA', 'DOCUMENTS'],
    ['ios', 'DOCUMENTS', 'DATA'],
  ] as const)('%s : écriture, rotation, liste et lecture dans %s', async (platform, dir, other) => {
    usePlatform(platform);
    const start = new Date(2026, 9, 1, 9).getTime();
    for (let week = 0; week <= 5; week++) {
      expect(await runAutoBackup(storage, new Date(start + week * 7 * DAY))).toBe(true);
    }
    expect([...fs.dir(dir).keys()]).toHaveLength(4);
    expect(fs.dir(other).size).toBe(0);
    const files = await listBackupFiles();
    expect(files[0]).toBe('kinetic-sauvegarde-2026-11-05.json');
    expect(files).toHaveLength(4);
    const bundle = parseKineticJson(await readBackupFile(files[0]!));
    expect(Array.isArray(bundle.sessions)).toBe(true);
    expect((await listNativeBackups()).every((b) => !b.legacy)).toBe(true);
  });

  it("Android : l'ancien emplacement (Documents) est proposé, lu, jamais modifié", async () => {
    usePlatform('android');
    fs.dir('DOCUMENTS').set('kinetic-sauvegarde-2026-01-10.json', '{"old":true}');
    fs.dir('DOCUMENTS').set('kinetic-sauvegarde-2026-02-10.json', '{"dup":"docs"}');
    fs.dir('DOCUMENTS').set('photo.jpg', 'x');
    fs.dir('DATA').set('kinetic-sauvegarde-2026-02-10.json', '{"dup":"data"}');
    for (let i = 1; i <= 5; i++) {
      fs.dir('DATA').set(`kinetic-sauvegarde-2026-03-0${i}.json`, '{}');
    }
    // Une nouvelle sauvegarde fait tourner Data, sans toucher à Documents.
    expect(await runAutoBackup(storage, new Date(2026, 10, 18, 9))).toBe(true);
    expect(fs.dir('DATA').size).toBe(4);
    expect(fs.dir('DOCUMENTS').size).toBe(3);

    const backups = await listNativeBackups();
    expect(backups.filter((b) => !b.legacy)).toHaveLength(4);
    expect(backups.filter((b) => b.legacy)).toEqual([
      { name: 'kinetic-sauvegarde-2026-02-10.json', legacy: true },
      { name: 'kinetic-sauvegarde-2026-01-10.json', legacy: true },
    ]);
    expect(await readBackupFile('kinetic-sauvegarde-2026-01-10.json', true)).toBe('{"old":true}');
    expect(
      vi.mocked(Filesystem.writeFile).mock.calls.every((c) => c[0].directory !== 'DOCUMENTS'),
    ).toBe(true);
    expect(
      vi.mocked(Filesystem.deleteFile).mock.calls.every((c) => c[0].directory !== 'DOCUMENTS'),
    ).toBe(true);
  });

  it('Android : ancien emplacement illisible → aucune erreur, liste du dossier interne', async () => {
    usePlatform('android');
    fs.denyRead.add('DOCUMENTS');
    fs.dir('DATA').set('kinetic-sauvegarde-2026-11-01.json', '{}');
    await expect(listNativeBackups()).resolves.toEqual([
      { name: 'kinetic-sauvegarde-2026-11-01.json', legacy: false },
    ]);
  });

  it("iOS : pas d'ancien emplacement, rien n'est lu dans Data", async () => {
    usePlatform('ios');
    fs.dir('DATA').set('kinetic-sauvegarde-2026-11-01.json', '{}');
    expect(await listNativeBackups()).toEqual([]);
  });

  it("échec d'écriture : pas d'exception, daté et signalé, effacé par la réussite suivante", async () => {
    usePlatform('android');
    fs.denyWrite.add('DATA');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failedAt = new Date(2026, 10, 29, 9);
    await expect(runAutoBackup(storage, failedAt)).resolves.toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(lastAutoBackupAt()).toBeNull();
    expect(lastAutoBackupFailureAt()?.getTime()).toBe(failedAt.getTime());
    expect(autoBackupLabel(lastAutoBackupAt(), lastAutoBackupFailureAt())).toMatch(
      /^Échec de la sauvegarde du .+\. Aucune sauvegarde automatique pour l’instant$/,
    );

    fs.denyWrite.clear();
    const okAt = new Date(failedAt.getTime() + DAY);
    expect(await runAutoBackup(storage, okAt)).toBe(true);
    expect(lastAutoBackupFailureAt()).toBeNull();
    expect(autoBackupLabel(lastAutoBackupAt(), lastAutoBackupFailureAt())).toMatch(
      /^Dernière sauvegarde automatique : /,
    );
    warn.mockRestore();
  });

  it('partager une sauvegarde : son contenu part vers la feuille de partage', async () => {
    usePlatform('android');
    fs.dir('DATA').set('kinetic-sauvegarde-2026-11-01.json', '{"v":2}');
    await shareBackupFile('kinetic-sauvegarde-2026-11-01.json');
    expect(fs.dir('CACHE').get('kinetic-sauvegarde-2026-11-01.json')).toBe('{"v":2}');
    expect(vi.mocked(Share.share).mock.calls[0]?.[0]).toMatchObject({
      url: 'file:///CACHE/kinetic-sauvegarde-2026-11-01.json',
    });
  });

  it('Android : même nom dans Data et Documents → les deux restent proposés (rien de masqué)', async () => {
    usePlatform('android');
    fs.dir('DATA').set('kinetic-sauvegarde-2026-11-01.json', '{"from":"data"}');
    fs.dir('DOCUMENTS').set('kinetic-sauvegarde-2026-11-01.json', '{"from":"docs"}');
    const backups = await listNativeBackups();
    expect(backups).toEqual([
      { name: 'kinetic-sauvegarde-2026-11-01.json', legacy: false },
      { name: 'kinetic-sauvegarde-2026-11-01.json', legacy: true },
    ]);
    expect(await readBackupFile(backups[1]!.name, true)).toBe('{"from":"docs"}');
    const keys = backups.map((b) => backupFileItem(b.name, b.legacy).key);
    expect(new Set(keys).size).toBe(2);
  });

  it("Android : la sauvegarde interne (effacée à la désinstallation) ne fait pas taire le rappel d'export", async () => {
    usePlatform('android');
    expect(await runAutoBackup(storage, new Date(2026, 10, 29, 9))).toBe(true);
    expect(lastAutoBackupAt()).not.toBeNull();
    expect(lastBackupAt()).toBeNull();
  });

  it('iOS : partager envoie le fichier de Documents tel quel, sans le réécrire', async () => {
    usePlatform('ios');
    fs.dir('DOCUMENTS').set('kinetic-sauvegarde-2026-11-01.json', '{"v":2}');
    await shareBackupFile('kinetic-sauvegarde-2026-11-01.json');
    expect(Filesystem.writeFile).not.toHaveBeenCalled();
    expect(fs.dir('CACHE').size).toBe(0);
    expect(vi.mocked(Share.share).mock.calls[0]?.[0]).toMatchObject({
      url: 'file:///DOCUMENTS/kinetic-sauvegarde-2026-11-01.json',
    });
  });

  it('iOS : partage annulé → aucune erreur remontée', async () => {
    usePlatform('ios');
    fs.dir('DOCUMENTS').set('kinetic-sauvegarde-2026-11-01.json', '{}');
    vi.mocked(Share.share).mockRejectedValueOnce(new Error('Share canceled'));
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await expect(shareBackupFile('kinetic-sauvegarde-2026-11-01.json')).resolves.toBeUndefined();
    info.mockRestore();
  });

  it("ligne de liste : l'ancien emplacement est signalé", () => {
    expect(backupFileItem('kinetic-sauvegarde-2026-11-18.json', false).label).toBe(
      '18 novembre 2026',
    );
    expect(backupFileItem('kinetic-sauvegarde-2026-11-18.json', true).label).toBe(
      '18 novembre 2026 (ancien emplacement, Documents)',
    );
  });
});
