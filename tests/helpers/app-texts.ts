/**
 * Tous les textes que l'app peut montrer, avec l'endroit où ils sont écrits : pages (texte,
 * attributs lus à voix haute, chaînes des expressions Alpine), code, contenus, ressources
 * Android et iPhone. Pour les garde-fous qui portent sur la langue.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

/** Racine du dépôt ; une autre copie, pour vérifier qu'un garde-fou voit bien ce qu'il cherche. */
const ROOT = process.env['TEXTS_ROOT'] ?? resolve(__dirname, '../..');

export interface AppText {
  /** Chemin depuis la racine du dépôt, puis ligne. */
  file: string;
  line: number;
  text: string;
  /** Propriété qui porte la chaîne dans le code (« keywords », « label »…). */
  prop: string;
}

function files(dir: string, end: RegExp): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => end.test(f) && !f.endsWith('.d.ts'))
    .map((f) => join(ROOT, dir, f));
}

/** Nom de la propriété ou de la constante la plus proche qui contient ce nœud. */
function ownerOf(node: ts.Node): string {
  for (let n = node.parent; n; n = n.parent)
    if (ts.isPropertyAssignment(n) || ts.isVariableDeclaration(n)) return n.name.getText();
  return '';
}

function codeTexts(file: string, out: AppText[]): void {
  const source = readFileSync(join(ROOT, file), 'utf8');
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const add = (node: ts.Node, text: string) =>
    out.push({
      file,
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      text,
      prop: ownerOf(node),
    });
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    // Journal du navigateur : personne ne le voit dans l'app.
    if (ts.isCallExpression(node) && /^console\./.test(node.expression.getText(sf))) return;
    if (ts.isPropertyAssignment(node)) return visit(node.initializer); // une clé n'est pas un texte
    if (ts.isStringLiteralLike(node)) add(node, node.text);
    else if (ts.isTemplateExpression(node))
      add(node, [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join('…'));
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

const SHOWN_ATTRIBUTES = /^(placeholder|aria-label|aria-description|title|alt|content|label)$/;

function pageTexts(file: string, out: AppText[]): void {
  const html = readFileSync(join(ROOT, file), 'utf8').replace(/<!--[\s\S]*?-->/g, (c) =>
    c.replace(/[^\n]/g, ' '),
  );
  const add = (at: number, text: string, prop: string) =>
    out.push({ file, line: html.slice(0, at).split('\n').length, text, prop });
  let last = 0;
  for (const tag of html.matchAll(/<\/?[a-zA-Z](?:"[^"]*"|[^">])*>/g)) {
    add(last, html.slice(last, tag.index), 'texte');
    last = tag.index + tag[0].length;
    for (const [, name, value] of tag[0].matchAll(/([^\s="]+)="([^"]*)"/g)) {
      if (SHOWN_ATTRIBUTES.test(name!)) add(tag.index, value!, name!);
      else if (/^(x-|:|@)/.test(name!))
        for (const [, text] of value!.matchAll(/'((?:[^'\\]|\\.)*)'/g))
          add(tag.index, text!, name!);
    }
  }
}

function resourceTexts(file: string, pattern: RegExp, out: AppText[]): void {
  const source = readFileSync(join(ROOT, file), 'utf8');
  for (const m of source.matchAll(pattern))
    out.push({ file, line: source.slice(0, m.index).split('\n').length, text: m[1]!, prop: '' });
}

/** Une chaîne sans espace, majuscule ni accent est un identifiant, pas un texte. */
const isText = (t: string) => /[A-ZÀ-Ý\s\u00a0]|[à-ÿ]/.test(t) && /\p{L}/u.test(t);

export function appTexts(): AppText[] {
  const out: AppText[] = [];
  const path = (f: string) => relative(ROOT, f).split(sep).join('/');
  for (const dir of ['apps/web/src', 'packages/core/src'])
    for (const f of files(dir, /\.ts$/)) codeTexts(path(f), out);
  for (const f of files('apps/web/src', /\.html$/)) pageTexts(path(f), out);
  pageTexts('apps/web/index.html', out);
  for (const f of files('supabase/functions', /\.ts$/)) codeTexts(path(f), out);
  for (const f of files('apps/web/android/app/src/main/java', /\.java$/))
    resourceTexts(path(f), /"((?:[^"\\]|\\.)*)"/g, out);
  for (const f of files('apps/web/android/app/src/main/res/values', /\.xml$/))
    resourceTexts(path(f), />([^<>]+)</g, out);
  resourceTexts('apps/web/ios/App/App/Info.plist', /<string>([^<]*)<\/string>/g, out);
  codeTexts('apps/web/public/sw.js', out);
  for (const f of ['exercise-cues.fr.json', 'manifest.json'])
    resourceTexts(`apps/web/public/${f}`, /"((?:[^"\\]|\\.)*)"/g, out);
  return out
    .map((t) => ({ ...t, text: t.text.replace(/\s+/g, ' ').trim() }))
    .filter((t) => isText(t.text));
}
