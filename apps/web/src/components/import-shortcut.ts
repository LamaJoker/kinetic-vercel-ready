/**
 * « Importer depuis Strong ou Hevy » sur une page encore vide (pages/shared/import-shortcut.html) :
 * le fichier choisi rejoint l'historique, et la page, qui se relit à EVENT_SESSION_SAVED, se
 * remplit aussitôt. Même lecture que Profil › Données (lib/training/import.ts), chargée au
 * premier fichier choisi.
 */
import { getDeps } from '../deps';
import { notify } from '../lib/notify';

/** Message à lire en entier : où aller, quoi vérifier. */
const TO_READ_MS = 7000;

export function importShortcut() {
  return {
    busy: false,

    async pick(event: Event): Promise<void> {
      const input = event.target as HTMLInputElement;
      const file = input.files?.[0];
      if (!file || this.busy) return;
      this.busy = true;
      try {
        const [content, { storage }, lib] = await Promise.all([
          file.text(),
          getDeps(),
          import('../lib/training/import'),
        ]);
        const { format, bundle } = lib.parseImport(content);
        if (bundle.data) {
          // Sauvegarde complète : elle remplace tout, le Profil la montre avant de demander.
          notify(
            'info',
            'C’est une sauvegarde Kinetic : restaure-la dans Profil › Données.',
            TO_READ_MS,
          );
        } else if (bundle.sessions.length) {
          notify('success', lib.importedLabel(await lib.mergeIntoStorage(storage, bundle, format)));
        } else {
          notify(
            'warning',
            'Aucune séance dans ce fichier. Choisis l’export .csv de Strong ou Hevy.',
            TO_READ_MS,
          );
        }
      } catch (err) {
        console.error('[import] échec :', err);
        notify('error', 'Fichier illisible. Choisis l’export .csv de Strong ou Hevy.', TO_READ_MS);
      } finally {
        this.busy = false;
        // Le même fichier peut être choisi de nouveau.
        input.value = '';
      }
    },
  };
}
