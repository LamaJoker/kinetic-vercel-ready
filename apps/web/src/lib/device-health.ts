/**
 * Import des données santé de l'appareil (chargé à la demande) : Health Connect sur Android
 * (lib/health-connect-import.ts), puis l'API Garmin si une clé est enregistrée
 * (lib/garmin/sync.ts, chargé seulement dans ce cas). Lancé à l'ouverture et au retour dans
 * l'app par la routine (vitalite.syncHealth, si lib/device-health-gate.ts le juge dû : chaque
 * source au plus toutes les 2 h), ou à la main depuis le Profil (« Importer maintenant »,
 * « Synchroniser maintenant » : cette source seulement, sans délai minimal).
 *
 * Un seul import à la fois (verrou en mémoire). L'import automatique ne tourne jamais pendant
 * une séance ni pendant la première configuration.
 */
import { STORAGE_KEYS } from '@kinetic/core';
import { getDeps } from '../deps';
import { importHealthConnect } from './health-connect-import';
import { garminDue, garminKeySet, hcDue } from './device-health-gate';

// Profil : même lot (un seul fichier chargé à la demande).
export { hcProfileState, requestHcPermissions } from './health-connect-import';

/** `only` : une seule source (bouton du Profil) ; sinon toutes celles qui sont dues. */
export interface DeviceHealthOptions {
  manual: boolean;
  only?: 'hc' | 'garmin';
}

let running: Promise<void> | null = null;
/** Options de l'import en cours : un toucher des mêmes sources demande le message de fin. */
let current: DeviceHealthOptions | null = null;

async function run(opts: DeviceHealthOptions): Promise<void> {
  if (!opts.manual) {
    const deps = await getDeps();
    const [profile, active] = await Promise.all([
      deps.storage.get<unknown>(STORAGE_KEYS.USER_PROFILE),
      deps.storage.get<unknown>(STORAGE_KEYS.TRAINING_ACTIVE_SESSION),
    ]);
    // `opts.manual` relu : un toucher arrivé pendant la vérification passe outre.
    if (!opts.manual && (active !== null || !profile || window.location.pathname === '/onboarding'))
      return;
  }
  const now = new Date();
  let changes = 0;
  if (opts.only !== 'garmin' && (opts.manual || hcDue(now)))
    changes += (await importHealthConnect(now, opts)) ?? 0;
  if (opts.only !== 'hc' && garminKeySet() && (opts.manual || garminDue(now)))
    changes += (await (await import('./garmin/sync')).garminSync(now, opts)) ?? 0;
  if (changes) {
    // Routine : tâches pas et sommeil relues, sans relancer d'import.
    const alpine = (window as { Alpine?: { store(name: string): unknown } }).Alpine;
    await (
      alpine?.store('vitalite') as
        | { syncHealth?: (o: { noAuto: boolean }) => Promise<void> }
        | undefined
    )?.syncHealth?.({ noAuto: true });
  }
}

export function deviceHealthSync(opts: DeviceHealthOptions): Promise<void> {
  if (running && current) {
    // Mêmes sources (ou import automatique) : rejoint l'import en cours ; un toucher demande
    // le message de fin. Toucher d'une AUTRE source : relancé juste après, jamais perdu.
    if (!opts.manual || current.only === opts.only) {
      current.manual ||= opts.manual;
      return running;
    }
    return running.then(() => deviceHealthSync(opts));
  }
  const mine: DeviceHealthOptions = { ...opts };
  current = mine;
  running = run(mine)
    .catch(() => undefined)
    .finally(() => {
      running = null;
      current = null;
    });
  return running;
}
