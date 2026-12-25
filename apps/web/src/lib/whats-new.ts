/**
 * « Nouveautés de la version … » : feuille montrée sur l'accueil au premier lancement
 * après une mise à jour (contenu et décision : core/domain/release-notes.domain.ts).
 *
 * Chargé à la demande par l'accueil, seulement quand la version vue sur cet appareil
 * (localStorage `WHATS_NEW_SEEN`) n'est pas celle de l'app. DOM construit ici en
 * textContent (aucune expression Alpine : compatible build CSP), dans `#app-outlet` pour
 * profiter du comportement commun des feuilles (lib/sheets.ts : glisser pour fermer,
 * focus). Une seule fois : la version est notée vue dès l'ouverture.
 */
import { STORAGE_KEYS, whatsNewDecision, whatsNewTitle, type ReleaseNote } from '@kinetic/core';
import { PAGE_SWAP_EVENT } from './nav-motion';
import { glueSpaces } from './typography';

let open: (() => void) | null = null;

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
  if (open || typeof current !== 'string') return false;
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
  const host = document.querySelector('#app-outlet > *');
  if (open || !host || window.location.pathname !== path) return false;
  // Parcours automatique (simulateur, émulateur) reconnu pendant l'attente : rien à l'écran.
  if (automated() && whatsNewDecision({ ...ctx, automated: true }).notes.length === 0) {
    markSeen(current);
    return false;
  }
  markSeen(current); // une seule fois, même si l'app est fermée sans toucher « C'est noté »
  render(host, current, decision.notes);
  return true;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = glueSpaces(text);
  return node;
}

function render(host: Element, current: string, notes: ReleaseNote[]): void {
  const backdrop = el('div', 'k-backdrop');
  backdrop.setAttribute('data-whats-new', '');
  const sheet = el('div', 'k-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'whats-new-title');
  const title = el('h2', 'text-lg font-bold text-white text-balance', whatsNewTitle(current));
  title.id = 'whats-new-title';
  sheet.append(title);
  for (const note of notes) {
    // Plusieurs versions (longue absence) : un intertitre par version.
    if (notes.length > 1)
      sheet.append(el('p', 'mt-4 text-xs font-semibold text-gray-400', `Version ${note.version}`));
    const list = el('ul', 'mt-2 space-y-2 text-sm text-gray-300 text-pretty list-disc pl-5');
    for (const item of note.items) list.append(el('li', '', item));
    sheet.append(list);
  }
  const ok = el('button', 'k-btn-primary mt-5', 'C’est noté');
  ok.type = 'button';
  sheet.append(ok);
  backdrop.append(sheet);

  const close = (): void => {
    backdrop.remove();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener(PAGE_SWAP_EVENT, close);
    open = null;
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
  };
  ok.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  window.addEventListener('keydown', onKey);
  window.addEventListener(PAGE_SWAP_EVENT, close);
  open = close;
  host.append(backdrop);
  ok.focus({ preventScroll: true });
}
