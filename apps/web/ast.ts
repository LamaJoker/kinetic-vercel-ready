/** Lecture et retouche d'un module à la construction (vite.config.ts, storage-names.ts). */

/** Nœud ESTree tel que le rend `parseAst` (positions `start` / `end` dans le source). */
export interface AstNode {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

export function isAstNode(value: unknown): value is AstNode {
  return typeof value === 'object' && value !== null && typeof (value as AstNode).type === 'string';
}

/** Nom d'un identifiant, vide pour tout autre nœud. */
export function nameOf(node: unknown): string {
  const id = isAstNode(node) && node.type === 'Identifier' ? node['name'] : null;
  return typeof id === 'string' ? id : '';
}

export interface Edit {
  start: number;
  end: number;
  text: string;
}

/** Applique des retouches qui ne se chevauchent pas. */
export function applyEdits(code: string, edits: readonly Edit[]): string {
  let out = code;
  for (const e of [...edits].sort((x, y) => y.start - x.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return out;
}
