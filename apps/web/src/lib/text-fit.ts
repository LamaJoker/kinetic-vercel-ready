/**
 * Textes qu'on ne lit pas en entier à l'écran : coupés, sortis de leur bouton ou de leur carte,
 * posés l'un sur l'autre, cachés par une image, trop longs pour leur champ, un mot court cassé
 * en deux lignes (« Jamb / es »), ou un nombre séparé de son unité (« 137,6 / t »).
 *
 * Pour les essais seulement, avec la même règle partout : navigateur
 * (tests/e2e/large-text.spec.ts) et simulateurs Android et iPhone (lib/autotest.ts). Jamais dans
 * l'app publiée. Playwright l'envoie telle quelle dans la page : aucun nom extérieur ici.
 *
 * `scope` : la page par défaut, ou la feuille ouverte (`.k-sheet`).
 */
export function unreadable(scope = 'body'): string[] {
  type Box = { left: number; right: number; top: number; bottom: number };
  type Text = { el: Element; label: string; boxes: Box[] };
  const root = [...document.querySelectorAll(scope)].find((el) => el.getClientRects().length > 0);
  if (!root) return [`rien à lire dans ${scope}`];

  // Repliés : gardent une place sans être affichés. Dessins : lus par leur nom, pas leur texte.
  // Barre du haut : elle répète le grand titre de la page, et le coupe s'il est long. Visite
  // guidée : la petite scène qui mime un geste, où un menu s'ouvre exprès sur une ligne.
  const skipped =
    'script, style, noscript, svg, select, .sr-only, .k-topbar, .k-tour-demo, details:not([open]) > :not(summary)';
  const holders =
    'button, a, .k-chip, .k-seg-item, label, li, .k-row, .k-card, .k-hero, .k-recap-slide, .k-sheet';
  const pictures = 'img, canvas, .k-ring-box, .k-step-btn';
  const fields =
    'input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=color], [type=date], [type=time]), select';

  const screen = document.documentElement.clientWidth;
  const found = new Set<string>();
  const wide = (b: Box): number => Math.max(0, b.right - b.left);
  const high = (b: Box): number => Math.max(0, b.bottom - b.top);
  const seen = (b: Box): boolean => wide(b) > 1 && high(b) > 1;
  const cross = (a: Box, b: Box): Box => ({
    left: Math.max(a.left, b.left),
    right: Math.min(a.right, b.right),
    top: Math.max(a.top, b.top),
    bottom: Math.min(a.bottom, b.bottom),
  });
  const quote = (s: string): string => `« ${s.trim().replace(/\s+/g, ' ').slice(0, 34)} »`;

  /** Ce que ce cadre cache de ces lignes, en pixels. */
  const hiddenBy = (frame: Box, boxes: Box[]): number =>
    Math.max(
      0,
      ...boxes.map((b) => {
        const c = cross(b, frame);
        const [x, y] = [wide(b) - wide(c), high(b) - high(c)];
        if (x > 1.5 && high(c) > 1) return Math.round(x);
        return y > high(b) * 0.3 ? Math.round(y) : 0;
      }),
    );

  /** Texte → ses lignes visibles, ce qui en est coupé, et s'il flotte (barre, en-tête collant). */
  const visible = (el: Element, lines: Box[]) => {
    let [boxes, cut, floating, shown] = [lines, 0, false, true];
    for (let up: Element | null = el; up && up !== root; up = up.parentElement) {
      const st = getComputedStyle(up);
      if (st.opacity === '0' || st.visibility === 'hidden') shown = false;
      if (st.position === 'fixed' || st.position === 'sticky') floating = true;
      const flow = st.overflowX + st.overflowY;
      if (!/hidden|clip|auto|scroll/.test(flow)) continue;
      const frame = up.getBoundingClientRect();
      if (!/auto|scroll/.test(flow)) {
        const dots = st.textOverflow === 'ellipsis' ? up.scrollWidth - up.clientWidth - 1 : 0;
        cut = Math.max(cut, dots, hiddenBy(frame, boxes));
      }
      boxes = boxes.map((b) => cross(b, frame)).filter(seen);
    }
    return { boxes: shown ? boxes : [], cut, floating };
  };

  const range = document.createRange();
  /**
   * Un mot court cassé en deux lignes. Les longs peuvent l'être, avec un tiret (`hyphens`), et
   * une adresse web se coupe exprès où il faut (`break-all`).
   */
  const brokenWord = (node: Node, el: Element): string | undefined => {
    const { hyphens, wordBreak } = getComputedStyle(el);
    if (wordBreak === 'break-all') return undefined;
    const longest = hyphens === 'auto' ? 11 : 14;
    for (const word of node.nodeValue!.matchAll(/[\p{L}\p{N}]{2,}/gu)) {
      if (word[0].length > longest) continue;
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const lines = [...range.getClientRects()].filter(seen);
      if (lines.some((b) => b.top > lines[0]!.bottom - 2)) return word[0];
    }
    return undefined;
  };

  /** Un nombre en fin de ligne, son unité au début de la suivante. */
  const loneUnit = (node: Node): string | undefined => {
    const units = /[\d,]+\s(?:kg|t|g|cm|min|kcal|%)(?![\p{L}\p{N}])/gu;
    for (const amount of node.nodeValue!.matchAll(units)) {
      range.setStart(node, amount.index);
      range.setEnd(node, amount.index + amount[0].length);
      const lines = [...range.getClientRects()].filter(seen);
      if (lines.some((b) => b.top > lines[0]!.bottom - 2)) return amount[0];
    }
    return undefined;
  };

  /** Hors de l'écran, ou de son bouton, de sa ligne, de sa carte (marge comprise). */
  const checkFrame = ({ el, label, boxes }: Text, floating: boolean): void => {
    const holder = el.closest(holders);
    if (holder && root.contains(holder) && !floating) {
      const { left, right, top, bottom } = holder.getBoundingClientRect();
      const st = getComputedStyle(holder);
      const card = holder.matches('.k-card, .k-hero, .k-recap-slide') ? 3 : Infinity;
      const line = {
        left: left + Math.max(0, parseFloat(st.paddingLeft) - card),
        right: right - Math.max(0, parseFloat(st.paddingRight) - card),
        top,
        bottom,
      };
      const tight = holder.matches('button, .k-chip, .k-seg-item');
      const out = boxes.map((b) => [
        b.right - line.right,
        line.left - b.left,
        ...(tight ? [b.bottom - line.bottom - 2, line.top - b.top - 2] : []),
      ]);
      const most = Math.round(Math.max(...out.flat()));
      if (most > 1) found.add(`${quote(label)} sort de son cadre (${most} px)`);
    }
    // Sa colonne : le bloc qui porte le texte.
    let column = el;
    while (getComputedStyle(column).display === 'inline') column = column.parentElement!;
    const end = column.getBoundingClientRect().right;
    const over = Math.round(Math.max(...boxes.map((b) => b.right - end)));
    if (over > 3 && !floating) found.add(`${quote(label)} dépasse de sa colonne (${over} px)`);
    // Certaines rangées défilent exprès sous le doigt.
    const off = boxes.some((b) => b.right > screen + 1 || b.left < -1);
    if (off && !el.closest('.k-seg-scroll, .overflow-x-auto'))
      found.add(`${quote(label)} hors de l'écran`);
  };

  // Cartes hors de l'écran : leur vraie hauteur n'est calculée qu'en y arrivant. Ici, toutes.
  const lazy = [...root.querySelectorAll<HTMLElement>('*')].filter(
    (el) => getComputedStyle(el).getPropertyValue('content-visibility') === 'auto',
  );
  for (const el of lazy) el.style.setProperty('content-visibility', 'visible');

  const texts: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const label = walker.currentNode.nodeValue!;
    const el = walker.currentNode.parentElement!;
    if (!label.trim() || el.closest(skipped)) continue;
    range.selectNodeContents(walker.currentNode);
    const { boxes, cut, floating } = visible(el, [...range.getClientRects()].filter(seen));
    if (boxes.length === 0) continue;
    // Un résumé long s'arrête exprès par « … » : la suite se lit en l'ouvrant.
    const summary = el.textContent!.length > 50 && el.closest('.truncate, [class*="line-clamp"]');
    if (cut > 0 && !summary) found.add(`${quote(label)} coupé (${cut} px)`);
    const broken = boxes.length > 1 && brokenWord(walker.currentNode, el);
    if (broken) found.add(`${quote(broken)} cassé en deux lignes`);
    const amount = boxes.length > 1 && loneUnit(walker.currentNode);
    if (amount) found.add(`${quote(amount)} sur deux lignes`);
    checkFrame({ el, label, boxes }, floating);
    if (!floating) texts.push({ el, label, boxes });
  }

  /** Deux colonnes d'une même rangée (`flex`, `grid`), et non deux bouts d'une phrase. */
  const inColumns = (a: Element, b: Element): boolean => {
    let row = a;
    while (!row.contains(b)) row = row.parentElement!;
    const bothWords = [a, b].every((el) => /[\p{L}\p{N}]/u.test(el.textContent!));
    return bothWords && !b.matches('.k-unit') && /flex|grid/.test(getComputedStyle(row).display);
  };

  // Images, anneaux et boutons à icône seule : jamais posés sur un mot écrit avant eux.
  const things = [...root.querySelectorAll(`${pictures}, button[aria-label] > svg`)]
    .filter((part) => !part.closest('.pointer-events-none.absolute')) // décor
    .map((part) => {
      const button = part.closest('button');
      return button && !button.textContent!.trim() ? button : part;
    })
    .filter((el) => el.matches(`${pictures}, button`))
    .flatMap((el) => visible(el, [el.getBoundingClientRect()]).boxes.map((box) => ({ el, box })));
  texts.forEach((a, i) => {
    for (const b of texts.slice(i + 1))
      for (const p of a.boxes)
        for (const q of b.boxes) {
          const both = cross(p, q);
          const line = Math.min(high(p), high(q));
          if (a.el === b.el || high(both) <= line * 0.45) continue;
          const gap = both.left - both.right; // négatif : l'un sur l'autre
          if (gap < -1.5) found.add(`${quote(a.label)} sur ${quote(b.label)}`);
          else if (gap < 4 && inColumns(a.el, b.el))
            found.add(`${quote(a.label)} collé à ${quote(b.label)}`);
        }
    for (const { el, box } of things) {
      const after = a.el.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING;
      if (!after || el.closest('button')?.contains(a.el)) continue;
      for (const p of a.boxes) {
        const both = cross(p, box);
        if (wide(both) > 2 && high(both) > high(p) * 0.3)
          found.add(`${quote(a.label)} caché par ${quote(el.ariaLabel ?? el.className)}`);
      }
    }
  });

  /**
   * Deux boutons voisins, l'un sur l'autre (cases du calendrier). Un bord commun : zone de toucher.
   * Liens dans une phrase non comptés : sur deux lignes, le cadre de l'un entoure l'autre.
   */
  const checkButtons = (): void => {
    const standing = [...root.querySelectorAll('button, a')].filter((el) => {
      const { position, display } = getComputedStyle(el);
      return (
        el.getClientRects().length > 0 && !/absolute|fixed/.test(position) && display !== 'inline'
      );
    });
    for (const a of standing) {
      const b = a.nextElementSibling;
      if (!b || !standing.includes(b)) continue;
      const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
      const both = cross(p, q);
      const smallest = Math.min(wide(p) * high(p), wide(q) * high(q));
      if (wide(both) * high(both) > smallest * 0.15)
        found.add(`bouton ${quote(a.textContent!)} sur ${quote(b.textContent!)}`);
    }
  };

  /** Champs : ce qu'on y a écrit, l'indication en gris, ou l'option choisie d'une liste. */
  const checkField = (field: HTMLInputElement | HTMLSelectElement): void => {
    if (field.getClientRects().length === 0) return;
    const typed = 'options' in field ? '' : field.value;
    if (typed.length > 30) return; // une phrase défile sous le doigt ; un nom ou un nombre, non
    const text =
      typed || ('options' in field ? field.options[field.selectedIndex]?.text : field.placeholder);
    const st = getComputedStyle(field);
    if (st.opacity === '0') return; // liste posée sur son texte, qui est lu, lui
    // Une copie invisible, dessinée comme le champ : chiffres de même largeur compris.
    const copy = document.createElement('span');
    copy.textContent = text ?? '';
    copy.style.cssText = 'position: absolute; visibility: hidden; white-space: pre';
    for (const rule of [
      'font-weight',
      'font-size',
      'font-family',
      'font-variant',
      'letter-spacing',
    ])
      copy.style.setProperty(rule, st.getPropertyValue(rule));
    document.body.append(copy);
    const need = copy.getBoundingClientRect().width;
    copy.remove();
    const edges = [st.paddingLeft, st.paddingRight, st.borderLeftWidth, st.borderRightWidth];
    const room = edges.reduce((w, e) => w - parseFloat(e), field.offsetWidth);
    // Une indication ou un choix de liste peut finir par « … », si la moitié se lit ; une saisie non.
    const enough = typed || st.textOverflow !== 'ellipsis' ? need : need / 2;
    if (enough > room + 1)
      found.add(`${quote(text ?? '')} trop long pour son champ (${Math.round(need - room)} px)`);
  };

  checkButtons();
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>(fields).forEach(checkField);

  const over = document.documentElement.scrollWidth - screen;
  if (over > 1) found.add(`page trop large de ${over} px`);
  for (const el of lazy) el.style.removeProperty('content-visibility');
  return [...found];
}
