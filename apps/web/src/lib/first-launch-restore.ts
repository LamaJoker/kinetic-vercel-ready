/**
 * Premier lancement de l'app installée : si une sauvegarde de Kinetic est déjà sur le
 * téléphone (réinstallation, ou copie rendue par Android sur un nouvel appareil), la
 * proposer en haut de l'accueil de bienvenue. Rien n'est remplacé : l'app est vide.
 *
 * Chargé à la demande, DOM construit ici en textContent (compatible CSP).
 */
import type { StoragePort } from '@kinetic/core';
import { listNativeBackups, readBackupFile } from './auto-backup';
import { previewRestore, restoreBackup } from './backup';
import { fullReload } from './full-reload';
import { mergeIntoStorage, parseKineticJson, type ImportBundle } from './training/import';
import { loadSessions } from './training/storage';
import { notify } from './notify';

interface Found {
  readonly bundle: ImportBundle;
  readonly text: string;
}

/** La sauvegarde la plus récente qui soit lisible, complète et pas trop récente pour l'app. */
export async function findRestorable(storage: StoragePort): Promise<Found | null> {
  if ((await loadSessions(storage)).length > 0) return null;
  for (const file of await listNativeBackups()) {
    try {
      const bundle = parseKineticJson(await readBackupFile(file.name, file.legacy));
      if (!bundle.data || Object.keys(bundle.data).length === 0) continue;
      const { tooNew, sessions, exportedAt } = await previewRestore(storage, bundle);
      if (tooNew || sessions === 0) continue;
      const ms = Date.parse(exportedAt ?? '');
      const day = Number.isFinite(ms)
        ? ` du ${new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`
        : '';
      const count = `${sessions} séance${sessions > 1 ? 's' : ''}`;
      return { bundle, text: `Sauvegarde${day} trouvée sur ce téléphone, avec ${count}.` };
    } catch {
      /* fichier abîmé : essayer le précédent */
    }
  }
  return null;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** Propose la sauvegarde trouvée sur le téléphone. Renvoie vrai s'il y en a une. */
export async function offerFirstLaunchRestore(storage: StoragePort): Promise<boolean> {
  const found = await findRestorable(storage);
  const header = document.querySelector('#app-outlet [x-data="onboarding"] > header');
  if (!found || !header) return found !== null;
  const card = el('section', 'k-card mb-8', '');
  card.setAttribute('role', 'status');
  card.setAttribute('data-testid', 'first-launch-restore');
  const button = el('button', 'k-btn-primary mt-4', 'Reprendre mes données');
  button.type = 'button';
  button.addEventListener('click', () => {
    button.disabled = true;
    restoreBackup(storage, found.bundle, (journaled) =>
      mergeIntoStorage(journaled, found.bundle, 'kinetic-json'),
    ).then(
      () => fullReload('/'),
      (err: unknown) => {
        console.error('[first-launch-restore]', err);
        button.disabled = false;
        notify('error', 'Reprise impossible. Réessaie, ou restaure-la plus tard depuis Profil.');
      },
    );
  });
  card.append(
    el('h2', 'text-lg font-semibold text-white', 'Déjà venu ici ?'),
    el('p', 'mt-1 text-sm text-gray-400', found.text),
    button,
  );
  header.after(card);
  return true;
}
