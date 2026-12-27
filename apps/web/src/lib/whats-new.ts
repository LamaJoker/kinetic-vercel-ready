/**
 * « Nouveautés de la version … » : feuille montrée sur l'accueil au premier lancement
 * après une mise à jour (contenu et décision : core/domain/release-notes.domain.ts).
 *
 * Chargé à la demande par l'accueil, seulement quand la version vue sur cet appareil
 * (localStorage `WHATS_NEW_SEEN`) n'est pas celle de l'app. Une seule fois : la version est
 * notée vue dès l'ouverture.
 */
import { STORAGE_KEYS, whatsNewDecision, whatsNewTitle, type ReleaseNote } from '@kinetic/core';
import { button, el, openSheet, sheetHost } from './code-sheet';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function markSeen(version: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.WHATS_NEW_SEEN, version);
  } catch {
    /* localStorage indisponible : rien à retenir */
  }
}

const START_DELAY_MS = 600;

/** Tests E2E, captures du store ou parcours automatique du simulateur (lib/autotest.ts). */
function automated(): boolean {
  return (
    import.meta.env.VITE_E2E === 'true' ||
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding === true ||
    document.documentElement.hasAttribute('data-autotest')
  );
}

/**
 * Montre les nouveautés si l'app vient d'être mise à jour. Vrai si la feuille s'ouvre.
 * `tourQueued` : visite guidée en attente, lue par l'accueil AVANT de la charger (elle se
 * marque « faite » dès son ouverture : lue ici, une nouvelle personne voyait les nouveautés).
 */
export async function showWhatsNewIfNeeded(
  tourQueued: boolean,
  current = import.meta.env.VITE_APP_VERSION,
  delayMs = START_DELAY_MS,
): Promise<boolean> {
  if (typeof current !== 'string') return false;
  const ctx = {
    seen: read(STORAGE_KEYS.WHATS_NEW_SEEN),
    current,
    tourQueued,
    automated: automated(),
  };
  const decision = whatsNewDecision(ctx);
  if (decision.notes.length === 0) {
    if (decision.record) markSeen(current);
    return false;
  }
  // Après l'arrivée sur l'accueil ; accueil quitté entre-temps : montrées au prochain passage.
  const path = window.location.pathname;
  await new Promise((r) => setTimeout(r, delayMs));
  const host = sheetHost();
  if (!host || window.location.pathname !== path) return false;
  // Parcours automatique (simulateur, émulateur) reconnu pendant l'attente : rien à l'écran.
  if (automated() && whatsNewDecision({ ...ctx, automated: true }).notes.length === 0) {
    markSeen(current);
    return false;
  }
  markSeen(current); // une seule fois, même si l'app est fermée sans toucher « C'est noté »
  render(host, current, decision.notes);
  return true;
}

function render(host: Element, current: string, notes: ReleaseNote[]): void {
  const content: Node[] = [];
  for (const note of notes) {
    // Plusieurs versions (longue absence) : un intertitre par version.
    if (notes.length > 1)
      content.push(el('p', 'mt-4 text-xs font-semibold text-gray-400', `Version ${note.version}`));
    const items = note.items.map((item) => el('li', '', item));
    content.push(
      el('ul', 'mt-2 space-y-2 text-sm text-gray-300 text-pretty list-disc pl-5', items),
    );
  }
  const ok = button('k-btn-primary mt-5', 'C’est noté', () => close());
  const close = openSheet(host, 'whats-new', whatsNewTitle(current), [...content, ok]);
  ok.focus({ preventScroll: true });
}
