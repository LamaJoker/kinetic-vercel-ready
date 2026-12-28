/**
 * Noms de stockage écrits sur place à la construction : `STORAGE_KEYS.XP` devient "kinetic:xp".
 *
 * La liste centrale (packages/core/src/constants/storage-keys.ts) partait entière au démarrage,
 * alors que chaque écran ne se sert que de quelques noms. Les sources, les tests unitaires et le
 * serveur de développement la lisent toujours ; seul le résultat du build change. Un usage que
 * cette étape ne sait pas écrire (`Object.keys(STORAGE_KEYS)`) marche encore, mais ramène toute
 * la liste dans l'app : tests/unit/storage-names.test.ts le signale.
 */
import type { Plugin } from 'vite';
import { STORAGE_KEYS } from '../../packages/core/src/constants/storage-keys';
import { applyEdits, isAstNode, nameOf, type AstNode, type Edit } from './ast';

const LIST = 'STORAGE_KEYS';
const VALUES: Record<string, unknown> = STORAGE_KEYS;

/** Clé avec une date ou un identifiant : ce qui précède sa valeur ; `null` si elle est autrement faite. */
function prefixOf(make: (value: string) => string): string | null {
  const mark = '\u0000';
  const made = make(mark);
  return make.length === 1 && made.indexOf(mark) === made.length - 1 ? made.slice(0, -1) : null;
}

function children(node: AstNode): unknown[] {
  // Nom d'un champ (`x.K`, `{ K: 1 }`) : pas un usage de la liste.
  const label = { MemberExpression: 'property', Property: 'key' }[node.type];
  return Object.entries(node)
    .filter(([name]) => name !== label || node['computed'] === true || node['shorthand'] === true)
    .map(([, child]) => child);
}

/** Noms donnés à la liste dans ce module : celui de l'import, et `const K = STORAGE_KEYS`. */
function listNames(ast: unknown): Set<string> {
  const names = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!isAstNode(node)) return;
    if (node.type === 'ImportSpecifier' && nameOf(node['imported']) === LIST)
      names.add(nameOf(node['local']));
    if (node.type === 'VariableDeclarator' && names.has(nameOf(node['init'])) && nameOf(node['id']))
      names.add(nameOf(node['id']));
    children(node).forEach(visit);
  };
  visit(ast);
  return names;
}

/** `left` : usages laissés tels quels, qui gardent la liste entière dans l'app. */
export function inlineStorageNames(code: string, ast: unknown): { code: string; left: string[] } {
  const names = listNames(ast);
  const edits: Edit[] = [];
  const left: string[] = [];
  /** Texte qui remplace `STORAGE_KEYS.<nom>` ; `prefix` : la clé attend une valeur. */
  const known = (node: unknown): { text: string; prefix: boolean } | null => {
    if (!isAstNode(node) || node.type !== 'MemberExpression' || node['computed']) return null;
    if (!names.has(nameOf(node['object']))) return null;
    const value = VALUES[nameOf(node['property'])];
    if (typeof value === 'string') return { text: JSON.stringify(value), prefix: false };
    const prefix = typeof value === 'function' ? prefixOf(value as (v: string) => string) : null;
    return prefix === null ? null : { text: JSON.stringify(prefix), prefix: true };
  };
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!isAstNode(node)) return;
    if (node.type === 'ImportSpecifier') return;
    if (node.type === 'VariableDeclarator' && names.has(nameOf(node['init'])) && nameOf(node['id']))
      return;
    if (node.type === 'CallExpression') {
      const key = known(node['callee']);
      const args = node['arguments'] as AstNode[];
      const [arg] = args;
      if (key?.prefix && arg && args.length === 1 && arg.type !== 'SpreadElement') {
        edits.push({ start: node.start, end: arg.start, text: `(${key.text}+(` });
        edits.push({ start: arg.end, end: node.end, text: '))' });
        return visit(arg);
      }
    }
    const key = known(node);
    if (key) {
      const text = key.prefix ? `(v=>${key.text}+v)` : key.text;
      edits.push({ start: node.start, end: node.end, text });
      return;
    }
    if (names.has(nameOf(node))) left.push(code.slice(node.start - 20, node.end + 30).trim());
    children(node).forEach(visit);
  };
  visit(ast);
  return { code: applyEdits(code, edits), left };
}

/** Passe après esbuild, qui a déjà retiré les types. */
export function storageNames(): Plugin {
  return {
    name: 'storage-names',
    apply: 'build',
    transform(code, id) {
      if (!code.includes(LIST) || /[\\/](node_modules[\\/]|storage-keys\.ts$)/.test(id))
        return null;
      return { code: inlineStorageNames(code, this.parse(code)).code, map: null };
    },
  };
}
