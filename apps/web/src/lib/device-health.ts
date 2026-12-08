/**
 * Import des données santé de l'appareil (chargé à la demande) : Health Connect sur Android
 * (lib/health-connect-import.ts). Lancé à l'ouverture et au retour dans l'app par la routine
 * (vitalite.syncHealth, si lib/device-health-gate.ts le juge dû), ou à la main depuis le
 * Profil (« Importer maintenant », sans délai minimal).
 *
 * Un seul import à la fois (verrou en mémoire). L'import automatique ne tourne jamais pendant
 * une séance ni pendant la première configuration.
 */
import { STORAGE_KEYS } from '@kinetic/core';
import { getDeps } from '../deps';
import { importHealthConnect } from './health-connect-import';

// Profil : même lot (un seul fichier chargé à la demande).
export { hcProfileState, requestHcPermissions } from './health-connect-import';

let running: Promise<void> | null = null;
/** Options de l'import en cours : un toucher pendant un import automatique demande le message. */
let current: { manual: boolean } | null = null;

async function run(opts: { manual: boolean }): Promise<void> {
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
  const changes = await importHealthConnect(new Date(), opts);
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

export function deviceHealthSync(opts: { manual: boolean }): Promise<void> {
  if (running && current) {
    current.manual ||= opts.manual;
    return running;
  }
  const mine = { manual: opts.manual };
  current = mine;
  running = run(mine)
    .catch(() => undefined)
    .finally(() => {
      running = null;
      current = null;
    });
  return running;
}
