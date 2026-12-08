/**
 * Profil › « Garmin Connect » : clé API Personal (créée par chacun sur Garmin Connect Web),
 * date d'expiration et rappel, « Synchroniser maintenant », « Supprimer la clé », guide court
 * (détail : docs/android.md). Seulement dans l'app (iPhone, Android) : sur le web, Garmin
 * bloque les appels (CORS) et le Profil affiche « disponible dans l'app ». Chargé à la demande
 * (LAZY_COMPONENTS).
 *
 * La clé n'est jamais réaffichée : le champ (type mot de passe) est vidé après chaque essai.
 */
import { Capacitor } from '@capacitor/core';
import { GARMIN_ERROR_TEXT, STORAGE_KEYS } from '@kinetic/core';
import { notify } from '../lib/notify';
// Import direct (lot chargé avec la section, app seulement) : pas de table d'imports (−185 o).
import { deviceHealthSync } from '../lib/device-health';
import {
  deleteGarminKey,
  garminExpiry,
  garminProfileState,
  readGarminExpiry,
  readGarminKey,
  readGarminState,
  saveGarminKey,
  setGarminExpiry,
  type GarminSaveResult,
} from '../lib/garmin/sync';

/** Guide court (menus de Garmin Connect à revérifier à chaque refonte du site Garmin). */
export const GARMIN_GUIDE =
  '1. Sur connect.garmin.com (navigateur), connecte-toi.\n' +
  '2. Ouvre ton profil › Paramètres › « Personal API Key » (sinon, cherche « API » dans les paramètres).\n' +
  '3. Crée une clé et choisis sa durée (30 jours à 1 an).\n' +
  '4. Copie-la, colle-la ici et reporte sa date de fin dans « Elle expire le ».\n' +
  '5. Kinetic lit tes données au plus toutes les 2 h quand tu ouvres l’app.';

/** Sous la section (texte ici plutôt que dans le gabarit du Profil, budget des gabarits). */
export const GARMIN_PRIVACY =
  'Kinetic lit : Body Battery, stress, sommeil, cœur, activités et pesées. Ta clé reste sur ce ' +
  'téléphone : jamais synchronisée ni sauvegardée par Kinetic. Ne la partage pas.';

/** Message après « Enregistrer » (`ok` : la synchro lancée ensuite donne le seul message). */
export const GARMIN_SAVE_TEXT: Readonly<Record<Exclude<GarminSaveResult, 'ok'>, string>> = {
  empty: 'Colle d’abord ta clé.',
  invalid: 'Clé illisible : copie-la en entier.',
  key: 'Garmin refuse cette clé. Vérifie que tu l’as copiée en entier.',
  network: 'Clé enregistrée. Garmin ne répond pas : nouvel essai plus tard.',
  rate: `Clé enregistrée. ${GARMIN_ERROR_TEXT.rate}`,
  http: `Clé enregistrée. ${GARMIN_ERROR_TEXT.http}`,
};

export function garminConnect() {
  return {
    hasKey: false,
    keyInput: '',
    expiresInput: '',
    busy: false,
    label: '',
    error: '',
    notice: '',
    /** Clé à refaire (refusée ou expirée) : le champ réapparaît. */
    keyBad: false,
    /** « Remplacer la clé » touché. */
    replacing: false,
    guide: GARMIN_GUIDE,
    privacy: GARMIN_PRIVACY,
    /** Android : la présentation cite Health Connect (section Santé, juste au-dessus). */
    android: Capacitor.getPlatform() === 'android',
    _onSync: null as (() => void) | null,

    init(): void {
      this.refresh();
      // Fin de chaque synchro (automatique comprise), réussie ou non : état relu.
      this._onSync = () => this.refresh();
      window.addEventListener(STORAGE_KEYS.EVENT_HEALTH_ATTEMPT, this._onSync);
    },

    destroy(): void {
      if (this._onSync) window.removeEventListener(STORAGE_KEYS.EVENT_HEALTH_ATTEMPT, this._onSync);
      this._onSync = null;
    },

    refresh(): void {
      this.hasKey = readGarminKey() !== null;
      this.expiresInput = readGarminExpiry() ?? '';
      const st = garminProfileState();
      this.label = st.label;
      this.error = this.hasKey ? st.error : '';
      const notice = garminExpiry();
      this.notice = notice?.text ?? '';
      this.keyBad = !!notice?.expired || (this.hasKey && readGarminState().error === 'key');
    },

    /** Champ de la clé (et « Enregistrer ») : pas de clé, clé à refaire ou à remplacer. */
    get askKey(): boolean {
      return !this.hasKey || this.keyBad || this.replacing;
    },

    replace(): void {
      this.replacing = true;
    },

    /** Rappel d'expiration et dernière erreur, sur une seule ligne rouge. */
    get alert(): string {
      return [this.notice, this.error].filter((t) => t !== '').join(' ');
    },

    get syncHint(): string {
      return this.busy ? 'Synchro en cours…' : this.label;
    },

    /** « Enregistrer » : échange tout de suite ; le champ est vidé quoi qu'il arrive. */
    async save(): Promise<void> {
      if (this.busy) return;
      this.busy = true;
      const typed = this.keyInput;
      this.keyInput = '';
      let res: GarminSaveResult = 'network';
      try {
        res = await saveGarminKey(typed, this.expiresInput);
      } finally {
        this.busy = false;
      }
      if (res !== 'key' && res !== 'invalid' && res !== 'empty') this.replacing = false;
      this.refresh();
      // Clé acceptée : un seul message, celui de la synchro lancée dans la foulée.
      if (res === 'ok') await this.syncNow();
      else
        notify(
          res === 'invalid' || res === 'key' || res === 'empty' ? 'error' : 'info',
          GARMIN_SAVE_TEXT[res],
        );
    },

    /** « Synchroniser maintenant » (sans délai minimal) ; bouton inactif pendant la synchro. */
    async syncNow(): Promise<void> {
      if (this.busy) return;
      this.busy = true;
      try {
        await deviceHealthSync({ manual: true, only: 'garmin' });
      } catch {
        /* message déjà affiché par la synchro */
      } finally {
        this.busy = false;
        this.refresh();
      }
    },

    /** Date d'expiration changée (clé déjà enregistrée) : rappel recalculé et confirmé. */
    saveExpiry(): void {
      if (!this.hasKey) return;
      setGarminExpiry(this.expiresInput);
      this.refresh();
      notify('success', this.expiresInput ? 'Date notée : rappel 7 jours avant.' : 'Date retirée.');
    },

    remove(): void {
      if (
        !window.confirm(
          'Supprimer ta clé Garmin de ce téléphone ? Tes données déjà importées restent.',
        )
      )
        return;
      deleteGarminKey();
      this.refresh();
      notify('success', 'Clé Garmin supprimée de ce téléphone.');
    },
  };
}
