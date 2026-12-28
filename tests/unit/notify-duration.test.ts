/** notify() : durée d'affichage facultative transmise au store des toasts, et textes assez courts. */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import { notify } from '../../apps/web/src/lib/notify.js';

afterEach(() => vi.unstubAllGlobals());

describe('notify', () => {
  it('transmet la durée quand elle est donnée, rien sinon', () => {
    const events: CustomEvent[] = [];
    vi.stubGlobal('window', { dispatchEvent: (e: CustomEvent) => events.push(e) });
    notify('success', 'long', 10000);
    notify('info', 'court');
    expect(events.map((e) => e.type)).toEqual([
      STORAGE_KEYS.EVENT_NOTIFY,
      STORAGE_KEYS.EVENT_NOTIFY,
    ]);
    expect(events[0]!.detail).toEqual({ kind: 'success', message: 'long', duration: 10000 });
    expect(events[1]!.detail).toEqual({ kind: 'info', message: 'court' });
  });
});

const APP = resolve(__dirname, '../../apps/web/src');

/** Textes donnés à notify() dans ce fichier, sans leurs parties variables (noms, nombres). */
function messages(file: string): string[] {
  const found: string[] = [];
  const texts = (node: ts.Node): void => {
    if (ts.isTemplateExpression(node))
      found.push(
        [node.head, ...node.templateSpans.map((s) => s.literal)].map((t) => t.text).join(''),
      );
    else if (ts.isStringLiteralLike(node)) found.push(node.text);
    ts.forEachChild(node, texts);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'notify') {
      const [, message, duration] = node.arguments;
      if (message && !duration) texts(message); // une durée à part : un texte long, exprès
    }
    ts.forEachChild(node, visit);
  };
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  visit(source);
  return found;
}

describe('textes des messages', () => {
  /** Sur une feuille, trois lignes à 320 px en « Très grand » ; plus long, la fin serait coupée. */
  const MAX = 72;

  it(`${MAX} caractères au plus : lus en trois secondes et demie, entiers sur un petit écran`, () => {
    const all = readdirSync(APP, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) => messages(resolve(APP, f)));
    expect(all.length).toBeGreaterThan(200);
    expect(all.filter((text) => text.length > MAX)).toEqual([]);
  });
});
