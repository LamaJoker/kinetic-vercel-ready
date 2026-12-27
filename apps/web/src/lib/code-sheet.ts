/**
 * Feuille construite en code, quand son contenu n'est connu qu'à l'exécution (nouveautés d'une
 * version, séance reçue). Mêmes classes, donc mêmes gestes que celles des pages (lib/sheets.ts) ;
 * textes posés en textContent : rien de ce qu'ils contiennent n'est interprété.
 */
import { PAGE_SWAP_EVENT } from './nav-motion';
import { glueSpaces } from './typography';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  content: string | Node[] = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (typeof content === 'string') node.textContent = glueSpaces(content);
  else node.append(...content);
  return node;
}

export function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

let open = false;

/** Page sur laquelle poser une feuille ; `null` : pas encore de page, ou une feuille y est déjà. */
export function sheetHost(): Element | null {
  return open ? null : document.querySelector('#app-outlet > *');
}

/**
 * Pose la feuille `name` (attribut `data-<name>`) et renvoie de quoi la fermer. Le fond, Échap,
 * un glissement vers le bas ou un changement de page (`left`) la ferment aussi.
 */
export function openSheet(
  host: Element,
  name: string,
  title: string,
  content: Node[],
  onClose?: (left: boolean) => void,
): () => void {
  const heading = el('h2', 'text-lg font-bold text-white text-balance', title);
  heading.id = `${name}-title`;
  const sheet = el('div', 'k-sheet', [heading, ...content]);
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', heading.id);
  const backdrop = el('div', 'k-backdrop', [sheet]);
  backdrop.setAttribute(`data-${name}`, '');

  let closed = false;
  const close = (left = false): void => {
    if (closed) return;
    closed = true;
    open = false;
    backdrop.remove();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener(PAGE_SWAP_EVENT, onSwap);
    onClose?.(left);
  };
  const onSwap = (): void => close(true);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  window.addEventListener('keydown', onKey);
  window.addEventListener(PAGE_SWAP_EVENT, onSwap);
  open = true;
  host.append(backdrop);
  return () => close();
}
